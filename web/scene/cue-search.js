import {actionName,conditionLabel,cueAt,markers,voteChoices} from './cue-plan.js'

// Index authored marks only. An elapsed time is a location in the score,
// never a promise about wall-clock timing after a hold or a branch.
export function indexCues(scenes,format){
 const index=new Map()
 for(const scene of scenes){
  const list=markers(scene)
  if(!list.length)continue
  const presets=voteChoices(scene),clips=new Map()
  for(const track of scene.tracks||[])for(const clip of track.clips){
   clips.set(clip.id,{track,clip})
  }
  for(const node of list){
   const {test,actions}=node.cue,ms=cueAt(node),time=format(ms)
   const mode=test?'条件':node.action==='director'?'导演 GO':'自动'
   const condition=test?conditionLabel(test,presets):''
   const steps=actions.map(a=>{
    const target=clips.get(a.clipId)
    return {id:a.clipId,operation:actionName(a),name:target?.clip.name||'',track:target?.track.name||''}
   })
   const terms=['Cue',node.name,node.note,scene.name,mode,condition,test,time,
    ...steps.flatMap(step=>[step.operation,step.name,step.track])].filter(Boolean).join(' ')
   index.set(node.id,{node,scene,ms,time,mode,condition,steps,terms})
  }
 }
 return index
}
