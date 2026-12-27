import assert from 'node:assert/strict'
import {prepare} from '../web/run/graph.js'
import {findRoute,traceRoute,routeBrief} from '../web/run/draft-route.js'

const scene=(id,nodes=[])=>({type:'scene',name:'同名',id,nodes})
const vote=id=>({type:'control',name:'投票',id,action:'director',
 interaction:{kind:'vote',output:'航线',options:['甲','乙']}})
const gate=(id,value,target)=>({type:'control',id,action:'jump',name:'转场',
 relation:{trigger:'condition',test:'航线 == '+value,target:target||'next',effect:target?'enter':'end'}})
const nodes=[scene('start',[vote('v1'),gate('sA','A','port'),gate('sB','B')]),
 scene('port',[vote('v2'),gate('pA','A'),gate('pB','B','final')]),scene('final')]
const doc={revision:3,content:{score:{nodes}}}
const before=structuredClone(doc)
const graph=prepare(doc)
const first=await traceRoute(graph)
assert.equal(first.pending.id,'v1')
assert.equal(first.steps.length,1)
const answer=await findRoute(graph,'final')
assert.deepEqual(answer.route.steps.map(x=>x.id),['start','port','final'])
assert.deepEqual(answer.route.taken.map(x=>x.value),['A','B'])
assert.equal(answer.route.phase,'finished')
assert.match(routeBrief(answer.route),/投票「投票」选 B/)
assert.equal((await traceRoute(graph,[answer.route.taken[1]])).pending.id,'v1')
assert.equal((await findRoute(graph,'absent')).route,undefined)
assert.deepEqual(doc,before)
nodes[1].nodes[1].relation.test='航线 != C'
assert.equal((await findRoute(prepare(doc),'final')).route,undefined)
console.log('Repeated vote variable · nested route · conflict · no document edits')
