import {actionName,clipPlan,markers,cueAt} from '../scene/cue-plan.js'

// Keep the show clock on the output clock. Only the local score cursor
// stops at a pending GO or an unresolved condition.
export function paintSceneClock(el,run,format){
 const timed=Boolean(run?.markerLine?.length)
 const hold=timed&&!run.terminal&&run.markerWait
 const kind=timed?'谱面':'本场'
 const value=format(timed?run.scoreTime():run?.last.position||0)
 const hint=hold?hold.g.n.action==='director'?'等待 GO':'等待结果':''
 if(el.dataset.clock!==kind)el.dataset.clock=kind
 if(el.dataset.hold!==hint)el.dataset.hold=hint
 if(el.textContent!==value)el.textContent=value
 const label=[kind,hint,value].filter(Boolean).join(' ')
 if(el.getAttribute('aria-label')!==label)el.setAttribute('aria-label',label)
}
export function pendingClip(graph,run,id){
 if(graph.cueStarts.has(id))return '等待 Cue'
 if(graph.deferred.has(id))return run.markerWait?'等待放行':'等待定时'
 return graph.manual.has(id)?'等待事件':'待启动'
}

// A clip name can be shared by several tracks. Disambiguate targets where
// it matters, especially before approving an action that cuts a source.
export function cueEffects(scene,n){
 const ids=new Map(),counts=new Map()
 for(const track of scene?.tracks||[])for(const clip of track.clips){
  ids.set(clip.id,{clip,track})
  counts.set(clip.name,(counts.get(clip.name)||0)+1)
 }
 return n.cue.actions.map(a=>{
  const target=ids.get(a.clipId)
  if(!target)return actionName(a)+' · 待指定'
  const {clip,track}=target
  const name=counts.get(clip.name)>1?track.name+' / '+clip.name:clip.name
  return actionName(a)+' · '+name
 })
}

// The score can be authored out of order. Follow the conductor's stable
// order for timed marks, ignoring deferred clips and the currently held mark.
export function upcomingGate(run){
 const first=run.gates.find(g=>g.state==='future'&&g!==run.markerWait?.g)
 if(!first?.n.cue||!run.markerLine?.length)return first
 for(let i=run.markerIndex;i<run.markerLine.length;i++){
  const {g}=run.markerLine[i]
  if(g&&g!==run.markerWait?.g&&g.state==='future')return g
 }
 return first
}

export function scoreRows(scene){
 const points=markers(scene),plan=clipPlan(scene,points)
 const rows=points.map(node=>({node,at:cueAt(node),badge:node.cue.test?'条件':node.action==='director'?'GO':'Cue'}))
 for(const {clip:node,start} of plan.values())rows.push({node,at:start})
 for(const node of scene.nodes||[])if(!node.cue)rows.push({node,at:null})
 return rows.sort((a,b)=>(a.at??Infinity)-(b.at??Infinity))
}

// A manually triggered clip has no predictable time. An explicit Cue, on
// the other hand, has a score position even when it needs a decision.
export function visualEntry(scene){
 const points=markers(scene),plan=clipPlan(scene,points)
 const first=(scene.tracks||[]).filter(t=>t.kind==='visual'&&!t.muted).flatMap(t=>t.clips)
  .map(clip=>plan.get(clip.id)).filter(p=>p.start!=null&&p.until>p.start)
  .sort((a,b)=>a.start-b.start)[0]
 if(!first)return null
 const at=first.opener?points.indexOf(first.opener):points.length
 const wait=points.find((n,i)=>i<=at&&(n.action==='director'||n.cue.test)&&cueAt(n)<=first.start)
 const badge=first.opener?.cue.test?'条件画面':wait?(wait.cue.test?'等待结果':'等待 GO'):first.opener?'Cue':''
 return {clip:first.clip,start:first.start,badge}
}
