import {clamp} from './av-audio.js'
export const transitions={hard:'直切',cross:'叠化',wipe:'切幕',iris:'光圈',push:'横向推进',zoom:'空间推近',focus:'焦点过渡',light:'光晕'}
export const curves={linear:'匀速',ease:'缓入缓出',in:'缓入',out:'缓出',step:'保持'}
export const identity={x:0,y:0,zoom:100,rotate:0,alpha:100,ease:'ease'}
export const limits={x:[-120,120],y:[-120,120],zoom:[5,600],rotate:[-720,720],alpha:[0,100]}
export const defaultStyle={size:42,position:84,ink:'#ffffff',accent:'#a2e1fc',plate:true}
export function makePlan(c){
 return {keys:[{at:0,...identity},{at:c.length,...identity}],cuts:[{at:0,source:c.inMs,asset:c.assetId,fx:'hard',mix:0}],titles:[],style:{...defaultStyle}}
}
function smooth(k,v){
 switch(k){
  case 'linear':return v
  case 'step':return v<1?0:1
  case 'in':return v*v
  case 'out':return 1-(1-v)**2
  default:return v*v*(3-2*v)
 }
}
export function transform(keys,ms){
 let index=keys.findIndex(k=>k.at>ms)
 if(index===0||index<0)return {...(index===0?keys[0]:keys.at(-1)),at:ms}
 const a=keys[index-1],b=keys[index],u=smooth(a.ease,clamp((ms-a.at)/(b.at-a.at)))
 const point={at:ms,ease:a.ease}
 for(const k of Object.keys(limits))point[k]=a[k]+(b[k]-a[k])*u
 return point
}
function range(v,min,max){return Number.isFinite(v)&&v>=min&&v<=max}
function integer(v,min,max){return Number.isSafeInteger(v)&&range(v,min,max)}
export function validatePlan(plan,c,assets){
 const {keys,cuts,titles,style}=plan,len=c.length
 if(!Array.isArray(keys)||keys.length<2||keys.length>128||keys[0].at!==0||keys.at(-1).at!==len
  ||!keys.every((p,i)=>integer(p.at,0,len)&&(!i||p.at>keys[i-1].at)&&Object.hasOwn(curves,p.ease)&&Object.entries(limits).every(([k,[a,b]])=>range(p[k],a,b))))throw Error('请核对关键帧的顺序、时间和变换范围。')
 if(!Array.isArray(cuts)||!cuts.length||cuts.length>256||cuts[0].at!==0||cuts[0].asset!==c.assetId||cuts[0].source!==c.inMs||cuts[0].fx!=='hard')throw Error('请核对主机位与切点。')
 for(const [i,p] of cuts.entries()){
  const a=assets.get(p.asset),last=cuts[i-1],next=cuts[i+1]
  if(!a||a.kind==='audio'&&i>0||!integer(p.at,0,len-1)||!integer(p.source,0,86400000)||!Object.hasOwn(transitions,p.fx)||
    (p.fx==='hard'?p.mix!==0:!integer(p.mix,40,8000))||p.at+p.mix>len||last&&(p.at<=last.at||p.at<last.at+last.mix))throw Error('第 '+(i+1)+' 个切点的转场有重叠、越界或缺少画面。')
  const until=next?next.at+next.mix:len
  if(a.kind==='video'&&p.source+until-p.at>a.ms)throw Error('「'+a.name+'」剩余画面不足以覆盖第 '+(i+1)+' 段，请提前原片入点或缩短片段。')
 }
 if(!Array.isArray(titles)||titles.length>5000||!titles.every((r,i)=>integer(r.start,0,len-1)&&integer(r.end,r.start+1,len)&&(!i||r.start>=titles[i-1].end)
  &&typeof r.text==='string'&&typeof r.sub==='string'&&(r.text.trim()||r.sub.trim())&&r.text.length<=180&&r.sub.length<=180))throw Error('请按时间排列字幕，避免重叠、空白或超长。每行最多 180 字符。')
 if(!integer(style.size,20,84)||!integer(style.position,10,95)||![style.ink,style.accent].every(k=>/^#[a-f0-9]{6}$/i.test(k))||typeof style.plate!=='boolean')throw Error('请检查字幕字号、位置与颜色。')
}
export function subtitleRows(lines,offset,length){
 const rows=[]
 for(const r of lines){
  const start=Math.max(0,Math.round(r.start+offset),rows.at(-1)?.end||0),end=Math.min(Math.round(r.end+offset),length)
  if(start>=end||!r.text?.trim())continue
  rows.push({start,end,text:r.text.trim(),sub:''})
 }
 return rows
}
export function bilingual(primary,secondary){
 const copy=primary.map(r=>({...r,sub:''}))
 let paired=0
 for(const item of secondary){
  let score=0,best
  for(const row of copy){
   if(row.start>=item.end)break
   const span=Math.min(row.end,item.end)-Math.max(row.start,item.start)
   if(span>score){score=span;best=row}
  }
  if(best){best.sub=(best.sub+' '+item.text).trim();paired++}
 }
 if(!paired)throw Error('副字幕与主字幕没有重合时间，请检查来源。')
 return {rows:copy,paired}
}
export function srt(rows,offset=0){
 const num=(n,d=2)=>String(n).padStart(d,'0')
 const time=ms=>num(Math.floor(ms/3600000))+':'+num(Math.floor(ms/60000)%60)+':'+num(Math.floor(ms/1000)%60)+','+num(ms%1000,3)
 return rows.map((r,i)=>(i+1)+'\n'+time(r.start+offset)+' --> '+time(r.end+offset)+'\n'+[r.text,r.sub].filter(Boolean).join('\n')).join('\n\n')+'\n'
}
export function layers(cuts,ms){
 let j=cuts.findLastIndex(r=>ms>=r.at)
 const b=cuts[j],a=cuts[j-1]
 const frame=p=>({asset:p.asset,ms:p.source+ms-p.at})
 if(!a||!b.mix||ms>=b.at+b.mix)return [{...frame(b),fx:'hard',u:1}]
 const u=smooth('ease',(ms-b.at)/b.mix)
 return [{...frame(a),fx:b.fx,u,out:true},{...frame(b),fx:b.fx,u,out:false}]
}
