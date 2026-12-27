import {Events,signals,clips,rel,effect} from './graph.js'

// P3 transport owns a locked document. No read from the editor or its undo stack.
export class Conductor {
 constructor(graph,player,permit,paint){
  this.graph=graph;this.player=player;this.permit=permit;this.paint=paint
  this.bus=new Events();this.log=[];this.seen=new Set();this.auto=new Set()
  this.phase='prepared';this.visit=0;this.turn=0;this.gates=[];this.local=new Set()
  this.variables=new Map();this.last={position:0,showPosition:0,active:[],held:[],completed:[],pausedClips:[]}
  this.pending=false;this.sequence=0;this.fifo=[];this.dirty=true
  for(const kind of Object.keys(signals))this.bus.on(kind,e=>{
   if(this.log.length>=10000)this.log.splice(0,500)
   this.log.push(e);this.dirty=true
   if(['sceneStart','sceneEnd','moduleEnd','showStart'].includes(kind))this.seen.add(kind+':'+e.id)
  })
 }
 send(kind,item,text=''){
  return this.bus.fire(kind,{id:item?.id||'',name:item?.name||'',detail:text,at:Math.round(this.last.position),
   show:Math.round(this.last.showPosition),visit:this.visit,scene:this.scene?.id||'',wall:performance.now()})
 }
 update(){
  const redraw=this.dirty;this.dirty=false;this.paint(this,redraw)
 }
 enqueue(task){
  this.fifo.push(task)
  if(this.busy)return
  this.busy=true
  try{
   let depth=0
   while(this.fifo.length){
    if(++depth>1024)throw Error('单次调度包含过多相互触发，请检查循环')
    this.fifo.shift()()
   }
  }catch(e){this.fifo.length=0;this.halt('error',e.message)}
  finally{this.busy=false;this.update()}
 }
 halt(phase='stopped',reason=''){
  if(this.terminal)return
  if(phase==='finished'&&this.scene)this.send('sceneLeave',this.scene)
  this.phase=phase;this.terminal=true;this.reason=reason;this.turn++;this.pending=false
  for(const g of this.gates){
   if(['done','skipped'].includes(g.state))continue
   if(phase==='error'&&rel(g.n).trigger==='failure'){
    g.state='done';this.send('action',g.n,'失败保护 · 结束演出')
   }else g.state=phase==='error'?'failed':'cancel'
  }
  this.send(phase==='error'?'failure':phase==='finished'?'done':'stop',this.scene,reason)
  this.player.stop();this.update()
 }
 start(id,vars,cuts=[]){
  if(this.phase!=='prepared')return
  const first=id?this.graph.find(id):this.graph.first
  if(!first||id&&first.type!=='scene')throw Error('请选择有效场景')
  for(const key of this.graph.keys)if(!this.graph.outputs?.has(key)&&!vars.get(key)?.trim())throw Error('请填写本地变量「'+key+'」')
  this.variables=new Map(vars);this.samples=new Map()
  for(const key of this.graph.outputs||[]){this.samples.set(key,this.variables.get(key));this.variables.delete(key)}
  this.phase='running';this.entryId=first.id
  if(first.type!=='scene'){
   this.index=this.graph.tree.scenes.length
   if(!this.player.enter(this.index))throw Error('启动流程时钟失败')
   this.deferred={next:first}
  }
  this.send('showStart',null,'版本 '+this.graph.doc.revision)
  if(!this.deferred)this.enqueue(()=>{
   this.goto(first)
   for(const clip of cuts)this.local.add('cut'+clip)
  })
 }
 goto(step){
  if(this.phase!=='running')return
  if(!step){
   return this.halt('finished')
  }
  if(this.auto.has(step.id))throw Error('检测到自动回跳「'+step.name+'」，已安全停止')
  this.auto.add(step.id)
  this.step=step;this.turn++;this.gates=[];this.branch=null;this.override=null;this.manualExit=false
  this.base=this.last.showPosition;this.dirty=true
  if(step.type==='branch'){
   this.branch=step
   if(step.mode==='variable'){
    if(step.arms.some(a=>this.graph.outputs?.has(this.graph.tests.get(a.id)?.key)&&!this.variables.has(this.graph.tests.get(a.id).key)))
     throw Error('本分支缺少导演已确认的互动结果，请从对应互动开始')
    const selected=step.arms.filter(a=>this.graph.tests.get(a.id)?.test(this.variables))
    if(selected.length>1)throw Error('「'+step.name+'」有多个匹配结果，请消除歧义')
    const arm=selected[0]||step.arms.find(a=>a.condition.trim()==='else')
    if(!arm)throw Error('「'+step.name+'」没有匹配路径')
    this.send('condition',arm);this.choose(arm)
   }else this.send('waiting',step,'由导演选择路径')
   return
  }
  if(step.type==='control'){
   this.arm([step]);return
  }
  const old=this.scene
  if(old)this.send('sceneLeave',old)
  this.scene=step;this.visit++;this.local.clear();this.ended=false;this.manualExit=false
  const k=this.graph.tree.scenes.indexOf(step)
  this.index=k
  const ok=this.player.enter(k,old?.leave||{})
  this.seen.delete('sceneEnd:'+step.id)
  for(const n of step.nodes)this.seen.delete('moduleEnd:'+n.id)
  if(!ok)throw Error('进入「'+step.name+'」失败，请检查媒体')
  this.last={...this.last,index:k,position:0,active:[],held:[],completed:[],pausedClips:[]}
  this.send('sceneStart',step)
  this.entering=true
 }
 arm(list){
  // Each producer owns its result for this visit. Consumers alone can inherit.
  for(const n of list)if(n.interaction)this.variables.delete(n.interaction.output||'互动结果')
  this.gates=list.map(n=>({n,state:'future'}))
  for(const g of this.gates){
   const r=rel(g.n),k=r.trigger
   if(k==='manual'){this.send('waiting',g.n,'等待手动触发');continue}
   if(k==='flow'||k==='showStart'&&this.step.id===this.entryId||
      k==='sceneStart'&&this.scene?.id===r.source||
      k==='sceneEnd'&&this.step.type==='control'&&this.seen.has(k+':'+r.source)||
      k==='moduleEnd'&&this.step.type==='control'&&this.seen.has(k+':'+r.source)||
      k==='condition'&&this.graph.tests.get(g.n.id).test(this.variables)){
    if(k==='condition')this.send('condition',g.n)
    this.schedule(g)
   }else if(k==='condition'&&this.graph.outputs?.has(this.graph.tests.get(g.n.id).key)&&!this.variables.has(this.graph.tests.get(g.n.id).key)){
    this.send('waiting',g.n,'等待互动结果')
   }else if(k==='condition'||k==='showStart'||this.step.type==='control'&&['sceneStart','sceneEnd','moduleEnd'].includes(k)){
    const msg=k==='condition'?'本轮变量不符合「'+r.test+'」。停止后复位，重新填写变量。':
     k==='showStart'?'本轮已开演。若要随本场启动，请将来源设为「场景进入」。':'本轮未收到该来源。请停止并核对起点及前序路径。'
    this.block(g,msg)
   }
  }
 }
 block(g,why){
  g.state='blocked';g.reason=why;this.send('blocked',g.n,why)
 }
 schedule(g){
  const turn=this.turn
  this.enqueue(()=>{if(turn===this.turn&&g.state==='future')this.trigger(g)})
 }
 trigger(g){
  if(this.phase!=='running'||g.state!=='future'||!this.gates.includes(g))return
  g.state='ready';this.send('ready',g.n)
  if(g.n.action==='director'||g.n.action==='wait'){
   g.state='waiting'
   this.send('waiting',g.n,g.n.action==='director'?'导演确认':rel(g.n).condition)
  }else this.execute(g)
 }
 dispatch(kind,id){
  for(const g of this.gates){
   const r=rel(g.n)
   if(r.trigger===kind&&r.source===id)this.schedule(g)
  }
 }
 execute(g,redirected=false){
  if(!this.gates.includes(g)||this.phase!=='running'||!['waiting','ready'].includes(g.state))return
  const n=g.n,r=rel(n),op=effect(r),target=this.graph.find(r.target)
  g.state='running';this.send('action',n,op)
  if(op==='play'||op==='stopMedia'){
   if(!(op==='play'?this.player.fire(r.target):this.player.cut(r.target)))throw Error('「'+target.name+'」当前无法执行该动作')
   if(op==='stopMedia'){this.send('cut',target);this.local.add('cut'+r.target)}
  }
  if(op==='trigger'||op==='release'){
   const t=this.gates.find(x=>x.n===target)
   if(!t||t===g||!(op==='release'?t.state==='waiting'&&t.n.action==='wait':t.state==='future'&&rel(t.n).trigger==='manual'))throw Error('目标未就绪，不能提前触发「'+target.name+'」')
   this.enqueue(()=>op==='release'?this.release(t):this.trigger(t))
  }
  g.state='done';this.send('moduleEnd',n)
  this.dispatch('moduleEnd',n.id)
  if(op==='end'){this.halt('finished');return}
  if(op==='enter'||op==='stopScene'||op==='next'&&!redirected&&
   (this.step.type==='control'||this.step.nodes.every(x=>effect(rel(x))!=='next'||['done','skipped'].includes(this.gates.find(y=>y.n===x)?.state)))){
   const turn=this.turn
   this.enqueue(()=>{
    if(this.turn!==turn)return
    const dest=op==='enter'?target:this.override||this.graph.next.get(this.step.id)
    if(op==='stopScene'&&this.scene){
     // Silence every source, even when the next step is a waiting branch.
     this.send('sceneLeave',this.scene,'停止本场')
     this.index=this.graph.tree.scenes.length
     if(!this.player.enter(this.index))throw Error('停止当前场景失败')
     this.scene=null;this.step=null;this.turn++;this.gates=[]
     this.deferred={next:dest}
     return
    }
    this.goto(dest)
   })
  }else if(this.step.type==='control')this.enqueue(()=>this.goto(this.graph.next.get(n.id)))
 }
 release(g,redirected=false){
  if(!g||g.state!=='waiting'||!this.gates.includes(g)||this.phase!=='running')return
  this.send('released',g.n);this.execute(g,redirected)
 }
 manual(id){
  if(this.phase!=='running')return false
  const g=this.gates.find(x=>x.n.id===id)
  if(!g)return false
  const waiting=g.n.action==='wait'&&g.state==='waiting'
  if(!waiting&&!(g.state==='future'&&rel(g.n).trigger==='manual'))return false
  this.auto.clear();this.send('manual',g.n)
  this.enqueue(()=>waiting?this.release(g):this.trigger(g));return true
 }
 choose(arm){
  const node=this.branch
  if(!node?.arms.includes(arm))throw Error('无效的分支路径')
  this.send('arm',arm,node.name)
  for(const a of node.arms)if(a!==arm)this.send('skip',a)
  this.branch=null
  this.enqueue(()=>this.goto(arm.nodes[0]||this.graph.next.get(node.id)))
 }
 // Pure route preview. The authority to release remains exclusively in approve().
 interactionRoute(node,value){
  const matches=[],skipped=[],vars=new Map(this.variables)
  if(node.interaction){
   const output=node.interaction.output||'互动结果'
   if(value!==undefined)vars.set(output,value)
   for(const other of this.gates){
    const t=this.graph.tests.get(other.n.id)
    if(other.state==='future'&&t?.key===output)(t.test(vars)?matches:skipped).push(other)
   }
  }
  const exits=matches.filter(x=>['enter','end','stopScene','next'].includes(effect(rel(x.n))))
  return {matches,skipped,exits}
 }
 async approve(id,armId=null){
  if(this.pending||this.phase!=='running'||this.entering)return false
  const g=this.gates.find(x=>x.n.id===id&&x.n.action==='director'&&x.state==='waiting')
  const arm=this.branch?.id===id&&this.branch.mode!=='variable'?this.branch.arms.find(a=>a.id===armId):null
  if(!arm&&!(g&&armId===null))return false
  const turn=this.turn,token=++this.sequence
  this.pending=true;this.dirty=true;this.update()
  try{
   const ok=await this.permit(arm?'branch':'director',id,armId)
   if(!ok||turn!==this.turn||token!==this.sequence||this.phase!=='running'||arm&&!this.branch?.arms.includes(arm)||g?.state==='done')return false
   this.auto.clear()
   this.enqueue(()=>{
    if(g?.n.interaction){
     const output=g.n.interaction.output||'互动结果'
     if(!ok.simulation&&(!ok.value||ok.variable!==output))throw Error('互动结果尚未核对')
     this.variables.set(output,ok.simulation?(this.samples.get(output)||'其他'):ok.value)
     this.send('interaction',g.n,ok.simulation?'隔离预演':ok.value)
    }
    this.send('director',arm||g.n)
    if(arm)this.choose(arm)
    else {
     const {matches,skipped,exits}=this.interactionRoute(g.n)
     for(const other of skipped){other.state='skipped';this.send('skip',other.n,'本轮互动结果不匹配')}
     if(exits.length>1)throw Error('互动结果同时命中多个出口，请核对条件')
     for(const other of matches)this.schedule(other)
     this.release(g,exits.length>0)
    }
   })
   return true
  }finally{if(token===this.sequence){this.pending=false;this.dirty=true;this.update()}}
 }
 emergencyJump(id){
  const target=this.graph.find(id)
  if(this.phase!=='running'||this.pending||this.entering||this.busy||!this.scene||this.scene!==this.step||
     this.scene.nodes.length||!target||!this.graph.destinations(this.scene).includes(target))return false
  this.auto.clear();this.send('requested',target,'应急跳场')
  this.enqueue(()=>this.goto(target))
  return true
 }
 selectNext(id){
  if(this.phase!=='running'||this.step.type!=='scene'||this.entering)return
  const n=id&&this.graph.find(id)
  if(id&&!this.graph.destinations(this.step).includes(n))throw Error('不能改道绕过控制或分支，请按总谱放行')
  this.override=n||null;this.send('requested',n);this.update()
 }
 advance(){
  if(!this.manualExit||this.step.type!=='scene'||this.phase!=='running')return false
  this.auto.clear();this.send('manual',this.step);this.enqueue(()=>this.goto(this.override||this.graph.next.get(this.step.id)));return true
 }
 pause(){
  if(!['paused','running'].includes(this.phase))return
  const pause=this.phase==='running'
  this.sequence++;this.pending=false
  this.phase=pause?'paused':'running';this.send(pause?'pause':'resume',this.scene)
  this.update()
  return Promise.resolve(pause?this.player.pause():this.player.resume()).catch(e=>this.halt('error',e.message))
 }
 clip(id,op){
  const visible=this.last.active.includes(id)||this.last.held.includes(id)||this.last.pausedClips.includes(id)
  const belongs=clips(this.scene||{}).some(c=>c.id===id)
  if(this.phase!=='running'||!visible||!belongs&&op!=='cut'||!['pauseClip','resumeClip','cut'].includes(op))return false
  if(!this.player[op](id))return false
  if(op==='cut')this.local.add('cut'+id)
  this.send(({pauseClip:'clipPause',resumeClip:'clipResume',cut:'cut'})[op],this.graph.find(id));this.update();return true
 }
 frame(v){
  if(this.terminal||this.phase==='prepared')return
  if(v.state==='error'){this.halt('error',v.message||'媒体执行中断');return}
  if(this.phase==='paused'&&v.state==='paused'&&v.index===this.index){
   this.last=v;this.dirty=true;this.update();return
  }
  if(this.phase!=='running'||this.index!=null&&v.index!==this.index||v.state!=='playing')return
  this.last=v
  this.enqueue(()=>{
   if(this.deferred){
    const {next}=this.deferred
    this.deferred=null;this.goto(next);return
   }
   const scene=this.scene,local=this.step===scene
   if(this.entering&&local){
    this.entering=false;this.arm(scene.nodes)
    this.dirty=true
   }
   if(scene){
    for(const id of v.active)if(!this.local.has('on'+id)){
     this.local.add('on'+id);this.send('playing',this.graph.find(id))
    }
    for(const id of v.held)if(!this.local.has('hold'+id)){
     this.local.add('hold'+id);this.send('hold',this.graph.find(id))
    }
    for(const id of v.completed){
     const c=this.graph.find(id)
     if(!c||this.local.has('end'+id)||this.local.has('cut'+id))continue
     this.local.add('end'+id)
     if(c.kind!=='image')this.send(c.kind+'End',c)
     this.send('mediaEnd',c);this.dispatch('mediaEnd',id)
    }
   }
   for(const g of this.gates){
    const r=rel(g.n)
    if(g.state==='future'&&r.trigger==='mediaEnd'&&this.local.has('cut'+r.source)){
     this.block(g,'来源片段已停止，无法收到自然完成事件。请停止后重新准备。')
    }
    if(g.state==='future'&&r.trigger==='elapsed'&&(local?v.position:v.showPosition-this.base)>=r.seconds*1000){
     this.send('elapsed',g.n);this.schedule(g)
    }
   }
   if(!local)return
   const list=clips(scene),finite=list.filter(c=>c.loop!=='scene'&&!this.graph.manual.has(c.id))
   const finished=c=>this.local.has('end'+c.id)||this.local.has('cut'+c.id)
   if(!this.ended&&finite.every(finished)&&(!list.length||finite.length||list.every(finished))){
    this.ended=true;this.send('sceneEnd',scene);this.dispatch('sceneEnd',scene.id)
   }
   const hasExit=this.gates.some(g=>['next','enter','end','stopScene'].includes(effect(rel(g.n)))&&rel(g.n).trigger!=='failure')
   if(hasExit||this.gates.some(g=>!['done','skipped'].includes(g.state)&&rel(g.n).trigger!=='failure'))return
   if(!list.length||list.some(c=>c.loop==='scene'&&!finished(c))){
    if(!this.manualExit){this.manualExit=true;this.dirty=true}
    return
   }
   if(list.every(finished)){
    const turn=this.turn
    this.enqueue(()=>{if(turn===this.turn)this.goto(this.override||this.graph.next.get(scene.id))})
   }
  })
 }
}
