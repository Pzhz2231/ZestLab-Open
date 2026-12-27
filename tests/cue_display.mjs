import assert from 'node:assert/strict'
import {cueEffects,paintSceneClock,pendingClip,scoreRows,upcomingGate,visualEntry} from '../web/run/cue-display.js'

const marker=(id,seconds,action,actions,test='')=>({
 id,name:id,relation:{seconds},action,cue:{actions,test}
})
const origin=marker('起播',1,'event',[{op:'play',clipId:'a'}])
const go=marker('放行',1,'director',[{op:'level',level:.3,clipId:'a'},{op:'stop',clipId:'b'}])
const finish=marker('尾声',2,'event',[{op:'fade',ms:650,clipId:'a'}])
const remote={id:'r',relation:{effect:'play',target:'z'}}
const track=(id,kind,name,start)=>({kind,name,clips:[{id,name:'同名',start,length:8000}]})
const scene={nodes:[finish,origin,remote,go],tracks:[
 track('z','visual','临时画面',0),track('a','visual','远景',7000),track('b','music','音乐',0)
]}
const before=structuredClone(scene)
assert.deepEqual(cueEffects(scene,go),['音量 30% · 远景 / 同名','停止 · 音乐 / 同名'])
assert.deepEqual(scoreRows(scene).map(r=>[r.node.id,r.at]),[
 ['b',0],['起播',1000],['放行',1000],['a',1000],['尾声',2000],['z',null],['r',null]
])
assert.equal(visualEntry(scene).start,1000)
assert.equal(visualEntry(scene).badge,'Cue')
assert.equal(visualEntry({...scene,nodes:[remote,go,origin]}).badge,'等待 GO')
assert.equal(visualEntry({...scene,nodes:[remote,{...origin,cue:{...origin.cue,test:'方向 == A'}}]}).badge,'条件画面')
assert.equal(visualEntry({...scene,tracks:[scene.tracks[0],{...scene.tracks[1],muted:true}]}),null)
assert.equal(visualEntry({...scene,nodes:[remote,origin,marker('切断',1,'event',[{op:'stop',clipId:'a'}])]}),null)
assert.deepEqual(scene,before)
const later={n:finish,state:'future'},early={n:origin,state:'future'},held={n:go,state:'future'}
const run={gates:[later,early,held],markerLine:[{g:early},{g:held},{clip:{}},{g:later}],
 markerIndex:0,scoreTime:()=>1000,last:{position:2345}}
assert.equal(upcomingGate(run),early)
early.state='done';run.markerIndex=1;run.markerWait={g:held}
assert.equal(upcomingGate(run),later)
const el={dataset:{},getAttribute(k){return this[k]},setAttribute(k,v){this[k]=v}}
paintSceneClock(el,run,String)
assert.equal(el.textContent,'1000')
assert.equal(el['aria-label'],'谱面 等待 GO 1000')
const graph={cueStarts:new Set(['a']),manual:new Set(['a','b','z']),deferred:new Set(['b'])}
assert.equal(pendingClip(graph,run,'a'),'等待 Cue')
assert.equal(pendingClip(graph,run,'b'),'等待放行')
assert.equal(pendingClip(graph,run,'z'),'等待事件')
run.markerWait={g:later};paintSceneClock(el,run,String)
assert.equal(el.dataset.hold,'等待结果')
run.markerWait=null;run.markerLine=[]
assert.equal(pendingClip(graph,run,'b'),'等待定时')
paintSceneClock(el,run,String)
assert.equal(el['aria-label'],'本场 2345')
paintSceneClock(el,null,String)
assert.equal(el.textContent,'0')
assert.equal(el.dataset.hold,'')
console.log('OK: score and show time, ordered markers, conditional previews, live actions and identical clip names')
