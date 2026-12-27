import {test} from 'node:test'
import assert from 'node:assert/strict'
import {prepare} from '../web/run/graph.js'
import {walk} from '../web/run/virtual.js'
import {Conductor} from '../web/run/conductor.js'

const marker=(id,seconds,actions=[],test='',action='event')=>({
 id,name:id,type:'control',action,cue:{test,actions},
 relation:{source:null,trigger:'elapsed',seconds,target:'next',effect:'cue',condition:''}
})
const audio={id:'bed',kind:'audio',name:'bed',start:0,length:8000,loop:'scene'}
const sting={...audio,id:'sting',name:'sting',start:2500,length:500,loop:'none'}
const play=marker('start',0,[{op:'play',clipId:'bed'}])
const level=marker('standby',2,[{op:'level',clipId:'bed',level:.3}],'','director')
const fade=marker('out',4,[{op:'fade',clipId:'bed',ms:1000}],'route == A')
const build=(nodes,clips=[])=>prepare({content:{score:{nodes:[{type:'scene',name:'s',id:'s',nodes,tracks:[{id:'t',clips}]}]}}})
const run=(graph,value='A')=>walk(graph,new Map([['route',value]]),{}, {},()=>{})
const vote={id:'ballot',name:'ballot',type:'control',action:'director',interaction:{kind:'vote',output:'route',options:['East','West']}}
const times=(result,kind,id)=>result.trace.filter(e=>e.kind===kind&&e.id===id).map(e=>e.show)

test('a manual hold moves only future starts, a single bed continues across three Cues',async()=>{
 const g=build([fade,level,play],[audio,sting])
 const r=await run(g)
 assert.equal(r.phase,'finished',r.reason)
 assert.deepEqual(times(r,'playing','bed'),[0])
 assert.deepEqual(times(r,'director','standby'),[3370])
 assert.deepEqual(times(r,'action','bed'),[3370,5370])
 assert.deepEqual(times(r,'playing','sting'),[3870])
 assert.deepEqual(times(r,'cut','bed'),[6370])
 assert.deepEqual(times(r,'mediaEnd','bed'),[])
 assert.equal(r.show,6370)
})
test('a false condition skips this start only, preserving later markers',async()=>{
 const r=await run(build([marker('first',0,play.cue.actions,'route == A'),marker('next',2)],[audio]),'B')
 assert.equal(r.phase,'finished',r.reason)
 assert.deepEqual(times(r,'skip','first'),[0])
 assert.deepEqual(times(r,'playing','bed'),[])
 assert.deepEqual(times(r,'moduleEnd','next'),[2000])
})
test('an interaction can supply a Cue either earlier or on the same tick',async()=>{
 for(const seconds of [0,2]){
  const producer={...vote,relation:{trigger:'elapsed',seconds,target:'next'}}
  const r=await run(build([marker('check',2,[],'route == A'),producer,marker('later',3)]))
  assert.equal(r.phase,'finished',r.reason)
  assert.deepEqual(times(r,'condition','check'),[seconds===2?3370:2000])
  assert.deepEqual(times(r,'moduleEnd','later'),[seconds===2?4370:3000])
 }
 assert.throws(()=>build([fade,{...vote,relation:{trigger:'elapsed',seconds:5,target:'next'}}],[audio]),/条件 Cue/)
})
test('GO approval cannot bypass the permit or be consumed twice',async()=>{
 const calls=[]
 const player={enter:()=>true,stop(){},cueLevel:(...args)=>calls.push(args)}
 let allow=false
 const c=new Conductor(build([level],[audio]),player,async()=>allow,()=>{})
 c.start(null,new Map())
 const frame=position=>c.frame({state:'playing',index:0,position,showPosition:position,active:['bed'],held:[],completed:[],pausedClips:[]})
 frame(0)
 assert.equal(await c.approve('standby'),false)
 frame(2000)
 assert.equal(await c.approve('standby'),false)
 frame(4900)
 assert.equal(c.scoreTime(),2000)
 allow=true
 assert.equal(await c.approve('standby'),true)
 assert.equal(await c.approve('standby'),false)
 frame(5100)
 assert.equal(c.scoreTime(),2200)
 assert.deepEqual(calls,[['bed',.3]])
})
test('a Cue can be authored without media, and cannot claim a second start',async()=>{
 const r=await run(build([marker('GO',.237,[],'','director')]))
 assert.deepEqual(times(r,'director','GO'),[1607])
 assert.throws(()=>build([play,marker('again',1,play.cue.actions)],[audio]),/起播点/)
})

test('same-time starts and later markers wait for every GO, including intervening frames',async()=>{
 const cue=id=>marker(id,.5,[],'','director')
 const g=build([cue('one'),cue('two'),marker('then',.5)],[{...sting,start:500}])
 const calls=[]
 const c=new Conductor(g,{enter:()=>true,stop(){},fire:id=>{calls.push(id);return true}},async()=>true,()=>{})
 const frame=position=>c.frame({state:'playing',index:0,position,showPosition:position,active:[],held:[],completed:[],pausedClips:[]})
 c.start(null,new Map())
 frame(0);frame(500);frame(650);frame(900)
 assert.equal(c.markerWait.g.n.id,'one')
 assert.deepEqual(calls,[])
 assert.equal(await c.approve('two'),false)
 assert.equal(await c.approve('one'),true)
 frame(920);frame(1210)
 assert.equal(c.markerWait.g.n.id,'two')
 assert.deepEqual(calls,[])
 assert.equal(await c.approve('two'),true)
 frame(1220);frame(1230)
 assert.deepEqual(calls,['sting'])
 assert.deepEqual(times({trace:c.log},'moduleEnd','then'),[1220])
})

test('an interaction cannot wait for the completion of its own conditional Cue, even indirectly',async()=>{
 const hold=marker('wait-for-vote',1,[],'route == A')
 const follow=(n,source)=>({...n,relation:{trigger:'moduleEnd',source,target:'next'}})
 const after=marker('after',1)
 const proxy=follow({id:'proxy',name:'relay',type:'control',action:'event'},after.id)
 assert.throws(()=>build([hold,follow(vote,hold.id)]),/ballot.*wait-for-vote/)
 assert.throws(()=>build([hold,after,proxy,follow(vote,proxy.id)]),/ballot.*wait-for-vote/)
 const good=await run(build([after,hold,follow(vote,after.id)]))
 assert.equal(good.phase,'finished',good.reason)
 assert.equal(times(good,'condition',hold.id).length,1)
})
test('a ballot cannot depend on media scheduled beyond the held score clock',async()=>{
 const hold=marker('wait-for-vote',1,[],'route == A')
 const ballot={...vote,relation:{trigger:'mediaEnd',source:sting.id,target:'next'}}
 const start=marker('launch',1,[{op:'play',clipId:sting.id}])
 assert.throws(()=>build([hold,ballot],[sting]),/ballot.*wait-for-vote/)
 assert.throws(()=>build([hold,start,ballot],[{...sting,start:0}]),/ballot.*wait-for-vote/)
 const good=await run(build([start,hold,ballot],[sting]))
 assert.equal(good.phase,'finished',good.reason)
 assert.deepEqual(times(good,'mediaEnd',sting.id),[1500])
})
test('a same-tick play, gain and fade keep one source and execute in authored order',async()=>{
 const gain=marker('adjust',0,level.cue.actions)
 const quiet=marker('quiet',0,fade.cue.actions)
 const r=await run(build([play,gain,quiet],[audio]))
 assert.deepEqual(times(r,'skip','bed'),[])
 assert.deepEqual(times(r,'action','bed'),[0,0])
 assert.deepEqual(times(r,'cut','bed'),[1000])
 assert.equal(r.phase,'finished',r.reason)
})
test('a fade ending at the natural media boundary is still a fade, never a natural end',async()=>{
 const signal=marker('fade',.1,[{op:'fade',clipId:sting.id,ms:1000}])
 const r=await run(build([signal],[{...sting,start:0}]))
 assert.deepEqual(times(r,'cut',sting.id),[500])
 assert.deepEqual(times(r,'mediaEnd',sting.id),[])
 assert.equal(r.phase,'finished',r.reason)
})
test('refuse Cue timings that would be rejected when saving a score',()=>{
 for(const seconds of [.0001,1.0001,86399.99999])assert.throws(()=>build([marker('fraction',seconds)]),/Cue/)
 for(const seconds of [.001,1.001,12345.678,86399.999])assert.doesNotThrow(()=>build([marker('whole',seconds)]))
})
