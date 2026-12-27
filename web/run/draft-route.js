// Test one authored decision path. Each occurrence owns its input even if two
// ballots publish the same variable. Stop at the first unchosen decision.
import {walk} from './virtual.js'

export async function traceRoute(graph,picks=[],options={}){
 const steps=[],taken=[],vars=new Map()
 let pending
 for(const k of graph.keys)if(!graph.outputs.has(k)){
  const value=options.variables?.get(k)
  if(typeof value==='string'&&value.trim()){vars.set(k,value.trim());continue}
  return {steps,taken,phase:'blocked',missingVariable:k,reason:'请填写开场变量「'+k+'」'}
 }
 const planner={
  observe(c){
   if(options.record)for(const k of ['sceneStart','director','manual','arm','sceneEnd','done']){
    c.bus.on(k,options.record)
   }
   c.bus.on('sceneStart',e=>{
    steps.push({id:e.id,label:graph.tree.num(e.id)+' · '+e.name,visit:e.visit,show:e.show})
   })
  },
  sample:options.promptOutputs?(n,c)=>{
   const row={id:n.id,name:n.name,visit:c.visit,options:[],kind:'结果变量',key:n.interaction.output||'互动结果'}
   const pick=picks[taken.length]
   const value=typeof pick?.value==='string'?pick.value.trim():''
   if(pick?.id!==row.id||pick.visit!==row.visit||!value||value.length>64){pending=row;return null}
   taken.push({...row,value,label:value,after:steps.length})
   return value
  }:null,
  choose(n,options,c){
   const row={id:n.id,name:n.name,visit:c.visit,options,kind:n.interaction?'投票':'选路'}
   const pick=picks[taken.length]
   const chosen=pick&&pick.id===row.id&&pick.visit===row.visit&&options.find(o=>o.value===pick.value)
   if(!chosen){pending=row;return null}
   taken.push({...row,value:chosen.value,label:chosen.label,after:steps.length})
   return chosen.value
  }
 }
 const outcome=await walk(graph,vars,{}, {},()=>{},planner)
 return {...outcome,steps,taken,pending}
}

// Breadth first, bounded by number of decisions and simulated paths. Never
// equate a search budget or a question with an unreachable scene.
export async function findRoute(graph,target,current=()=>true,{variables,promptOutputs=false,samples=[]}={}){
 const queue=[[]]
 // Never infer a non-vote result from a variable name, another visit or an
 // unrelated vote. A missing sample blocks only the path that requested it.
 const supplied=new Map()
 for(const {id,visit,value,kind} of samples){
  if(kind&&kind!=='结果变量'||typeof value!=='string'||!value.trim()||value.trim().length>64)continue
  if(!supplied.has(id))supplied.set(id,new Map())
  supplied.get(id).set(visit,value.trim())
 }
 let error='',count=0,limited=false,needsSample,example
 while(queue.length&&count<48&&current()){
  if(count%4===0)await new Promise(resolve=>setTimeout(resolve,0))
  if(!current())break
  const route=await traceRoute(graph,queue.shift(),{variables,promptOutputs})
  count++
  if(!current())break
  if(route.missingVariable)return {count,error:route.reason,missingVariable:route.missingVariable,limited:false}
  const index=route.steps.findIndex(s=>s.id===target)
  if(index>=0)return {route,index,count}
  if(route.reason&&!error)error=route.reason
  if(promptOutputs&&route.taken.some(p=>p.key)&&(!example||example.taken.length<route.taken.length))example=route
  if(!route.pending)continue
  if(route.taken.length>=24){limited=true;continue}
  const {id,visit,key,options}=route.pending
  const sample=key&&supplied.get(id)?.get(visit)
  if(key&&!sample){needsSample??=route;continue}
  for(const {value} of key?[{value:sample}]:options){
   if(count+queue.length>=48){limited=true;break}
   queue.push([...route.taken.map(({id,visit,value})=>({id,visit,value})),{id,visit,value}])
  }
 }
 const result={count,error,limited:limited||!!queue.length}
 if(needsSample)result.needsSample=needsSample
 else if(example)result.example=example
 return result
}

export function routeBrief(route){
 const lines=['请核对这条模拟路线，保留人工放行和未选路径，修正不符的连接。']
 let choice=0
 for(let i=0;i<=route.steps.length;i++){
  if(i)lines.push(route.steps[i-1].label)
  while(route.taken[choice]?.after===i){
   const pick=route.taken[choice++]
   // A briefing is allowed to describe the path, not copy private test inputs.
   if(pick.key){
    lines.push('　「'+pick.name+'」采用本机模拟结果，具体值未写入。')
    continue
   }
   lines.push('　'+pick.kind+'「'+pick.name+'」选'+(pick.kind==='投票'?' '+pick.value:'')+'「'+pick.label+'」')
  }
 }
 if(route.reason)lines.push('需处理：'+route.reason)
 else if(route.pending)lines.push('后续在「'+route.pending.name+'」待选，暂不指定。')
 else if(route.phase==='finished')lines.push('演出结束。')
 return lines.join('\n')
}
