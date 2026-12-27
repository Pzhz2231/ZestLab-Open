// A read-only estimate in score time. It never starts a player or resizes a
// source clip. GO delays and condition outcomes are only known at rehearsal.
export const cueAt=n=>Math.round(n.relation.seconds*1000)
export const markers=scene=>(scene?.nodes||[]).filter(n=>n.cue).sort((a,b)=>cueAt(a)-cueAt(b))
export const cueTimes=scene=>markers(scene).map(cueAt)
export const actionName=a=>a.op==='level'?'音量 '+Number((a.level*100).toFixed(6))+'%':a.op==='fade'?'淡出 '+a.ms/1000+' 秒':a.op==='play'?'播放':'停止'
export const canAttach=(node,id)=>node.cue.actions.length<64&&!node.cue.actions.some(a=>a.clipId===id)
export const spans=(plan,ms)=>plan.start<ms&&ms<plan.until

export function clipPlan(scene,points=markers(scene)){
 const map=new Map()
 const tracks=scene.tracks||[]
 const hold=points.find(n=>n.action==='director'||n.cue.test)
 const barrier=hold?cueAt(hold):Infinity
 for(const t of tracks)for(const c of t.clips){
  map.set(c.id,{clip:c,start:c.start,opener:null,closer:null,conditional:false,actions:[]})
 }
 for(const n of scene.nodes||[]){
  // A manual module can fire outside the timeline. Do not promise a span.
  if(n.relation?.effect==='play'){
   const p=map.get(n.relation.target)
   if(p)p.start=null
  }
 }
 for(const n of points)for(const a of n.cue.actions){
  const p=map.get(a.clipId)
  if(!p)continue
  p.actions.push({node:n,action:a})
  if(a.op==='play'){
   p.opener=n;p.start=cueAt(n)
   p.conditional=Boolean(n.cue.test)
  }
 }
 for(const t of tracks){
  let next=Infinity
  for(let i=t.clips.length-1;i>=0;i--){
   const c=t.clips[i],p=map.get(c.id)
   if(p.start===null){p.until=0;continue}
   p.until=c.loop==='scene'?Infinity:c.hold?Math.max(next,p.start+c.length):p.start+c.length
   if(!p.conditional)next=p.start
   // Starts after a barrier are dispatched after all equal-time markers.
   // For a manually fired clip, preserve authoring order even at a tie.
   let ready=!p.opener,fading=false
   for(const {node,action:a} of p.actions){
    const ms=cueAt(node)
    if(node===p.opener){ready=true;continue}
    if(!ready||ms>=p.until||!p.opener&&p.start>=barrier&&ms<=p.start)continue
    if(a.op!=='stop'&&(a.op!=='fade'||fading||ms<p.start))continue
    if(node.cue.test){p.conditional=true;continue}
    if(a.op==='fade')fading=true
    const end=ms+(a.op==='fade'?a.ms:0)
    if(end<p.until){p.until=Math.max(p.start,end);p.closer=node}
   }
  }
 }
 return map
}

// Polls store the winning letter, not the visible option label. Ambiguous
// output keys are diagnosed by prepare(), never guessed in the editor.
export function voteChoices(scene){
 const keys=new Map(),result=[]
 for(const n of scene.nodes)if(n.interaction){
  const key=n.interaction.output||'互动结果'
  keys.set(key,keys.has(key)?null:n)
 }
 for(const [key,n] of keys){
  if(n?.interaction.kind!=='vote'||!/^[a-zA-Z0-9_\u4e00-\u9fff]{1,32}$/u.test(key))continue
  n.interaction.options.slice(0,26).forEach((option,i)=>{
   const value=String.fromCharCode(65+i)
   result.push({key,source:n.name,label:option,value,test:key+' == '+value})
  })
 }
 return result
}

export function conditionLabel(text,presets){
 const parsed=/^([^\s!=]+)\s*(!=|==)\s*([A-Z])$/.exec(text.trim())
 if(!parsed)return text
 const choice=presets.find(x=>x.key===parsed[1]&&x.value===parsed[3])
 if(!choice)return text
 return choice.key+(parsed[2]==='!='?' 不等于 ':' 选中 ')+choice.value+'「'+choice.label+'」'
}
