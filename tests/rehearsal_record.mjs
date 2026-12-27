// In-memory events and an inert download target. No player, browser or network.
import assert from 'node:assert/strict'
import {signals} from '../web/run/graph.js'
import {rehearsalRecord,downloadRehearsal,readVisits,compareVisits} from '../web/run/visit-timeline.js'
const uuid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0')
const project=uuid(1),scene=uuid(2),other=uuid(3),branch=uuid(4),gate=uuid(5)
const hidden='NEVER-SERIALIZE'
const doc={projectId:project,revision:12,name:hidden,content:{description:hidden},assetRefs:[{path:'/tmp/'+hidden}]}
const graph={doc,tree:{scenes:[{id:scene,name:hidden},{id:other}]}}
const context={project,revision:12,scenes:new Set([scene,other]),arms:new Set([branch]),signals}
const log=[]
function add(kind,visit=1,id=gate){
 log.push(Object.freeze({kind,seq:log.length+1,show:200*log.length,visit,scene:visit?(visit===1?scene:other):'',id,
  name:hidden,detail:hidden,grant:hidden,password:hidden,authorization:hidden,file:'/tmp/'+hidden,interaction:{choice:hidden},
  at:909090,wall:919191,toJSON:()=>{throw Error('raw event serialized')}}))
}
add('showStart',0)
add('sceneStart',1,scene)
add('waiting')
add('interaction')
add('director')
add('released')
add('arm',1,branch)
add('sceneLeave',1,scene)
add('sceneStart',2,other)
add('sceneEnd',2,other)
add('sceneLeave',2,other)
add('done',2)
const run={terminal:true,phase:'finished',graph,log,visit:2,variables:{private:hidden},reason:hidden}
const {record,incomplete}=rehearsalRecord(run,signals)
assert.equal(incomplete,false)
assert.deepEqual(Object.keys(record).sort(),['entries','format','phase','project','revision'])
for(const e of record.entries){
 assert.deepEqual(Object.keys(e).sort(),['id','kind','scene','seq','show','visit'])
 assert.equal(e.id,['sceneStart','sceneLeave','sceneEnd'].includes(e.kind)?e.scene:'')
}
const json=JSON.stringify(record)
for(const forbidden of [hidden,branch,gate,'909090','919191','/tmp/'])assert.ok(!json.includes(forbidden))
const report=readVisits(JSON.parse(json),context)
assert.equal(report.rehearsal,true)
assert.deepEqual(report.rows[0].arms,[])
assert.equal(report.rows[0].results,1)
assert.equal(report.rows[0].releases,1)
assert.deepEqual(compareVisits(report,[scene,other]),{kind:'same',index:2})
assert.deepEqual(compareVisits(report,[scene,scene]),{kind:'different',index:1})
assert.throws(()=>readVisits(record,{...context,revision:13}))
assert.throws(()=>readVisits(record,{...context,project:other}))
const live=readVisits({project,revision:12,phase:'finished',entries:log},context)
assert.equal(live.rehearsal,false)
assert.deepEqual(live.rows[0].arms,[branch])
assert.throws(()=>readVisits({...record,format:undefined},context)) // Live requires a valid arm.
for(const [phase,last] of [['stopped','stop'],['error','failure']]){
 const short={...run,phase,visit:1,log:[...log.slice(0,4),{...log[4],kind:last}]}
 const checked=readVisits(rehearsalRecord(short,signals).record,context)
 assert.equal(checked.phase,phase)
 assert.equal(checked.rows[0].interrupted,true)
}
for(const remainder of [log.slice(3),log.filter(e=>e.seq!==4)]){
 const partial=rehearsalRecord({...run,log:remainder},signals)
 assert.ok(partial.incomplete)
 assert.equal(compareVisits(readVisits(partial.record,context),[scene,other]),null)
}
for(const patch of [{terminal:false},{phase:'running'},{visit:1},{log:[]},{log:Array(10001).fill(log[0])},
 {graph:{...graph,doc:{...doc,projectId:'/tmp/'+hidden}}},{graph:{...graph,doc:{...doc,revision:hidden}}}]){
 assert.throws(()=>rehearsalRecord({...run,...patch},signals))
}
for(const fields of [{kind:hidden},{scene:hidden},{show:hidden},{visit:hidden},{seq:hidden},{id:hidden},{id:other}]){
 const unsafe=log.map(e=>e.seq===2?{...e,...fields}:e)
 assert.throws(()=>rehearsalRecord({...run,log:unsafe},signals))
}
const status={},warnings=[]
let downloaded,blob,revoke
globalThis.document={createElement(tag){assert.equal(tag,'a');return {click(){downloaded=this.download}}}}
globalThis.setTimeout=fn=>fn()
URL.createObjectURL=value=>{blob=value;return 'blob:local-fixture'}
URL.revokeObjectURL=value=>{revoke=value}
downloadRehearsal(run,signals,status,msg=>warnings.push(msg))
assert.equal(warnings.length,0)
assert.equal(revoke,'blob:local-fixture')
assert.equal(downloaded,'ZestLab-排练记录-修订12.json')
assert.deepEqual(JSON.parse(await blob.text()),record)
assert.match(status.textContent,/已请求下载/)
downloaded=null
downloadRehearsal({...run,terminal:false},signals,status,msg=>warnings.push(msg))
assert.equal(downloaded,null)
assert.equal(warnings.length,1)
console.log('PASS · redacted rehearsal export, local readback, Live compatibility, gaps, malformed values and download')
