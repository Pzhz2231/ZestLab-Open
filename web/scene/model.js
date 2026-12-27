import {uuid,validName} from '../api.js'
import rules from './rules.json' with {type:'json'}
export {rules}
export const accepts=(t,k)=>rules.tracks[t.kind].accept.includes(k)
export const end=c=>c.start+c.length
export const MAX_CLIP_END=86400000
// A 1 ms probe checks an unbound module's start using the same interval rule as insertion.
export const overlappingClip=(t,c)=>t.clips.find(x=>x.id!==c.id&&(x.loop==='scene'||end(x)>c.start)&&(c.loop==='scene'||end(c)>x.start))
export const held=c=>c.hold||c.loop==='scene'
export const clock=ms=>{
 ms=Math.round(Math.max(0,ms))
 const pad=x=>String(x).padStart(2,'0')
 return (ms>=3600000?pad(Math.floor(ms/3600000))+':':'')+pad(Math.floor(ms/60000)%60)+':'+pad(Math.floor(ms/1000)%60)+'.'+String(ms%1000).padStart(3,'0')
}
export function newTrack(kind,tracks){
 const name=rules.tracks[kind].label
 let i=1
 while(tracks.some(t=>t.name===name+' '+i))i++
 return {id:uuid(),name:name+' '+i,kind,height:kind==='visual'?98:79,muted:false,solo:false,gain:100,clips:[]}
}
export const newClip=(a,start)=>({id:uuid(),assetId:a.id,name:a.name,kind:a.kind,start,inMs:0,outMs:a.ms,length:a.ms||3000,gain:100,fadeIn:0,fadeOut:0,loop:'none',hold:false})
export function validate(t,c,a){
 if(c.assetId===null&&c.need)a={kind:c.kind,ms:c.outMs}
 if(!a||!accepts(t,c.kind)||a.kind!==c.kind)throw Error('轨道不兼容，请放到'+(c.kind==='audio'?'音乐或音效轨':'视觉轨'))
 if(![c.start,c.inMs,c.outMs,c.length,c.fadeIn,c.fadeOut].every(i=>Number.isInteger(i)&&i>=0)||c.length<1||end(c)>MAX_CLIP_END)throw Error('时间超出范围，至少保留 1 毫秒，终点须在 24 小时内')
 const span=c.outMs-c.inMs
 if(c.kind!=='image'&&(c.outMs>a.ms||span<=0))throw Error('请在素材范围内设置入点和出点，出点应晚于入点')
 if(c.kind!=='image'&&(span>c.length||c.loop==='none'&&span!==c.length))throw Error('循环时长不能短于所选素材区间')
 if(c.fadeIn+c.fadeOut>c.length)throw Error('淡入与淡出之和超出了播放时长')
 if(c.fadeOut&&c.loop==='scene')throw Error('循环至离场没有确定终点，请先将淡出设为零')
 if(overlappingClip(t,c))throw Error('与同轨片段重叠，请错开时间或换轨')
}
export function parameter(target,key,value){
 if(key==='title'){target.name=validName(value);return}
 if(key==='loop'){
  target.loop=value
  if(target.kind==='video'&&value==='scene')target.hold=false
  if(value==='none')target.length=target.outMs-target.inMs
  return
 }
 if(key==='hold'){target.hold=value==='hold';return}
 if(key==='gain'||key==='height'){target[key]=Number(value);return}
 target[key]=Math.round(Number(value)*1000)
 if(key==='length'&&target.kind!=='image'&&target.loop==='none')target.outMs=target.inMs+target.length
 if(['inMs','outMs'].includes(key)&&target.loop==='none')target.length=target.outMs-target.inMs
}
export function trim(c,left,pos){
 if(left){
  const delta=pos-c.start
  if(c.kind!=='image')c.inMs+=delta
  c.length-=delta;c.start=pos
 }else{
  c.length=pos-c.start
  if(c.loop==='none'&&c.kind!=='image')c.outMs=c.inMs+c.length
 }
}
export function move(tracks,t,c,target,patch){
 const dest=tracks.find(v=>v.id===target)
 if(!dest)throw Error('请放到兼容轨道')
 if(t!==dest){
  t.clips.splice(t.clips.indexOf(c),1)
  dest.clips.push(c)
 }
 Object.assign(c,patch)
 return [dest,c]
}
