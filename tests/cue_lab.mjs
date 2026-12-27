import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {labScore,labRehearsal} from '../web/run/cue-lab.js'

const tide=JSON.parse(readFileSync(new URL('../examples/tide.cue.json',import.meta.url),'utf8'))
const make=(rows=tide.cues)=>labScore({...tide,cues:structuredClone(rows)})

test('the silent player executes both routes, including manual GO, pause, media time and the fade',async()=>{
 for(const path of ['A','B']){
  const sim=labRehearsal(make(),path),c=sim.run
  assert.equal(sim.level('sea'),1)
  sim.tick(15000)
  assert.equal(c.scoreTime(),2200)
  assert.equal(c.last.position,15000)
  await c.pause()
  sim.tick(1000)
  assert.equal(c.last.position,15000)
  assert.equal(await sim.go(),false)
  await c.pause()
  assert.equal(await sim.go(),true)
  assert.equal(await sim.go(),false)
  assert.equal(sim.level('sea'),.35)
  assert.equal(sim.review.version,0)
  sim.tick(2400)
  const crossing=sim.review.get('cue1')
  assert.equal(crossing.waitMs,12800)
  assert.deepEqual(crossing.tracks.map(t=>[t.id,t.outcome]),[['sea','continued']])
  assert.equal(c.last.active.includes('light'),path==='A')
  const gain=path==='A'?.35:.85
  assert.equal(sim.level('sea'),gain)
  sim.tick(2500)
  assert.equal(c.scoreTime(),7100)
  assert.equal(c.last.active.includes('light'),false)
  assert.equal(sim.level('sea'),gain/2)
  sim.tick(5000)
  assert.equal(c.phase,'finished')
  assert.equal(c.last.position,20800)
  assert.equal(c.scoreTime(),8000)
  assert.equal(sim.level('sea'),0)
  assert.equal(c.log.filter(e=>e.kind==='playing'&&e.id==='sea').length,1)
 }
})

test('a mark-only score waits for exit and does not arm a media track',async()=>{
 const score=make([{name:'Stand by',mode:'go',ms:0,actions:[]}])
 assert.equal(score.plan.size,0)
 const s=labRehearsal(score,'A')
 assert.equal(await s.go(),true)
 assert.equal(s.run.manualExit,true)
 assert.equal(await s.go(),true)
 assert.equal(s.run.phase,'finished')
})
test('ties preserve authored order and large frames do not skip actions',()=>{
 const rows=[
  {name:'Lights',mode:'auto',ms:700,actions:[{clipId:'light',op:'play'}]},
  {name:'Blackout',mode:'auto',ms:700,actions:[{clipId:'light',op:'stop'}]},
  {name:'Ready',mode:'auto',ms:5,actions:[]}
 ]
 const score=make(rows)
 assert.deepEqual(score.document.cues.map(n=>n.name),['Ready','Lights','Blackout'])
 const sim=labRehearsal(score,'B')
 sim.tick(10000)
 assert.equal(sim.run.phase,'finished')
 assert.equal(sim.run.last.position,700)
 assert.deepEqual(sim.run.log.filter(e=>e.kind==='moduleEnd').map(e=>e.name),['Ready','Lights','Blackout'])
})
test('edits round trip without touching the original and unsupported input cannot enter the player',()=>{
 const source=JSON.stringify(tide)
 const doc=make().document
 doc.cues[1].actions[0].value=41
 doc.cues[2].ms=2400
 doc.cues[4].actions[0].value=1200
 assert.deepEqual(labScore(JSON.parse(JSON.stringify(doc))).document,doc)
 assert.equal(JSON.stringify(tide),source)
 for(const edit of [
  d=>d.format='other',d=>d.title=' ',d=>d.cues=[],
  d=>d.cues[0].ms=.4,d=>d.cues[1].mode='unknown',
  d=>d.cues.push(d.cues[0]),d=>d.cues[1].actions[0].value=201,
  d=>d.cues[1].actions[0].clipId='light',d=>d.cues[4].actions[0].value=0,
  d=>d.cues[0].actions[0].source='unsupported',d=>d.cues[0].actions.push(d.cues[0].actions[0]),
  d=>d.cues=Array(65).fill(d.cues[3]),d=>d.cues[1].actions[0]=null
 ]){
  const input=structuredClone(tide);edit(input)
  assert.throws(()=>labScore(input))
 }
})

test('guide exercise: another GO lights the lighthouse while the sea keeps playing',async()=>{
 const next=structuredClone(tide.cues)
 next[2].mode='go'
 const sim=labRehearsal(make(next),'A')
 sim.tick(3200)
 await sim.go()
 sim.tick(1260)
 assert.equal(sim.run.scoreTime(),3100)
 await sim.go()
 sim.tick(20)
 const results=sim.review.values()
 assert.deepEqual(results.map(r=>r.waitMs),[1000,360])
 assert.deepEqual(results[1].tracks.map(t=>[t.id,t.outcome]),[['sea','continued'],['light','started']])
 sim.run.halt()
})
