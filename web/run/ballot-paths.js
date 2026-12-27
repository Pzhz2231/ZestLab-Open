// Local draft inspection only. Never initialize a player, a room or an operator grant.
import {rel,effect} from './graph.js'
import {Conductor} from './conductor.js'
const exitOps=new Set(['enter','end','next','stopScene'])
export function ballotPaths(graph){
 const result=[]
 const inspect=new Conductor(graph,null,null,null)
 const target=n=>n?{label:n.type==='scene'?graph.tree.num(n.id)+' · '+n.name:n.name,id:n.id}:{label:'流程结束'}
 for(const scene of graph.tree.scenes){
  for(const vote of scene.nodes.filter(n=>n.interaction?.kind==='vote')){
   const key=vote.interaction.output||'互动结果'
   const related=n=>graph.tests.get(n.id)?.key===key
   const group={scene:target(scene),node:vote.id,name:vote.name,options:[]}
   result.push(group)
   inspect.gates=scene.nodes.map(n=>({n,state:n===vote?'waiting':'future'}))
   const independent=scene.nodes.some(n=>n!==vote&&!related(n)&&rel(n).trigger!=='failure'&&
    (n.action==='director'||n.action==='wait'||exitOps.has(effect(rel(n)))))
   for(const [i,name] of vote.interaction.options.entries()){
    const value=String.fromCharCode(65+i)
    const row={value,name}
    group.options.push(row)
    const {exits,matches}=inspect.interactionRoute(vote,value)
    if(exits.length>1||exits.length&&['end','enter','stopScene'].includes(effect(rel(vote)))){row.issue='命中多个出口';continue}
    if(independent||matches.some(g=>g.n.action==='director'||g.n.action==='wait')){
     row.issue='还有其他门控，需排练核对';continue
    }
    const route=exits[0]?.n||vote,r=rel(route),op=effect(r)
    row.origin=route.id
    if(!exits.length&&scene.nodes.some(n=>related(n)&&exitOps.has(effect(rel(n))))){
     row.note='未命中条件，沿用默认动作'
    }
    if(op==='end'){row.target={label:'结束演出'};continue}
    if(!exitOps.has(op)){row.issue='未指定直接出口，需核对后续动作';continue}
    let next=op==='enter'?graph.find(r.target):graph.next.get(scene.id)
    if(op==='enter'&&!next){row.issue='目标不存在';continue}
    if(next?.type==='branch'){
     if(next.mode!=='variable'){row.note=row.note?'未命中条件，等待人工选择':'等待人工选择'}
     else if(next.arms.some(a=>a.condition.trim()!=='else'&&!related(a))){
      row.issue='还需要其他变量';continue
     }else{
      const branch=next
      const selected=branch.arms.filter(a=>graph.tests.get(a.id)?.test(new Map([[key,value]])))
      if(selected.length>1){row.issue='命中多个分支';continue}
      const arm=selected[0]||branch.arms.find(a=>a.condition.trim()==='else')
      if(!arm){row.issue='没有匹配分支';continue}
      row.via=arm.name
      next=arm.nodes[0]||graph.next.get(branch.id)
     }
    }
    row.target=target(next)
   }
  }
 }
 return result
}
