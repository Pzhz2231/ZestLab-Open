// One recorder per single-scene rehearsal. No timers, projected clip ends,
// file paths or external state. The time base is the player's scene clock.
export function cuePassages(run){
 const scene=run.graph.first
 const cues=new Map(scene.nodes.filter(n=>n.cue&&n.action==='director').map(n=>[n.id,n]))
 const media=new Map()
 for(const [lane,t] of (scene.tracks||[]).entries())for(const [part,c] of t.clips.entries())
  media.set(c.id,{name:c.name,lane:lane+1,part:part+1})
 const hooks=[],pending=[],completed=new Map(),stopped=new Set()
 let waiting=null,applying=null,closed=false,version=0
 const on=(name,fn)=>hooks.push(run.bus.on(name,fn))
 const frame=()=>{
  const visible=new Map()
  for(const [key,value] of [['active','playing'],['pausedClips','paused'],['held','held']]){
   for(const id of run.last[key]||[])if(media.has(id)&&!stopped.has(id))visible.set(id,value)
  }
  return visible
 }
 function record(gate,after){
  const tracks=[]
  const ids=new Set([...gate.before.keys(),...gate.atGo.keys(),...gate.targets])
  for(const id of ids){
   if(!media.has(id))continue
   const before=gate.before.get(id),atGo=gate.atGo.get(id),next=after?.get(id)
   const skip=gate.skips.get(id)
   let outcome='unconfirmed'
   if(gate.cut.has(id))outcome='stopped'
   else if(before&&!atGo&&gate.ended.has(id))outcome='expired'
   else if(next==='held')outcome='held'
   else if(next==='paused')outcome='paused'
   else if(next==='playing'){
    if(before==='playing'&&atGo==='playing')outcome='continued'
    else if(gate.fired.has(id)&&!skip)outcome='started'
    else outcome='playing'
   }else if(after&&atGo&&gate.ended.has(id))outcome='ended'
   else if(skip)outcome='skipped'
   tracks.push({id,...media.get(id),before:before||'',atGo:atGo||'',outcome,skip:skip||''})
  }
  const value={id:gate.id,waitMs:Math.max(0,Math.round(gate.release-gate.start)),tracks}
  completed.set(gate.id,value)
  version++
 }
 on('waiting',e=>{
  const cue=cues.get(e.id)
  // A condition can be waiting for a vote before it actually requires GO.
  if(!cue||run.markerWait?.g?.state!=='waiting'||run.markerWait.g.n.id!==e.id)return
  waiting={id:e.id,start:run.last.position,before:frame(),ended:new Set(),
   targets:new Set(cue.cue.actions.map(a=>a.clipId)),cut:new Set(),skips:new Map(),
   fired:new Set(cue.cue.actions.filter(a=>a.op==='play').map(a=>a.clipId))}
 })
 on('action',e=>{
  if(e.detail!=='cue'||!waiting||waiting.id!==e.id)return
  applying=waiting
  waiting=null
  applying.atGo=frame()
  applying.release=run.last.position
  pending.push(applying)
 })
 on('moduleEnd',e=>{if(applying?.id===e.id)applying=null})
 on('skip',e=>{
  if(applying&&media.has(e.id))applying.skips.set(e.id,e.detail)
 })
 function end(id){
  if(waiting)waiting.ended.add(id)
  for(const gate of pending)gate.ended.add(id)
 }
 on('mediaEnd',e=>end(e.id))
 on('cut',e=>{
  stopped.add(e.id)
  if(applying)applying.cut.add(e.id)
  end(e.id)
 })
 // The dispatch that releases GO still contains the previous frame. Only a
 // later advancing frame can demonstrate continued playback. Keep same-time
 // gates separate even when the next frame confirms several of them.
 function sample(){
  if(!pending.length||closed||!['running','finished'].includes(run.phase)||run.last.state!=='playing')return
  let after
  while(pending.length&&run.last.position>pending[0].release){
   after??=frame()
   record(pending.shift(),after)
  }
 }
 function close(){
  if(closed)return
  closed=true
  for(const off of hooks)off()
  for(const gate of pending)record(gate,null)
  pending.length=0
  waiting=applying=null
 }
 // Scene completion is signalled before the final frame is painted.
 on('done',()=>{sample();close()})
 for(const key of ['failure','stop'])on(key,close)
 return {sample,close,get version(){return version},get:id=>completed.get(id),values:()=>[...completed.values()]}
}

const passageLabels={
 continued:'继续播放',playing:'在播',held:'画面保持',paused:'已暂停',started:'放行后起播',
 stopped:'按指令停止',expired:'等待中结束',ended:'放行后结束',skipped:'动作跳过',unconfirmed:'未确认'
}
export function passageSummary(result){
 const count=type=>result.tracks.filter(c=>c.outcome===type).length
 const skipped=result.tracks.filter(c=>c.skip).length
 const ms=result.waitMs
 const wait='等候 '+(ms<1000?ms+' 毫秒':parseFloat((ms/1000).toFixed(2))+' 秒')
 const phrases=[['expired','等待中结束'],['unconfirmed','未确认'],['continued','续播'],['held','保持'],
  ['started','起播'],['stopped','停止'],['ended','结束'],['paused','暂停'],['playing','在播']]
 if(skipped&&!count('expired'))return wait+' · '+skipped+' 段动作跳过'
 for(const [kind,word] of phrases)if(count(kind))return wait+' · '+count(kind)+' 段'+word
 return wait+' · 已放行'
}

// Reuse native disclosure semantics and keep project strings as text nodes.
export function showCuePassage(row,result){
 const node=(name,text)=>{
  const el=row.ownerDocument.createElement(name)
  if(text!==undefined)el.textContent=text
  return el
 }
 const details=node('details')
 details.className='cuePassage'
 const summary=node('summary',passageSummary(result))
 const grid=node('dl')
 const repeated=new Set(),seen=new Set()
 for(const {name} of result.tracks){
  if(seen.has(name))repeated.add(name)
  seen.add(name)
 }
 for(const t of result.tracks){
  const title=repeated.has(t.name)?t.name+' · 轨道 '+t.lane+' / '+t.part:t.name
  const term=node('dt',title)
  const state=node('dd',passageLabels[t.outcome])
  if(t.skip||['expired','unconfirmed'].includes(t.outcome)){
   state.dataset.attention=''
   details.dataset.attention=''
  }
  if(t.skip)state.append(node('small',t.skip))
  grid.append(term,state)
 }
 details.append(summary)
 if(result.tracks.length)details.append(grid)
 details.append(node('small','按试排时钟计时，不含暂停。续播根据放行前后的播放状态确认。'))
 row.append(details)
 return details
}
