import {test} from 'node:test'
import assert from 'node:assert/strict'
import {canAttach,clipPlan,cueTimes,markers,spans,voteChoices,actionName,conditionLabel} from '../web/scene/cue-plan.js'

const bed={id:'bed',name:'Sea',kind:'audio',start:0,length:7000}
const mark=(seconds,op,extra={},test='')=>({
 name:op,id:op+seconds,relation:{seconds},action:'event',
 cue:{test,actions:op?[{op,clipId:bed.id,...extra}]:[]}
})
const scene=(nodes,clips=[bed])=>({nodes,tracks:[{clips}]})
const plan=(nodes,clip=bed)=>clipPlan(scene(nodes,[clip])).get('bed')

test('score time follows the actual play point, exits on the first fade and preserves source data',()=>{
 const nodes=[mark(7,'level',{level:.25625}),mark(3.001,'play'),mark(8,'fade',{ms:2000}),mark(6,'fade',{ms:1500})]
 const s=scene(nodes),before=structuredClone(s),p=clipPlan(s).get('bed')
 assert.deepEqual(cueTimes(s),[3001,6000,7000,8000])
 assert.equal(p.start,3001)
 assert.equal(p.until,7500)
 assert.equal(p.opener,nodes[1])
 assert.equal(p.closer,nodes[3])
 assert.deepEqual([100,3001,6000,7499,7500].map(ms=>spans(p,ms)),[false,false,true,true,false])
 assert.equal(actionName(nodes[0].cue.actions[0]),'音量 25.625%')
 assert.deepEqual(s,before)
})
test('actions cannot be attached twice and a full Cue stays full',()=>{
 const one=mark(2,'stop'),full=mark(12)
 full.cue.actions=Array.from({length:64},(_,i)=>({clipId:String(i),op:'stop'}))
 assert.equal(canAttach(one,bed.id),false)
 assert.equal(canAttach(one,'projection'),true)
 assert.equal(canAttach(full,'projection'),false)
})
test('tie order, deferred starts and conditions remain distinguishable',()=>{
 const start=mark(3,'play'),stop=mark(3,'stop')
 assert.equal(plan([stop,start]).until,10000)
 assert.equal(plan([start,stop]).until,3000)
 const go={...mark(1),action:'director'}
 assert.equal(plan([go,stop],{...bed,start:3000}).until,10000)
 assert.equal(plan([stop],{...bed,start:4000}).until,4000)
 const optional=plan([mark(3,'stop',{},'route == A')])
 assert.equal(optional.until,7000)
 assert.equal(optional.conditional,true)
 const manual=plan([{relation:{target:'bed',effect:'play'}}])
 assert.equal(spans(manual,1500),false)
 assert.deepEqual(markers(scene([start,stop])),[start,stop])
})
test('held visuals, indefinite loops, and explicit cuts retain separate ends',()=>{
 const image={...bed,kind:'image',hold:true}
 const p=clipPlan(scene([], [image,{...image,id:'second',start:9000}]))
 assert.equal(p.get('bed').until,9000)
 assert.equal(p.get('second').until,Infinity)
 assert.equal(plan([mark(21,'stop')],{...bed,loop:'scene'}).until,21000)
 assert.equal(plan([mark(6,'fade',{ms:5500})]).until,7000)
})
test('expression shortcuts map visible choices to one unambiguous output',()=>{
 const vote={name:'航向',interaction:{kind:'vote',output:'方向',options:['西岸','东岸']}}
 assert.deepEqual(voteChoices(scene([vote]))[1],{label:'东岸',source:'航向',key:'方向',value:'B',test:'方向 == B'})
 const presets=voteChoices(scene([vote]))
 assert.equal(conditionLabel('方向==B',presets),'方向 选中 B「东岸」')
 assert.equal(conditionLabel('方向 != A',presets),'方向 不等于 A「西岸」')
 assert.equal(conditionLabel('方向 != C',presets),'方向 != C')
 assert.deepEqual(voteChoices(scene([vote,vote])),[])
 assert.deepEqual(voteChoices(scene([{interaction:{kind:'word'}}])),[])
})
