import assert from 'node:assert/strict'
import {prepare} from '../web/run/graph.js'
import {ballotPaths} from '../web/run/ballot-paths.js'
const scene=(id,nodes=[])=>({type:'scene',name:'同名',id,nodes})
const exit=(value,target)=>({id:'exit'+value,type:'control',action:'jump',name:value,
 relation:{trigger:'condition',test:'path == '+value,target,effect:'enter'}})
const vote={id:'vote',type:'control',action:'director',name:'航线',
 interaction:{kind:'vote',output:'path',options:['甲','乙','丙']}}
const s=scene('port',[vote,exit('A','east'),exit('B','west')])
const nodes=[s,scene('east'),scene('west')]
const doc={content:{score:{nodes}}}
function paths(){
 const original=structuredClone(doc)
 const [group]=ballotPaths(prepare(doc))
 assert.deepEqual(doc,original)
 return group.options
}
const [a,b,c]=paths()
assert.equal(a.target.id,'east')
assert.equal(b.target.id,'west')
assert.notEqual(a.target.label,b.target.label)
assert.match(c.note,/未命中/)
s.nodes[2].relation.test='path != C'
assert.match(paths()[0].issue,/多个出口/)
s.nodes=[vote]
nodes.splice(1,0,{type:'branch',name:'岔路',mode:'variable',id:'fork',
 arms:['A','B'].map(id=>({type:'arm',id,name:id,condition:'path == '+id,nodes:[scene('to'+id)]}))})
assert.equal(paths()[1].target.id,'toB')
assert.match(paths()[2].issue,/没有匹配/)
nodes[1].arms[1].condition='other == X'
assert.match(paths()[0].issue,/其他变量/)
console.log('投票直接出口、默认动作、多命中、按变量选路、缺路与未知变量检查通过')
