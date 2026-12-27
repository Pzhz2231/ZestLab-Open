// Samples in checkpoints can fall between milliseconds. IDs, not labels,
// determine the mapping, even with simultaneous clips on separate tracks.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const src=readFileSync(new URL('../web/run/restart-plan.js',import.meta.url))
const {restartPlan,restartAt}=await import('data:text/javascript;base64,'+src.toString('base64'))
const rows=[[0,0,48025],[1,24006,-1],[2,-1,-1]]
const score={tracks:['visual','music','sfx'].map(id=>({id,name:id,
 clips:[{name:'intro',id,start:0,length:6000,loop:'none'}]}))}
const saved=[54001,96000,rows]
const frozen=JSON.stringify({saved,score})
const keep=restartPlan(score,saved)
assert.equal(restartAt(keep,null),54001)
assert.equal(keep.earliest,48025)
assert.throws(()=>restartAt(keep,1000))
assert.equal(restartAt(keep,1001),48048)
assert.deepEqual(keep.playable.map(e=>e.id),['visual','music'])
assert.equal(keep.playable[1].start,24006)
assert.equal(keep.playable[0].paused,48025)
assert.equal(restartAt(keep,6500),312000)
assert.throws(()=>restartAt(keep,6501))
const reset=restartPlan(score,saved,true)
assert.equal(restartAt(reset,0),0)
assert.deepEqual(reset.rows,[[2,-1,-1]])
assert.throws(()=>restartAt(reset,6000))
assert.equal(JSON.stringify({saved,score}),frozen)
for(const bad of [[rows[0],rows[0]],[[0,-1,0]],[[0,120,5]],[[1,58000,-1]],[[3,0,-1]]])
 assert.throws(()=>restartPlan(score,[54001,96000,bad],true))
score.tracks[1].clips[0].loop='scene'
const day=restartPlan(score,[48000,86400*48000-1,[]])
assert.equal(day.latest,48001)
assert.throws(()=>restartAt(day,1001))
console.log('PASS · preserve / explicit retime / no cut replay / invalid & clock bounds')
