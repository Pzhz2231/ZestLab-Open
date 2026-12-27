import {signals} from './graph.js'

// The execution window owns the media tap. Handoffs never create a second
// recorder. A recorder failure is local to capture and cannot stop a show.
export function programArchive(run,player){
 const supported=typeof MediaRecorder==='function'&&typeof HTMLCanvasElement.prototype.captureStream==='function'
 const mime=supported&&['video/webm;codecs=vp8,opus','video/webm','video/mp4'].find(m=>MediaRecorder.isTypeSupported(m))
 const state={supported:!!mime,auto:false,phase:'idle',message:'',size:0,elapsed:0,blob:null,events:[],partial:false,
  savedMedia:false,savedEvents:false,file:'',extension:mime&&mime.startsWith('video/mp4')?'.mp4':'.webm'}
 let recorder,tap,chunks=[],started=0,heartbeat,handle,writer,queue,queued=0,writeFailed=false
 function location(handleOrNull){
  if(state.phase!=='idle'||state.auto)throw Error('请在预约或开始录制前选择保存位置。')
  handle=handleOrNull
  state.file=handle?.name||''
 }
 function diskError(){
  if(writeFailed)return
  writeFailed=true
  state.message='写入中断，请核对可用空间和文件权限。操作记录仍可单独下载。'
  stop(state.message)
 }
 async function openFile(){
  // A file can change after the picker returns. Never use a populated file.
  if((await handle.getFile()).size)throw Error()
  writer=await handle.createWritable()
 }
 function data(e){
  const chunk=e.data
  if(!chunk.size||writeFailed)return
  state.size+=chunk.size
  if(handle){
   queued+=chunk.size
   queue=queue.then(async()=>{
    if(!writeFailed)await writer.write(chunk)
    queued-=chunk.size
   }).catch(diskError)
   if(queued>64*1024*1024)stop('磁盘写入速度不足，已停止录制。请核对已录制部分。')
  }else{
   chunks.push(chunk)
   if(state.size>=640*1024*1024)stop('本机缓存达到 640 MiB，仅保留已录制部分。')
  }
 }
 async function finish(){
  clearInterval(heartbeat);tap?.close();tap=null
  if(handle){
   await queue
   try{
    if(writeFailed||!state.size){await writer?.abort();diskError()}
    else{await writer.close();state.savedMedia=true}
   }catch{diskError()}
   writer=handle=null
   state.phase=state.savedMedia?'ready':'failed'
   state.message||='实况已保存到所选文件。请下载操作记录。'
  }else{
   state.blob=chunks.length?new Blob(chunks,{type:mime}):null;chunks=[]
   state.phase=state.blob?'ready':'failed'
   state.message||=state.blob?'录制完成，请在关闭执行窗前下载。':'本次录制未生成有效视频。'
  }
 }
 function start(){
  if(!mime||state.phase!=='idle'||run.terminal)throw Error('浏览器不支持录制，或本场已有录制。')
  try{
   tap=player.relief.tap()
   recorder=new MediaRecorder(tap.stream,{mimeType:mime,videoBitsPerSecond:4500000,audioBitsPerSecond:160000})
   recorder.ondataavailable=data
   recorder.onstop=finish
   recorder.onerror=()=>{state.message='浏览器录制异常，请检查已保留的片段。';stop(state.message)}
   started=performance.now()
   recorder.start(1500)
   if(handle)queue=openFile().catch(diskError)
   heartbeat=setInterval(()=>{state.elapsed=performance.now()-started},300)
   state.phase='recording';state.message='正在录制主画面、节目混音与导演操作。'
  }catch{
   clearInterval(heartbeat);tap?.close();tap=null
   state.phase='failed';state.message='录制初始化失败，请在支持录制的浏览器重新准备。'
   throw Error(state.message)
  }
 }
 function stop(reason=''){
  if(state.phase!=='recording')return
  clearInterval(heartbeat);state.elapsed=performance.now()-started
  state.message=reason;state.phase='stopping'
  if(recorder?.state&&recorder.state!=='inactive')try{recorder.stop()}catch{void finish()}
 }
 function note(e){
  if(e.kind==='showStart'&&state.auto)try{start()}catch{}
  if(state.phase!=='recording')return
  if(state.events.length<30000){
   const event={ms:Math.round(performance.now()-started),show:e.show,sceneTime:e.at,visit:e.visit,topic:signals[e.kind],name:e.name||''}
   if(['requested','action','manual','pause','stop','failure','resume'].includes(e.kind))event.detail=String(e.detail||'').slice(0,200)
   state.events.push(event)
  }else state.partial=true
  if(['stop','done','failure'].includes(e.kind))stop()
 }
 for(const k of Object.keys(signals))run.bus.on(k,note)
 return {state,start,stop,location,summary:()=>({
  revision:run.graph.doc.revision,elapsed:Math.round(state.elapsed),partial:state.partial,events:state.events
 })}
}
