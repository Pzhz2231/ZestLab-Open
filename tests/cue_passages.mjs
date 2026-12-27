import {test} from 'node:test'
import assert from 'node:assert/strict'
import {prepare} from '../web/run/graph.js'
import {Conductor} from '../web/run/conductor.js'
import {silentPlayer} from '../web/run/virtual.js'
import {cuePassages,passageSummary} from '../web/scene/cue-passages.js'

const bed={id:'bed',name:'潮声',kind:'audio',start:0,length:1000,loop:'scene'}
const marker=(id,seconds,actions=[],test='',action='director')=>({
 id,name:id,type:'control',action,cue:{test,actions},
 relation:{source:null,trigger:'elapsed',seconds,target:'next',effect:'cue',condition:''}
})
function rehearse(nodes,clips=[bed],permit=async()=>true){
 const scene={id:'stage',type:'scene',name:'海岸',tracks:[{id:'track',clips}],nodes}
 const graph=prepare({content:{score:{nodes:[scene]}}})
 const player=silentPlayer(graph)
 let review
 const run=new Conductor(graph,player,permit,()=>review?.sample())
 review=cuePassages(run)
 const step=(t,override)=>run.frame({...player.sample(run.index,t,t).frame,...override})
 run.start(null,new Map([['航线','A']]))
 step(0)
 return {run,step,review,go:id=>run.approve(id)}
}

test('only a later playback frame confirms continuation, excluding pauses and denied GO',async()=>{
 let permit=false
 const {run,step,review,go}=rehearse([marker('spot',.3)],[bed],async()=>permit)
 step(300)
 step(1000)
 await run.pause()
 step(9100)
 assert.equal(await go('spot'),false)
 await run.pause()
 assert.equal(await go('spot'),false)
 assert.equal(review.version,0)
 permit=true
 step(1580)
 assert.equal(await go('spot'),true)
 assert.equal(await go('spot'),false)
 step(1580)
 assert.equal(review.get('spot'),undefined)
 step(1590)
 const result=review.get('spot')
 assert.equal(result.waitMs,1280)
 assert.equal(result.tracks[0].outcome,'continued')
 assert.equal(passageSummary(result),'等候 1.28 秒 · 1 段续播')
 step(1800)
 run.halt()
 assert.equal(review.version,1)
})
test('waiting clip finishes, held frame stays visible, start and stop remain distinct',async()=>{
 const cue=marker('spot',.2,[
  {clipId:'sound',op:'level',level:.5},{clipId:'bed',op:'stop'},{clipId:'hit',op:'play'}
 ])
 const sound={...bed,id:'sound',loop:'none'}
 const still={...sound,id:'screen',kind:'video',hold:true}
 const hit={...sound,id:'hit'}
 const {step,review,go}=rehearse([cue],[bed,sound,still,hit])
 step(200)
 step(1600)
 await go('spot')
 step(1610)
 const result=review.get('spot')
 assert.deepEqual(Object.fromEntries(result.tracks.map(t=>[t.id,t.outcome])),{
  bed:'stopped',sound:'expired',screen:'held',hit:'started'
 })
 assert.equal(result.tracks.find(t=>t.id==='sound').skip,'片段已结束')
 assert.match(passageSummary(result),/等待中结束/)
})
test('a non-matching branch is not GO, two identical timestamps each need their own approval',async()=>{
 const {step,review,go}=rehearse([marker('off',.1,[],'航线 == B','event'),marker('one',.2),marker('two',.2)])
 step(100)
 step(200)
 step(700)
 assert.equal(await go('two'),false)
 assert.equal(await go('one'),true)
 step(700)
 assert.equal(await go('two'),true)
 step(730)
 assert.deepEqual(review.values().map(r=>[r.id,r.waitMs,r.tracks[0].outcome]),[
  ['one',500,'continued'],['two',0,'continued']
 ])
})
test('interrupted playback cannot claim a successful crossing',async()=>{
 for(const phase of ['stopped','error']){
  const {step,run,review,go}=rehearse([marker('spot',.25)])
  step(250)
  await go('spot')
  run.halt(phase)
  step(300)
  review.close()
  assert.equal(review.version,1)
  assert.equal(review.get('spot').tracks[0].outcome,'unconfirmed')
 }
})
test('last advancing frame can report a natural end instead of a false continuation',async()=>{
 const {step,run,review,go}=rehearse([marker('spot',.25)],[{...bed,loop:'none'}])
 step(250)
 step(999)
 await go('spot')
 step(1000)
 assert.equal(run.phase,'finished')
 assert.equal(review.get('spot').tracks[0].outcome,'ended')
})
test('an action targeting a previously finished clip stays visible as skipped',async()=>{
 const {step,review,go}=rehearse([marker('spot',2,[{clipId:'bed',op:'stop'}])],[{...bed,loop:'none'}])
 step(1000)
 step(2000)
 await go('spot')
 step(2010)
 const result=review.get('spot')
 assert.equal(result.tracks[0].outcome,'skipped')
 assert.match(passageSummary(result),/动作跳过/)
})
test('paused media is not playing, outputs only carry names and position inside the track',async()=>{
 const {step,review,go}=rehearse([marker('spot',.1)],[{...bed,source:'private'}])
 step(100)
 await go('spot')
 step(110,{active:[],pausedClips:['bed']})
 const result=review.get('spot')
 assert.equal(result.tracks[0].outcome,'paused')
 assert.doesNotMatch(JSON.stringify(result),/private/)
})
