// OpenTimelineIO JSON interchange. No URL in an imported timeline is ever
// followed. Only assets explicitly matched to an existing project source
// (by its SHA-256 content identity) can be bound to a fresh scene.
function time(ms,rate){return {OTIO_SCHEMA:'RationalTime.1',value:ms*rate/1000,rate}}
function range(ms,len,rate){
 return {OTIO_SCHEMA:'TimeRange.1',start_time:time(ms,rate),duration:time(len,rate)}
}
function item(schema,name,extra={}){
 return {OTIO_SCHEMA:schema,name,metadata:{},effects:[],markers:[],source_range:null,enabled:true,color:null,...extra}
}
export function timeline(scene,refs,rate=25,labels=true){
 if(![24,25,30,50,60].includes(rate))throw Error('请选择有效帧率。')
 let count=0
 const tracks=(scene.tracks||[]).map((t,i)=>{
  let cursor=0
  const children=[]
  for(const c of t.clips){
   const ref=refs.get(c.assetId)
   if(!ref)throw Error('请先绑定所有素材。')
   const {a,path}=ref
   if(cursor<c.start)children.push(item('Gap.1','',{source_range:range(0,c.start-cursor,rate)}))
   const span=a.kind==='image'?c.length:c.outMs-c.inMs
   if(span<=0||c.start<cursor)throw Error('片段顺序或时长错误。')
   for(let t=0;t<c.length;t+=span){
    if(++count>12000)throw Error('重复片段过多。请分段或简化循环。')
    const duration=Math.min(c.length-t,span)
    const media={OTIO_SCHEMA:'ExternalReference.1',metadata:{ZestLab:{sha256:a.hash}},name:labels?a.name:'',available_range:a.kind==='image'?null:range(0,a.ms,rate),available_image_bounds:null,target_url:path}
    const z={gain:c.gain,hold:c.hold&&t+duration===c.length,loop:c.loop,fadeIn:t?0:Math.min(c.fadeIn,duration),fadeOut:t+duration===c.length?Math.min(c.fadeOut,duration):0}
    children.push(item('Clip.2',labels?c.name:'Clip '+count,{source_range:range(c.inMs,duration,rate),media_references:{DEFAULT_MEDIA:media},active_media_reference_key:'DEFAULT_MEDIA',metadata:{ZestLab:z}}))
   }
   cursor=c.start+c.length
  }
  return item('Track.1',labels?t.name:'Track '+(i+1),{enabled:!t.muted,kind:t.kind==='visual'?'Video':'Audio',children,metadata:{ZestLab:{gain:t.gain,solo:t.solo,kind:t.kind}}})
 })
 return {OTIO_SCHEMA:'Timeline.1',name:labels?scene.name:'Scene',metadata:{ZestLab:{version:1}},global_start_time:time(0,rate),tracks:item('Stack.1','tracks',{children:tracks})}
}
const check=(valid,message='无法读取这份时间轴。')=>{if(!valid)throw Error(message)}
function millis(t){
 check(t?.OTIO_SCHEMA==='RationalTime.1'&&Number.isFinite(t.rate)&&t.rate>0&&Number.isFinite(t.value)&&t.value>=0)
 const value=Math.round(t.value*1000/t.rate)
 check(Number.isSafeInteger(value)&&value>=0&&value<=86400000)
 return value
}
const name=(s,def)=>typeof s==='string'&&s.trim()?Array.from(s.trim().replace(/[\\/\p{Cc}\p{Zl}\p{Zp}]/gu,' ')).slice(0,92).join('')||def:def
const gain=n=>Number.isInteger(n)&&n>=0&&n<=200?n:100
const fade=n=>Number.isInteger(n)&&n>0?n:0
function simple(n){
 check(!n.effects?.length&&!n.source_range,'暂不支持嵌套裁剪或效果，请先展平时间轴。')
}
export function readTimeline(timeline,assets){
 check(timeline?.OTIO_SCHEMA==='Timeline.1'&&timeline.tracks?.OTIO_SCHEMA==='Stack.1'&&Array.isArray(timeline.tracks.children),'请选择解压后的 OpenTimelineIO 时间轴。')
 simple(timeline.tracks)
 const byHash=new Map(assets.map(a=>[a.hash,a]))
 let total=0
 const tracks=timeline.tracks.children.map((t,i)=>{
  check(t.OTIO_SCHEMA==='Track.1'&&['Video','Audio'].includes(t.kind)&&Array.isArray(t.children),'仅支持独立视频和音频轨。')
  simple(t)
  const m=t.metadata?.ZestLab||{}
  const kind=t.kind==='Video'?'visual':m.kind==='music'?'music':'sfx'
  const track={kind,name:name(t.name,'轨道 '+(i+1)),gain:gain(m.gain),solo:m.solo===true&&kind!=='visual',muted:t.enabled===false,clips:[]}
  let cursor=0
  for(const c of t.children){
   check(['Clip.1','Clip.2','Gap.1'].includes(c.OTIO_SCHEMA)&&c.source_range?.OTIO_SCHEMA==='TimeRange.1'&&!c.effects?.length,'仅支持片段和间隙，请先展平转场与效果。')
   const duration=millis(c.source_range.duration),start=cursor
   cursor+=duration
   check(duration>0&&cursor<=86400000,'场内时间超出范围。')
   if(c.OTIO_SCHEMA==='Gap.1'||c.enabled===false)continue
   check(++total<=12000,'片段过多。')
   const media=c.OTIO_SCHEMA==='Clip.1'?c.media_reference:c.media_references?.[c.active_media_reference_key]
   const a=byHash.get(media?.metadata?.ZestLab?.sha256)
   check(media?.OTIO_SCHEMA==='ExternalReference.1'&&a,'缺少可匹配的工程素材。请在保留引用标识的原工程中打开。')
   check((kind==='visual')===(a.kind!=='audio'),'媒体与轨道类型不匹配。')
   const pos=a.kind==='image'?0:millis(c.source_range.start_time),out=a.kind==='image'?0:pos+duration
   check(out<=a.ms,'片段的出点超出原始素材。')
   const z=c.metadata?.ZestLab||{}
   const fadeIn=a.kind==='audio'?Math.min(fade(z.fadeIn),duration):0
   track.clips.push({assetId:a.id,name:name(c.name,a.name),kind:a.kind,start,inMs:pos,outMs:out,length:duration,gain:gain(z.gain),fadeIn,fadeOut:a.kind==='audio'?Math.min(fade(z.fadeOut),duration-fadeIn):0,hold:a.kind!=='audio'&&z.hold===true,loop:'none'})
  }
  return track
 })
 check(total&&tracks.length<=256,'时间轴没有可用片段或轨道数量过多。')
 return {name:name(timeline.name,'时间轴')+' · 导入',tracks,total}
}
