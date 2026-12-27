// Search is read-only. Names may repeat across scenes and tracks.
import assert from 'node:assert/strict'
import {indexCues} from '../web/scene/cue-search.js'

const scene={
 id:'first',name:'归港',
 tracks:[{name:'海面',clips:[{id:'picture',name:'片段'}]},
  {name:'潮声',clips:[{id:'sound',name:'片段'}]}],
 nodes:[
  {id:'dim',name:'转场',action:'director',relation:{seconds:24},
   cue:{test:'',actions:[{clipId:'sound',op:'level',level:.3},{clipId:'picture',op:'stop'}]}},
  {id:'vote',name:'投票',interaction:{kind:'vote',output:'路线',options:['向左','向右']}},
  {id:'right',name:'靠岸',action:'event',relation:{seconds:2.02},
   cue:{test:'路线 == B',actions:[{clipId:'picture',op:'play'}]}},
  {id:'light',name:'灯亮',action:'event',relation:{seconds:2},
   cue:{test:'',actions:[]}}
 ]
}
const encore={id:'encore',name:'返场',nodes:[{...scene.nodes[0],id:'repeat',cue:{test:'',actions:[]}}]}
const copy=structuredClone([scene,encore])
const hits=indexCues([scene,encore],ms=>ms+'ms')
assert.deepEqual([...hits.keys()],['light','right','dim','repeat'])
assert.equal(hits.get('light').mode,'自动')
assert.equal(hits.get('right').ms,2020)
assert.ok(hits.get('right').terms.includes('路线 == B'))
assert.ok(hits.get('right').terms.includes('向右'))
assert.ok(!hits.get('right').terms.includes('向左'))
assert.ok(hits.get('dim').terms.includes('导演 GO'))
assert.ok(hits.get('dim').terms.includes('24000ms'))
assert.deepEqual(hits.get('dim').steps.map(s=>[s.operation,s.name,s.track]),
 [['音量 30%','片段','潮声'],['停止','片段','海面']])
assert.equal(hits.get('repeat').scene.id,'encore')
assert.deepEqual(hits.get('repeat').steps,[])
assert.deepEqual([scene,encore],copy)
assert.equal(indexCues([],String).size,0)
console.log('OK: ordered cue search, literal conditions, action targets, duplicate names and immutability')
