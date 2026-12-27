import {index} from '../score.js'

export const signals={
 interaction:'互动结果',
 showStart:'演出开始',sceneStart:'场景进入',sceneEnd:'场景完成',sceneLeave:'场景离开',
 elapsed:'时间到达',mediaEnd:'媒体完成',audioEnd:'声音结束',videoEnd:'影像结束',
 moduleEnd:'模块完成',director:'导演确认',manual:'手动触发',condition:'条件成立',
 blocked:'条件未满足',flow:'流程到达',failure:'执行失败',arm:'选定路径',resume:'继续',pause:'暂停',stop:'停止',
 released:'已放行',waiting:'等待信号',ready:'条件满足',action:'正在执行',done:'演出结束',
 playing:'媒体启动',cut:'停止媒体',cancel:'取消等待',hold:'保持画面',skip:'跳过路径',
 requested:'指定下一场',clipPause:'暂停片段',clipResume:'继续片段',
 layerMute:'撤下扩展',layerRestore:'恢复扩展'
}
export class Events {
 constructor(){this.channels=new Map();this.seq=0;for(const k of Object.keys(signals))this.register(k)}
 register(k){if(!this.channels.has(k))this.channels.set(k,new Set())}
 on(k,cb){
  const list=this.channels.get(k)
  if(!list)throw Error('未知事件')
  list.add(cb);return ()=>list.delete(cb)
 }
 fire(k,data){
  if(!this.channels.has(k))throw Error('未知事件')
  const evt=Object.freeze({...data,kind:k,seq:++this.seq})
  for(const cb of [...this.channels.get(k)])cb(evt)
  return evt
 }
}
export const clips=s=>(s.tracks||[]).flatMap(t=>t.clips)
export const rel=n=>n.relation||{trigger:'flow',source:null,seconds:0,condition:'',target:n.action==='jump'?null:'next'}
export const effect=r=>r.effect||(r.target==='next'?'next':'enter')
export function condition(text){
 const parts=/^([a-zA-Z0-9_\u4e00-\u9fff]{1,32})\s*(==|!=)\s*([\u4e00-\u9fffa-zA-Z0-9_ .-]{1,64})$/u.exec((text||'').trim())
 if(!parts)throw Error('请填写本地条件，例如「路线 == 星空」')
 const [,key,op,v]=parts
 return {key,test:vars=>vars.has(key)&&(op==='=='?vars.get(key)===v.trim():vars.get(key)!==v.trim())}
}
function lock(obj){
 if(obj&&typeof obj==='object'&&!Object.isFrozen(obj)){
  for(const child of Object.values(obj))lock(child)
  Object.freeze(obj)
 }
 return obj
}
export function prepare(document){
 const doc=lock(structuredClone(document)),root=doc.content.score,tree=index(root)
 const next=new Map(),media=new Map(),manual=new Set(),keys=new Set(),ordered=[],tests=new Map()
 if(!tree.scenes.length)throw Error('请先添加一个场景')
 function walk(nodes,after=null){
  nodes.forEach((n,i)=>{
   const tail=nodes[i+1]||after
   ordered.push(n);next.set(n.id,tail)
   if(n.type==='branch'){
    for(const a of n.arms){
     if(n.mode==='variable'&&a.condition.trim()!=='else'){
      const t=condition(a.condition);keys.add(t.key);tests.set(a.id,t)
     }
     walk(a.nodes,tail)
    }
   }
   if(n.type==='scene')for(const clip of clips(n))media.set(clip.id,clip)
  })
 }
 walk(root.nodes)
 const find=id=>tree.get(id)||media.get(id)
 const links=new Map(),autojump=new Map(),deferred=new Set(),cueStarts=new Set()
 for(const {n,parent} of tree.map.values()){
  if(n.type!=='control')continue
  const r=rel(n),doWhat=effect(r)
  const bad=m=>{throw Error('「'+n.name+'」'+m)}
  if(!r.target||r.target!=='next'&&!find(r.target))bad('缺少执行目标')
  if(r.source&&!find(r.source))bad('找不到事件来源')
  if(r.trigger==='condition'){
   const t=condition(r.test);keys.add(t.key);tests.set(n.id,t)
  }
  if(n.cue||doWhat==='cue'){
   if(parent.type!=='scene'||!n.cue||doWhat!=='cue'||r.trigger!=='elapsed'||!Number.isFinite(r.seconds)||
     r.seconds<0||r.seconds>86400||Math.round(r.seconds*1000)/1000!==r.seconds||
     r.target!=='next'||r.source!=null||n.interaction||!['event','director'].includes(n.action)||
     !Array.isArray(n.cue.actions)||n.cue.actions.length>64||typeof n.cue.test!=='string')bad('Cue 设置不完整')
   if(n.cue.test){
    if(n.action!=='event')bad('条件 Cue 不能同时等待导演')
    const t=condition(n.cue.test);keys.add(t.key);tests.set(n.id,t)
   }
   const targets=new Set(),local=new Map(clips(parent).map(c=>[c.id,c]))
   for(const a of n.cue.actions){
    const clip=local.get(a?.clipId)
    if(!clip||targets.has(a.clipId))bad('请检查重复或已移除的目标片段')
    targets.add(a.clipId)
    if(a.op==='play'){
     if(cueStarts.has(a.clipId))bad('同一片段只能指定一个起播点')
     cueStarts.add(a.clipId)
    }else if(a.op==='level'){
     if(clip.kind!=='audio'||!Number.isFinite(a.level)||a.level<0||a.level>2)bad('音量设置无效')
    }else if(a.op==='fade'){
     if(clip.kind!=='audio'||!Number.isInteger(a.ms)||a.ms<1||a.ms>60000)bad('淡出时长无效')
    }else if(a.op!=='stop')bad('未知的 Cue 动作')
   }
  }
  if(r.trigger==='failure'&&(doWhat!=='end'||n.action!=='event'))bad('失败处理只允许安全结束')
  if(r.trigger==='mediaEnd'&&media.get(r.source)?.loop==='scene')bad('持续循环的片段没有自然终点')
  if(doWhat==='play')manual.add(r.target)
  if(doWhat==='trigger'&&rel(find(r.target)).trigger!=='manual')bad('请先把目标模块设为手动触发')
  if(doWhat==='release'&&find(r.target).action!=='wait')bad('只能释放具名等待')
  if(r.trigger==='moduleEnd')links.set(n.id,r.source)
  if(parent.type==='scene'){
   if(['sceneStart','sceneEnd'].includes(r.trigger)&&r.source!==parent.id)bad('场内关系需绑定当前场景')
   if(r.trigger==='moduleEnd'&&tree.parent(r.source)!==parent)bad('请绑定本场控制')
  }
  if(doWhat==='enter'&&n.action!=='wait'&&n.action!=='director'&&['flow','sceneStart','showStart','elapsed','mediaEnd','sceneEnd'].includes(r.trigger)){
   autojump.set(parent.type==='scene'?parent.id:n.id,r.target)
  }
 }
 for(const id of cueStarts){
  if(manual.has(id))throw Error('「'+find(id).name+'」已由其他控制起播，请只保留一个起播点')
  manual.add(id)
 }
 // Starts at or beyond a hold must not be submitted to the audio clock
 // until the director releases it. Already playing sources keep their clock.
 for(const scene of tree.scenes){
  const firstHold=scene.nodes.reduce((at,n)=>n.cue&&(n.action==='director'||n.cue.test)?
   Math.min(at,Math.round(rel(n).seconds*1000)):at,Infinity)
  for(const c of clips(scene))if(c.start>=firstHold&&!manual.has(c.id)){
   deferred.add(c.id);manual.add(c.id)
  }
  const writes=new Map()
  for(const n of scene.nodes)if(n.interaction){
   const key=n.interaction.output||'互动结果'
   if(keys.has(key)&&writes.has(key))throw Error('「'+scene.name+'」有多项互动写入「'+key+'」，请分别命名结果变量')
   writes.set(key,n)
  }
  // The score clock stops at a conditional Cue but media already playing
  // can still finish. Follow producers through module and media references,
  // including the authored order of Cues with an identical timecode.
  if(!scene.nodes.some(n=>n.cue?.test))continue
  const order=new Map(scene.nodes.map((n,i)=>[n.id,i])),starts=new Map()
  for(const n of scene.nodes)for(const a of n.cue?.actions||[])if(a.op==='play')starts.set(a.clipId,n)
  for(const n of scene.nodes)if(n.cue?.test){
   const key=tests.get(n.id).key,producer=writes.get(key)
   if(!producer)continue
   const seen=new Set(),at=rel(n).seconds
   const later=source=>rel(source).seconds>at||rel(source).seconds===at&&order.get(source.id)>=order.get(n.id)
   let source=producer,blocked=false
   while(source&&!seen.has(source.id)){
    seen.add(source.id)
    if(source.cue){blocked=later(source);break}
    const r=rel(source)
    if(r.trigger==='moduleEnd'){source=find(r.source);continue}
    if(r.trigger==='mediaEnd'){
     const start=starts.get(r.source)
     blocked=start?later(start):deferred.has(r.source)&&media.get(r.source).start>=Math.round(at*1000)
    }else blocked=r.trigger==='sceneEnd'||r.trigger==='elapsed'&&Math.round(r.seconds*1000)>Math.round(at*1000)||
      r.trigger==='condition'&&tests.get(source.id)?.key===key
    break
   }
   if(blocked)throw Error('「'+producer.name+'」无法在条件 Cue「'+n.name+'」前取得结果。请提前触发互动，或调整它等待的来源。')
  }
 }
 const outputs=new Set([...tree.map.values()].flatMap(({n})=>n.interaction?[n.interaction.output||'互动结果']:[]))
 for(const [id] of links){
  let p=id
  const seen=new Set()
  while(links.has(p)){
   if(seen.has(p))throw Error('「'+find(id).name+'」的模块完成关系互相等待')
   seen.add(p);p=links.get(p)
  }
 }
 // Follow deterministic exits. No traversal through an operator decision.
 for(const [id] of autojump){
  const seen=new Set()
  let obj=find(id)
  while(obj){
   if(seen.has(obj))throw Error('自动跳转会反复进入「'+obj.name+'」，请插入人工门控')
   seen.add(obj)
   if(autojump.has(obj.id)){obj=find(autojump.get(obj.id));continue}
   if(obj.type==='branch'||obj.type==='control'&&['wait','director'].includes(obj.action))break
   if(obj.type==='scene'&&(obj.nodes.some(c=>['director','wait'].includes(c.action))||!clips(obj).length))break
   obj=next.get(obj.id)
  }
 }
 // A live detour may choose another scene only in the current uninterrupted group.
 // The author can still design a jump, or select an explicit starting point before opening.
 function destinations(step){
  if(step?.type!=='scene'||step.nodes.some(n=>rel(n).trigger!=='failure'&&['enter','end','stopScene'].includes(effect(rel(n)))))return []
  const siblings=tree.parent(step.id).nodes,from=siblings.indexOf(step),list=[]
  if(next.get(step.id)?.type!=='scene')return []
  for(const direction of [-1,1]){
   for(let i=from+direction;i>=0&&i<siblings.length;i+=direction){
    const other=siblings[i]
    if(other.type!=='scene')break
    list.push(other)
    if(other.nodes.length)break
   }
  }
  return list.sort((a,b)=>siblings.indexOf(a)-siblings.indexOf(b))
 }
 return {doc,tree,next,ordered,find,keys,outputs,tests,manual,deferred,cueStarts,media,destinations,first:root.nodes[0]}
}
