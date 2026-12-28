import assert from 'node:assert/strict'
import {programArchive} from '../web/run/program-archive.js'
import {programOutput} from '../web/run/program-output.js'

globalThis.HTMLCanvasElement=class{captureStream(){}}
let recorder
globalThis.MediaRecorder=class{
 static isTypeSupported(mime){return mime.startsWith('video/webm')}
 constructor(){recorder=this}
 start(){this.state='recording'}
 push(text){this.ondataavailable({data:new Blob([text])})}
 stop(){
  this.state='inactive'
  queueMicrotask(()=>this.onstop())
 }
}

function fixture(fail=''){
 const events=new Map(),writes=[]
 const totals={open:0,abort:0,commit:0,release:0,populated:0}
 const run={bus:{on:(name,fn)=>events.set(name,fn)},graph:{doc:{revision:9}}}
 const fire=kind=>events.get(kind)({kind,at:0,show:0,name:'fixture'})
 const player={relief:{tap:()=>({stream:{},close(){totals.release++}})}}
 const archive=programArchive(run,player)
 const file={
  name:'show.webm',
  async getFile(){
   if(fail==='permissions')throw Error()
   if(fail==='unknown')return {}
   if(fail==='changed'||fail==='changed-late'&&totals.open||fail==='replaced'&&writes.length)return {size:10}
   return {size:0}
  },
  async createWritable(options){
   assert.deepEqual(options,{mode:'exclusive'})
   totals.open++
   if(fail==='open')throw Error()
   return {
    async write(chunk){
     if(fail==='first'||fail==='late'&&writes.length)throw Error()
     writes.push(await chunk.text())
    },
    async abort(){totals.abort++},
    async close(){if(fail==='close')throw Error();totals.commit++}
   }
  }
 }
 const settle=async()=>{
  for(let i=0;i<25&&!['ready','failed'].includes(archive.state.phase);i++)await new Promise(resolve=>setImmediate(resolve))
  assert.ok(['ready','failed'].includes(archive.state.phase),archive.state.phase)
  assert.equal(totals.release,1)
 }
 return {run,fire,archive,totals,file,writes,settle}
}

for(const name of ['ok','changed','changed-late','permissions','open','first','late','close','replaced','unknown']){
 const {run,archive:a,fire,file,writes,totals,settle}=fixture(name)
 assert.throws(()=>a.location({name:'clip.webm'}))
 assert.throws(()=>a.location({...file,name:'wrong.mp4'}))
 a.location(file)
 a.state.auto=true
 fire('showStart')
 assert.throws(()=>a.location(null))
 recorder.push('header')
 recorder.push('middle')
 recorder.push('end')
 fire('stop')
 await settle()
 assert.ok(!run.terminal)
 assert.equal(a.state.events.length,2)
 if(name==='ok'){
  assert.equal(a.state.savedMedia,true)
  assert.equal(totals.commit,1)
  assert.deepEqual(writes,['header','middle','end'])
 }else if(['late','close','replaced'].includes(name)){
  assert.equal(a.state.phase,'failed')
  assert.equal(a.state.blob,null)
  assert.equal(a.state.fallback,false)
  assert.equal(a.state.savedMedia,false)
  assert.equal(totals.abort,1)
  assert.equal(totals.commit,0)
 }else{
  assert.equal(a.state.phase,'ready')
  assert.equal(a.state.file,'')
  assert.equal(a.state.savedMedia,false)
  assert.equal(a.state.fallback,true)
  assert.equal(await a.state.blob.text(),'headermiddleend')
  assert.equal(totals.commit,0)
  assert.equal(writes.length,0)
  if(name==='changed')assert.equal(totals.open,0)
  if(['changed-late','first'].includes(name))assert.equal(totals.abort,1)
 }
}

{
 const {archive:a,file,fire,settle}=fixture('changed')
 a.location(file)
 a.start()
 await new Promise(resolve=>setImmediate(resolve))
 assert.equal(a.state.phase,'recording')
 assert.equal(a.state.fallback,true)
 recorder.push('still recording')
 fire('done')
 await settle()
 assert.equal(await a.state.blob.text(),'still recording')
}

for(const fail of [false,true]){
 const stopped=[],sentinel={offset:{value:1},connect(node){assert.equal(node,out)},start(){assert.equal(this.offset.value,0)},
  stop(){stopped.push('source')},disconnect(){stopped.push('disconnect')}}
 const audio={stop(){stopped.push('audio')}},video={stop(){stopped.push('video')}}
 const out={stream:{getTracks:()=>[audio],getAudioTracks:()=>[audio]}}
 const ac={createMediaStreamDestination:()=>out,createConstantSource:()=>sentinel}
 const trackList=[video]
 const canvas={getContext:()=>({}),captureStream(){return {
  getTracks:()=>trackList,addTrack(track){if(fail)throw Error('recording rejected');trackList.push(track)}
 }}}
 const bus={connect(node){assert.equal(node,out)},disconnect(node){assert.equal(node,out);stopped.push('bus')}}
 const program=programOutput(canvas,()=>({ac,bus,show:{ready:true}}),()=>{})
 if(fail)assert.throws(()=>program.tap(),/recording rejected/)
 else{const tap=program.tap();tap.close();tap.close()}
 assert.deepEqual(stopped.sort(),['audio','bus','disconnect','source','video'])
}
console.log('OK: direct recording, changed destination, cache fallback, ordered writes, partial failure and tap cleanup')
