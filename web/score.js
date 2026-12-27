import {uuid} from './api.js'
export const arm=name=>({id:uuid(),type:'arm',name,condition:'',nodes:[]})
export const branch=()=>({id:uuid(),type:'branch',name:'条件分支',arms:[arm('路径 1'),arm('路径 2')]})
export const scene=(name)=>({id:uuid(),type:'scene',name,note:'',nodes:[]})
export const children=n=>n.nodes||n.arms||[]
export function index(data){
 const map=new Map(),scenes=[]
 function walk(n,parent){
  const id=n.id||'root'
  if(map.has(id))throw Error('重复的对象标识')
  const entry={n,parent,order:0}
  map.set(id,entry)
  if(n.type==='scene'){scenes.push(n);entry.order=scenes.length}
  for(const c of children(n))walk(c,n)
 }
 walk(data,null)
 return {map,scenes,get:id=>map.get(id)?.n,parent:id=>map.get(id)?.parent,
  num:id=>String(map.get(id)?.order||0).padStart(2,'0')}
}
export function subtree(n){
 return [n,...children(n).flatMap(subtree)]
}
export function cloneNode(n){
 const fresh=structuredClone(n),ids=new Map()
 for(const el of subtree(fresh)){ids.set(el.id,uuid());el.id=ids.get(el.id)}
 for(const n of subtree(fresh))for(const t of n.tracks||[]){
  t.id=uuid()
  for(const clip of t.clips){ids.set(clip.id,uuid());clip.id=ids.get(clip.id)}
 }
 for(const scene of subtree(fresh))if(scene.leave)scene.leave=Object.fromEntries(Object.entries(scene.leave).map(([k,v])=>[ids.get(k),v]))
 for(const el of subtree(fresh)){
  for(const key of ['source','target'])if(ids.has(el.relation?.[key]))el.relation[key]=ids.get(el.relation[key])
  for(const action of el.cue?.actions||[])if(ids.has(action.clipId))action.clipId=ids.get(action.clipId)
 }
 fresh.name=[...fresh.name].slice(0,90).join('')+' · 副本'
 return fresh
}
export function relocate(tree,id,parent,at){
 const obj=tree.get(id),dest=tree.get(parent),old=tree.parent(id)
 if(!obj||!dest?.nodes||!old||subtree(obj).includes(dest))throw Error('不能移入自身层级')
 if(obj.cue&&old!==dest)throw Error('Cue 绑定了本场时间轴，请在本场内移动。')
 const list=children(old),i=list.indexOf(obj)
 if(old===dest&&i<at)at--
 list.splice(i,1);dest.nodes.splice(at,0,obj)
}
