// A virtual clock and a silent player. No runtime sessions or media I/O.
import {clips,rel} from './graph.js'
import {Conductor} from './conductor.js'

export function hasInput(variables,key){
 return Object.hasOwn(variables,key)&&Boolean(variables[key])
}

// The caller owns time. A batch route can jump to the next media boundary,
// while an interactive rehearsal can sample the identical player per frame.
// Stop the supplied clock for pause. During GO waits only scoreTime freezes.
export function silentPlayer(g,entered=()=>{}){
 let pos=0,active=[],changes=0
 const starts=new Map(),cut=new Set(),fades=new Map(),levels=new Map()
 return {
  get changes(){return changes},
  enter(i,leave={}){
   pos=0;active=[];starts.clear();cut.clear();fades.clear();levels.clear()
   for(const x of clips(g.tree.scenes[i]||{}))if(!g.manual.has(x.id))starts.set(x.id,x.start)
   entered(i,leave)
   return true
  },
  stop(){},pause(){},resume(){},
  fire(id){
   if(starts.has(id))return false
   starts.set(id,pos);changes++
   // Later Cues in this same dispatch can automate the newly fired clip.
   // Never mutate a frame that was already handed to the conductor.
   active=[...active,id]
   return true
  },
  cut(id){if(!starts.has(id)||cut.has(id))return false;cut.add(id);changes++;return true},
  cueLevel(id,value){
   if(!active.includes(id)||cut.has(id)||fades.has(id))return false
   levels.set(id,value);return true
  },
  cueFade(id,ms){
   if(!active.includes(id)||cut.has(id)||fades.has(id))return false
   const clip=g.find(id),end=clip.loop==='scene'?Infinity:starts.get(id)+clip.length
   fades.set(id,{start:pos,end:Math.min(pos+ms,end)});changes++;return true
  },
  level(id){
   if(!active.includes(id)||cut.has(id))return 0
   const fade=fades.get(id),level=levels.get(id)??1
   return fade?level*Math.max(0,(fade.end-pos)/(fade.end-fade.start)):level
  },
  sample(index,position,showPosition){
   pos=position
   let delta=Infinity
   const completed=[],held=[],faded=[];active=[]
   for(const [id,start] of starts){
    const x=g.find(id)
    if(cut.has(id))continue
    if(fades.has(id)){
     const left=fades.get(id).end-pos
     if(left<=0){completed.push(id);faded.push(id);continue}
     delta=Math.min(delta,left)
    }
    if(pos<start)delta=Math.min(delta,start-pos)
    else if(x.loop!=='scene'&&pos>=start+x.length){
     completed.push(id);if(x.hold)held.push(id)
    }else{
     active.push(id)
     if(x.loop!=='scene')delta=Math.min(delta,start+x.length-pos)
    }
   }
   return {delta,frame:{index,state:'playing',position,showPosition,active,held,completed,faded,pausedClips:[]}}
  }
 }
}

export async function walk(g, vars, supplied, choices, enqueue, planner=null, ballots=null){
 let pos=0,show=0,frames=0
 const actions=[], picked={},transitions=[],waiting=new WeakMap()
 const player=silentPlayer(g,(_,leave)=>{
  if(Object.keys(leave).length)transitions.push({show,leave})
  pos=0
 })
 const c=new Conductor(g,player,async()=>({simulation:true}),()=>{})
 const recorded=new Map()
 c.bus.on('interaction',event=>{
  const variable=g.find(event.id).interaction.output||'互动结果'
  recorded.set(event.seq,c.samples.get(variable)||'其他')
 })
 if(planner)planner.observe(c)
 c.start(null,vars)
 let reason=''
 while(!c.terminal&&++frames<=2048){
  const k=c.turn,entering=c.entering,serial=player.changes
  let {delta,frame}=player.sample(c.index,pos,show)
  c.frame(frame)
  if(c.terminal||c.turn!==k||entering||serial!==player.changes)continue
  const marker=c.markerLine?.[c.markerIndex]
  if(marker&&!c.markerWait)delta=Math.min(delta,Math.max(0,marker.at-c.scoreTime()))
  if(c.branch){
   const b=c.branch
   const selected=planner?planner.choose(b,b.arms.map(a=>({value:a.id,label:a.name})),c):choices[b.id]
   if(planner&&!selected)break
   const a=b.arms.find(x=>x.id===selected)||b.arms[0]
   if(!picked[b.id]&&!choices[b.id])for(const alt of b.arms)if(alt!==a)enqueue({...picked,[b.id]:alt.id})
   picked[b.id]=a.id
   actions.push({kind:'branch',name:a.name,show})
   await c.approve(b.id,a.id);continue
  }
  const gate=c.gates.find(g=>g.state==='waiting'||g.state==='future'&&rel(g.n).trigger==='manual')
  if(gate){
   const n=gate.n
   // Inject a delayed signal only in the test clock. Earlier scheduled events still win.
   if(!waiting.has(gate)){
    const duration=n.interaction?.kind==='vote'?(n.interaction.seconds||0)*1000:0
    waiting.set(gate,show+duration+1370)
   }
   if(show<waiting.get(gate)){
    for(const pending of c.gates){
     const r=rel(pending.n)
     if(!c.markerWait&&!pending.n.cue&&pending.state==='future'&&r.trigger==='elapsed'){
      const delay=Math.ceil(r.seconds*1000)-(c.step===c.scene?c.scoreTime():show-c.base)
      if(delay>0)delta=Math.min(delta,delay)
     }
    }
    const advance=Math.min(delta,waiting.get(gate)-show)
    pos+=advance;show+=advance;continue
   }
   if(planner&&n.interaction&&gate.state==='waiting'){
    const key=n.interaction.output||'互动结果'
    if(n.interaction.kind==='vote'){
     const options=n.interaction.options.map((label,i)=>({value:String.fromCharCode(65+i),label}))
     const selected=planner.choose(n,options,c)
     if(!selected)break
     c.samples.set(key,selected)
    }else if(g.keys.has(key)&&planner.sample){
     const sample=planner.sample(n,c)
     if(!sample)break
     c.samples.set(key,sample)
    }else if(g.keys.has(key)){
     reason='需要核对该互动的实际输出，未推断后续路线'
     break
    }
   }
   if(ballots&&n.interaction&&gate.state==='waiting'){
    const key=n.interaction.output||'互动结果'
    if(!hasInput(supplied,key))c.samples.set(key,n.interaction.kind==='vote'?ballots(n,c.visit,g.keys.has(key)):vars.get(key))
   }
   actions.push({kind:n.action,name:n.name,show})
   if(n.action==='director'&&gate.state==='waiting')await c.approve(n.id)
   else c.manual(n.id)
   continue
  }
  if(c.manualExit){
   actions.push({kind:'advance',name:c.scene.name,show});c.advance();continue
  }
  for(const gate of c.gates){
   const r=rel(gate.n)
   if(!c.markerWait&&!gate.n.cue&&gate.state==='future'&&r.trigger==='elapsed')
    delta=Math.min(delta,Math.ceil(r.seconds*1000)-(c.step===c.scene?c.scoreTime():show-c.base))
  }
  if(!Number.isFinite(delta)||delta<=0){
   reason=c.markerWait?.g.reason||c.gates.find(g=>g.state==='blocked')?.reason||'没有后续可达事件，请检查等待与循环关系';break
  }
  pos+=delta;show+=delta
 }
 if(frames>2048)reason='超过隔离预演步数，可能有循环'
 if(planner)return {phase:c.phase,reason:c.reason||reason,show}
 const interactionInputs=c.log.filter(event=>event.kind==='interaction').slice(0,32).map(event=>{
  const variable=g.find(event.id).interaction.output||'互动结果'
  const value=recorded.get(event.seq)
  return {objectId:event.id,visit:event.visit,virtualMs:event.show,variable,value,
   source:hasInput(supplied,variable)?'explicit_simulation':'automatic_sample'}
 })
 return {phase:c.phase,reason:c.reason||reason,show,variables:Object.fromEntries(vars),interactionInputs,simulated:actions.slice(0,50),
  transitions:transitions.slice(0,32),events:c.log.length,trace:c.log.slice(0,240).map(({kind,name,id,show,detail,visit})=>({kind,name,id,show,detail,visit}))}
}
