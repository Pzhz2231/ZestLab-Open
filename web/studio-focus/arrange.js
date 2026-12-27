import {prepare,rel,effect,condition} from '../run/graph.js'
import {ballotPaths} from '../run/ballot-paths.js'
import {validName} from '../api.js'

import {index,relocate,scene,arm,branch} from '../score.js'
import {accepts,end,newClip,newTrack,validate} from '../scene/model.js'

// Audio and picture each start at zero. Consecutive files of the same kind
// follow the existing material. Never change mute, solo, trim or loop settings
// on an authored track to make an insertion fit.
function chooseTrack(tracks,asset){
 const audio=asset.kind==='audio'
 const solo=audio&&tracks.some(t=>t.solo)
 const available=tracks.filter(t=>accepts(t,asset.kind)&&!t.muted&&
  (!audio||t.gain>0)&&(!solo||t.solo)&&!t.clips.some(c=>c.loop==='scene'))
 const track=audio?available.find(t=>t.kind==='music')||available[0]:available.at(-1)
 if(track)return track
 if(solo)throw Error('独奏轨道无法追加素材，请先在专业模式关闭独奏或调整循环。')
 const created=newTrack(audio?'music':'visual',tracks)
 tracks.push(created)
 return created
}
export function placeAssets(data,sceneId,selection){
 const scene=index(data).get(sceneId)
 if(scene?.type!=='scene')throw Error('场次已变化，请重新选择。')
 if(!selection.length)throw Error('请选择要放入本场的素材。')
 const tracks=structuredClone(scene.tracks||[])
 const library=[...(data.assets||[])]
 const clips=[]
 for(const item of selection){
  // A library choice preserves its exact ID even for identical media. Only
  // incoming uploads may reuse an existing content-addressed library item.
  let asset=library.find(a=>a.id===item.id)
  if(asset&&asset.hash!==item.hash)throw Error('素材版本已变化，请重新选择。')
  if(!asset)asset=library.find(a=>a.hash===item.hash&&a.kind===item.kind&&a.ms===item.ms&&a.name===item.name)
  if(!asset){asset=item;library.push(item)}
  const track=chooseTrack(tracks,asset)
  const start=track.clips.length?end(track.clips.at(-1)):0
  const clip=newClip(asset,start)
  validate(track,clip,asset)
  track.clips.push(clip)
  clips.push({track:track.id,clip:clip.id,start})
 }
 // Publish the complete batch to the Session draft only after every clip fits.
 scene.tracks=tracks
 data.assets=library
 return clips
}

export function facts(scene){
 const clips=(scene.tracks||[]).flatMap(t=>t.clips)
 const duration=clips.reduce((ms,c)=>Math.max(ms,end(c)),0)
 const pending=clips.filter(c=>!c.assetId)
 const extended=clips.some(c=>c.loop==='scene'||c.hold)
 return {duration,pending,extended,count:clips.length}
}
export function durationText(ms){
 if(ms<60000)return Number((ms/1000).toFixed(3))+' 秒'
 const secs=Math.ceil(ms/1000),pad=n=>String(n).padStart(2,'0')
 return (secs>=3600?Math.floor(secs/3600)+':':'')+pad(Math.floor(secs/60)%60)+':'+pad(secs%60)
}

// The scene list omits global controls and branch machinery. Never drag a
// scene across those boundaries without showing the full professional score.
export function canReorder(tree,id,to){
 const parent=tree.parent(id)
 if(!parent?.nodes||parent!==tree.parent(to)||id===to)return false
 const from=parent.nodes.indexOf(tree.get(id)),at=parent.nodes.indexOf(tree.get(to))
 return from>=0&&at>=0&&parent.nodes.slice(Math.min(from,at),Math.max(from,at)+1).every(n=>n.type==='scene')
}
export function reorder(tree,id,to,after){
 if(!canReorder(tree,id,to))throw Error('两场之间有控制或分支，请在专业模式的总谱中调整。')
 const parent=tree.parent(to)
 const at=parent.nodes.indexOf(tree.get(to))+(after?1:0)
 relocate(tree,id,parent.id||'root',at)
}

// Show the actual visual in the current frame, including same-track holds.
// Rendering from the preview source is left to the shared Studio monitor.
export function pictured(scene,ms){
 let result=null
 for(const track of scene.tracks||[]){
  if(track.muted||track.kind!=='visual')continue
  const clip=track.clips.findLast(c=>c.start<=ms)
  if(clip&&(clip.hold||end(clip)>ms))result=clip
 }
 return result
}

// One history entry per component, even when it brings its own first scene.
export function putComponent(data,sceneId,node,existing=false){
 const tree=index(data)
 const target=sceneId?tree.get(sceneId):null
 if(sceneId&&target?.type!=='scene'||!sceneId&&tree.scenes.length)throw Error('场次已变化，请重新选择。')
 if(existing){
  const i=target?.nodes.findIndex(n=>n.id===node.id)
  if(!(i>=0))throw Error('组件已移除。')
  target.nodes[i]=node
  return sceneId
 }
 if(tree.get(node.id))throw Error('组件已存在。')
 if(node.interaction){
  const used=new Set([...tree.map.values()].map(({n})=>n.interaction?.output).filter(Boolean))
  const base=node.interaction.output||'互动结果'
  for(let i=2;used.has(node.interaction.output);i++)node.interaction.output=base+i
 }
 if(target){target.nodes.push(node);return target.id}
 const first=scene(node.name)
 first.nodes.push(node)
 data.nodes.push(first)
 return first.id
}

// Keep the original predicate operator, arm order and the final else intact.
// Only a direct fork or a set of local exits can be rewired. If another
// control also reads the variable, changing just this mapping can desync it.
function routeEdit(graph,parent,item,next,key,options){
 if(options.some(row=>row.issue||!row.target))return
 const tests=[...graph.tests].filter(([,t])=>t.key===key).map(([id])=>graph.tree.get(id))
 if(!tests.length)return
 const fork=next?.type==='branch'&&next.mode==='variable'&&['next','stopScene'].includes(effect(rel(item)))&&
  graph.tree.parent(next.id)===graph.tree.parent(parent.id)&&
  tests.every(n=>next.arms.includes(n))&&options.every(o=>o.origin===item.id)
 const local=tests.every(n=>parent.nodes.includes(n)&&['event','jump'].includes(n.action)&&
  ['enter','end','next','stopScene'].includes(effect(rel(n))))
 if(!fork&&!local)return
 const slots=options.map(o=>{
  if(local)return o.origin
  const vars=new Map([[key,o.value]])
  return (next.arms.find(a=>graph.tests.get(a.id)?.test(vars))||
   next.arms.find(a=>a.condition.trim()==='else'))?.id
 })
 if(!slots.every(Boolean)||new Set(slots).size<2)return
 return {slots,tests:tests.map(n=>n.id),fork:fork?next.id:null}
}
// Inspect the authored score even when an invalid predicate or duplicated
// output prevents prepare() from building a playable graph. Only ballotPaths
// can assert a winning destination. A reference alone proves no execution.
export function voteLinks(data,id){
 const tree=index(data),vote=tree.get(id),scene=tree.parent(id)
 if(vote?.interaction?.kind!=='vote'||scene?.type!=='scene')return []
 const key=vote.interaction.output||'互动结果',rows=new Map()
 const label=n=>n?.type==='scene'?tree.num(n.id)+' · '+n.name:n?.name
 const add=(n,field,kind,description)=>{
  if(n&&!rows.has(n.id))rows.set(n.id,{id:n.id,field,kind,description})
 }
 const matches=text=>{
  try{return condition(text).key===key}
  catch{return (text||'').trim().match(/^[a-zA-Z0-9_\u4e00-\u9fff]+/u)?.[0]===key}
 }
 function following(n){
  const owner=tree.parent(n.id),list=owner.nodes
  const sibling=list[list.indexOf(n)+1]
  return sibling||owner.type==='arm'&&following(tree.parent(owner.id))
 }
 const direct=['next','stopScene'].includes(effect(rel(vote)))?following(scene):null
 for(const {n,parent} of tree.map.values()){
  if(n.id===id||!n.id)continue
  if(n.interaction&&(n.interaction.output||'互动结果')===key)
   add(n,'output','共用结果',label(parent)+' · '+(n.interaction.title||n.name))
  if(n.type==='branch'){
   if(n.mode==='variable'&&(n===direct||n.arms.some(a=>matches(a.condition)))){
    for(const a of n.arms){
     const text=a.condition.trim(),to=a.nodes[0]
     const kind=text==='else'?'兜底路径':matches(text)?'分支条件':'其他条件'
     add(a,'condition',kind,[text==='else'?'其余情况':text||'条件待填写',n.name+' / '+a.name,label(to)].filter(Boolean).join(' → '))
    }
   }else if(n===direct)add(n,'branchType','导演选择',n.name+' · '+n.arms.length+' 条路径')
  }
  if(n.type!=='control')continue
  const r=rel(n),target=tree.get(r.target),op=effect(r)
  const where=parent?.type==='scene'?label(parent)+' / ':''
  const to=op==='end'?'结束演出':op==='enter'?label(target)||'待指定场次':''
  if(r.trigger==='condition'&&(matches(r.test)||parent===scene))
   add(n,'test',matches(r.test)?'结果条件':'其他条件',[where+n.name,r.test||'条件待填写',to].filter(Boolean).join(' → '))
  else if(r.source===id||parent===scene&&['director','wait','jump'].includes(n.action)&&r.trigger!=='failure')
   add(n,'trigger',r.source===id?'后续动作':'同场控制',[where+n.name,to].filter(Boolean).join(' → '))
 }
 add(vote,'output','本轮结果',key+' · '+(vote.interaction.title||vote.name))
 return [...rows.values()]
}

export function votePlan(data,id){
 const graph=prepare({name:data.name,content:{score:{nodes:data.nodes}}})
 const item=graph.tree.get(id),vote=item?.interaction
 if(vote?.kind!=='vote')throw Error('投票已变化，请重新选择。')
 const parent=graph.tree.parent(id)
 const options=ballotPaths(graph).find(g=>g.node===id)?.options
 if(!options)throw Error('请先把投票放在场景里。')
 const key=vote.output||'互动结果',next=graph.next.get(parent.id)
 const routed=graph.keys.has(key)
 const shared=[...graph.tree.map.values()].some(({n})=>n.id!==id&&n.interaction&&(n.interaction.output||'互动结果')===key)
 const simple=parent.nodes.length===1&&(!next||next.type==='scene')&&
  ['flow','sceneStart'].includes(rel(item).trigger)&&effect(rel(item))==='next'
 const mapping=routed&&!shared?routeEdit(graph,parent,item,next,key,options):null
 const reason=shared?'多项互动共用「'+key+'」，改动前请核对每一处引用。':
  mapping?'每个选项胜出时，按下方路线继续。':
  routed?'本轮涉及其他条件或门控，请在专业模式调整。':
  !simple?'本场还有其他流程。请在专业模式核对分支。':''
 const path=[]
 for(let a=graph.tree.parent(parent.id);a?.type==='arm';a=graph.tree.parent(graph.tree.parent(a.id).id))path.unshift(a.name)
 return {key,options,reason,routed,parent:parent.id,next:next?.name,mapping,path}
}

// order[i] is the old option index whose route is assigned to option i.
// Never move scenes or replace a binding with a copy of its first scene.
export function mapVote(data,id,order){
 const {options,mapping}=votePlan(data,id)
 if(!mapping||!Array.isArray(order)||order.length!==options.length||new Set(order).size!==options.length||
  ![...order].every(i=>Number.isInteger(i)&&i>=0&&i<options.length))throw Error('去向已变化，请重新核对。')
 const tree=index(data)
 const rename=new Map(order.map((from,to)=>[options[from].value,options[to].value]))
 for(const test of mapping.tests){
  const node=tree.get(test),owner=mapping.fork?node:node.relation,field=mapping.fork?'condition':'test'
  owner[field]=owner[field].replace(/([!=]=\s*)([A-Z])(\s*)$/u,(_,a,b,c)=>a+(rename.get(b)||b)+c)
 }
 if(mapping.fork)for(const arm of tree.get(mapping.fork).arms){
  const old=mapping.slots.indexOf(arm.id)
  if(old===-1||mapping.slots.lastIndexOf(arm.id)!==old)continue
  const target=options[order.indexOf(old)]
  if(arm.name==='选项 '+options[old].value)arm.name='选项 '+target.value
  else if(arm.name===options[old].name&&target.name&&target.name.length<=100)arm.name=target.name
 }
}

export function splitVote(data,id,labels){
 const plan=votePlan(data,id)
 if(plan.reason)throw Error(plan.reason)
 if(labels.length!==plan.options.length||labels.length<2)throw Error('投票选项已变化，请重新核对。')
 const fork=branch()
 fork.mode='variable'
 fork.name='投票分支 · '+plan.key
 fork.arms=plan.options.map(({value},i)=>{
  const label=validName(labels[i])
  const expression=i===labels.length-1?'else':plan.key+' == '+value
  if(expression!=='else')condition(expression)
  return {...arm('选项 '+value),condition:expression,nodes:[scene(label)]}
 })
 const tree=index(data),siblings=tree.parent(plan.parent).nodes
 const after=siblings.findIndex(n=>n.id===plan.parent)+1
 if(plan.path.length>=31)throw Error('已达到分支嵌套上限，请先简化流程。')
 if(!after||tree.map.size+1+labels.length*2>5001)throw Error('总谱没有足够空间容纳这些分支。')
 siblings.splice(after,0,fork)
 return fork
}
