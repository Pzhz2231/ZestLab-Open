import assert from 'node:assert/strict'
import {scene,index} from '../web/score.js'
import {uuid} from '../web/api.js'
import {prepare} from '../web/run/graph.js'
import {Conductor} from '../web/run/conductor.js'
const {votePlan,splitVote,mapVote}=await import('../web/studio-focus/arrange.js')
const ballot=(key,options,multi=false)=>({id:uuid(),type:'control',action:'director',name:key,note:'',
 interaction:{kind:'vote',title:key,output:key,options,multi}})
const open=scene('入场'),end=scene('谢幕'),data={name:'旅途',nodes:[open,end]}
const first=ballot('方向',['山','海','湖'],true)
open.nodes.push(first)
const outer=splitVote(data,first.id,['上山','出海','环湖'])
const [hill,sea,lake]=outer.arms.map(a=>a.nodes[0])
const second=ballot('颜色',['红','蓝'])
sea.nodes.push(second)
const inner=splitVote(data,second.id,['霞光','夜航'])
const [red,blue]=inner.arms.map(a=>a.nodes[0])
assert.equal(index(data).parent(inner.id).id,outer.arms[1].id)
assert.equal(votePlan(data,second.id).next,inner.name)
const graph=score=>prepare({content:{score}})
assert.equal(graph(data).next.get(red.id).id,end.id)
const named=structuredClone(data)
const arms=index(named).get(outer.id).arms
arms[0].name='山'
arms[1].name='海'
arms[2].name='自定义路线'
mapVote(named,first.id,[1,0,2])
assert.deepEqual(arms.map(a=>a.name),['海','山','自定义路线'])
const initial=structuredClone(data)
mapVote(data,first.id,[1,2,0])
mapVote(data,second.id,[1,0])
assert.equal(outer.arms.at(-1).condition,'else')
assert.deepEqual(votePlan(data,first.id).options.map(r=>r.target.id),[sea,lake,hill].map(n=>n.id))
assert.deepEqual(votePlan(data,second.id).path,['选项 A'])
assert.deepEqual(votePlan(data,second.id).options.map(r=>r.target.id),[blue.id,red.id])
assert.deepEqual(index(data).scenes.map(n=>n.id),index(initial).scenes.map(n=>n.id))
for(const order of [[],[1,0],[0,0,1],[1,2,3],[,2,0],[1,'0',2],null]){
 const before=structuredClone(data)
 assert.throws(()=>mapVote(data,first.id,order))
 assert.deepEqual(data,before)
}

// Check the real routing engine independently from the dry-run labels.
async function play(score,picks){
 const run=new Conductor(graph(score),{enter:()=>true,stop:()=>{}},async()=>({simulation:true}),()=>{})
 run.start(null,new Map(picks))
 for(const [key] of picks){
  run.frame({...run.last,index:run.index,state:'playing'})
  const vote=run.scene.nodes.find(n=>n.interaction?.output===key)
  assert.ok(vote)
  assert.equal(await run.approve(vote.id),true)
 }
 return run.scene.id
}
assert.equal(await play(data,[['方向','A'],['颜色','A']]),blue.id)
assert.equal(await play(data,[['方向','A'],['颜色','B']]),red.id)
assert.equal(await play(data,[['方向','B']]),lake.id)
assert.equal(await play(data,[['方向','C']]),hill.id)
mapVote(data,second.id,[1,0])
mapVote(data,first.id,[2,0,1])
assert.deepEqual(data,initial)

const port=scene('码头'),east=scene('同名'),west=scene('同名'),other=scene('默认')
const local={name:'跳转',nodes:[port,other,east,west]}
const vote=ballot('路径',['东','西','北'])
const jump=(test,target)=>({id:uuid(),name:'跳转',type:'control',action:'jump',note:'',
 relation:{trigger:'condition',test,source:null,condition:'',seconds:0,effect:'enter',target:target.id}})
port.nodes.push(vote,jump('路径 == A',east),jump('路径==B',west))
mapVote(local,vote.id,[2,0,1])
assert.deepEqual(votePlan(local,vote.id).options.map(r=>r.target.id),[other.id,east.id,west.id])
for(const [i,target] of [other,east,west].entries()){
 assert.equal(await play(local,[['路径','ABC'[i]]]),target.id)
}
port.nodes.splice(1,2,jump('路径 != A',east))
mapVote(local,vote.id,[2,0,1])
assert.equal(port.nodes[1].relation.test,'路径 != B')
assert.deepEqual(votePlan(local,vote.id).options.map(r=>r.target.id),[east.id,other.id,east.id])
for(const update of [
 s=>s.nodes[1].nodes.push(jump('路径 == B',west)),
 s=>s.nodes[0].nodes.push(jump('路径 == A',west)),
 s=>s.nodes[2].nodes.push(ballot('路径',['甲','乙'])),
 s=>s.nodes[0].nodes.push({id:uuid(),type:'control',name:'确认',action:'director'}),
]){
 const draft=structuredClone(local)
 update(draft)
 const original=structuredClone(draft)
 assert.ok(!votePlan(draft,vote.id).mapping)
 assert.throws(()=>mapVote(draft,vote.id,[2,1,0]))
 assert.deepEqual(draft,original)
}
console.log('PASS • isolated multi-vote, nested fork, merge, inverse exchange, local jumps, grouped fallback, blocked mutations and rehearsal outcomes')
