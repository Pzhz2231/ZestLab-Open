// Only the execution window owns these resources. The backup media never joins
// the score, mutates its playhead or dispatches an interaction.
export function programOutput(canvas,read,dirty){
 const ctx=canvas.getContext('2d',{alpha:false})
 let hold=null,asset=null,bed=null,loop=0,source,gain,request=0,cover=false,last=0,change=0,loading=null
 const status={kind:'',sound:false,ready:false,loading:false,message:''}
 function release(){
  if(asset?.tagName==='VIDEO'){
   asset.pause();asset.removeAttribute('src');asset.load()
  }
  asset=bed=null;status.ready=false
 }
 function quiet(){
  if(source){try{source.stop()}catch{}source.disconnect();gain.disconnect();source=gain=null}
  status.sound=false
 }
 function restore(){
  change++;quiet();cancelAnimationFrame(loop)
  if(hold){
   ctx.drawImage(hold,0,0);hold=null;dirty(true)
  }
  cover=false;status.kind=''
  if(asset?.tagName==='VIDEO')asset.pause()
 }
 function dispose(){
  request++;loading?.abort();loading=null;restore();release();status.loading=false;status.message=''
 }
 function check(){
  if(!read()?.show?.paused||read().show.pending||read().show.index<0)throw Error('请先在有效场次全局暂停。')
 }
 function blackout(){
  check()
  if(!hold){
   hold=document.createElement('canvas')
   hold.width=canvas.width;hold.height=canvas.height
   hold.getContext('2d',{alpha:false}).drawImage(canvas,0,0)
  }
  change++;cover=false;cancelAnimationFrame(loop)
  if(asset?.tagName==='VIDEO')asset.pause()
  ctx.fillStyle='#000';ctx.fillRect(0,0,canvas.width,canvas.height);status.kind='black';dirty(true)
 }
 function draw(now){
  if(!hold||!asset||!cover)return
  const video=asset.tagName==='VIDEO',w=asset.videoWidth||asset.naturalWidth,h=asset.videoHeight||asset.naturalHeight
  if(w&&h&&(!video||asset.readyState>=2)&&(!now||now-last>33)){
   const k=Math.min(canvas.width/w,canvas.height/h)
   ctx.fillStyle='#000';ctx.fillRect(0,0,canvas.width,canvas.height)
   ctx.drawImage(asset,(canvas.width-w*k)/2,(canvas.height-h*k)/2,w*k,h*k)
   last=now||0;dirty(now===0)
  }
  if(video)loop=requestAnimationFrame(draw)
 }
 async function picture(){
  check()
  if(!asset||!status.ready)throw Error('请先预载画面。')
  blackout()
  const a=asset,ticket=change
  if(a.tagName==='VIDEO'){
   a.currentTime=0
   try{await a.play()}catch{if(ticket!==change)return;throw Error('垫片无法播放，仍为黑场。')}
  }
  if(ticket!==change||asset!==a||!hold||!read()?.show?.paused)return
  cover=true;status.kind='plate';draw(0)
 }
 function sound(){
  if(source)return quiet()
  check()
  if(!bed||!status.ready)throw Error('请先预载备用音乐。')
  if(!hold)blackout()
  const r=read(),ac=r.ac
  gain=ac.createGain();gain.gain.value=.55
  source=ac.createBufferSource();source.buffer=bed;source.loop=true
  source.connect(gain);gain.connect(r.bus);source.start();status.sound=true
 }
 async function load(visual,audio){
  if(hold||status.loading)throw Error('请先撤下应急输出，等待预载完成。')
  if(!visual&&!audio)throw Error('请选择本版垫片或备用音乐。')
  const ticket=++request
  release();status.loading=true;status.message='解码应急素材…'
  const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),25000)
  loading=abort;let local
  try{
   if(visual){
    const video=visual.type==='video'
    local=document.createElement(video?'video':'img')
    if(video){
     local.muted=true;local.playsInline=true;local.preload='auto';local.loop=true
     await new Promise((resolve,reject)=>{
      local.onloadeddata=resolve;local.onerror=reject
      abort.signal.addEventListener('abort',reject,{once:true});local.src=visual.url
     })
    }else{local.src=visual.url;await local.decode()}
   }
   if(ticket!==request)throw Error()
   let buffer=null
   if(audio){
    if(audio.ms>240000)throw Error('备用音乐最长 4 分钟。')
    const res=await fetch(audio.url,{cache:'no-store',signal:abort.signal,redirect:'error',mode:'same-origin'})
    if(!res.ok||Number(res.headers.get('Content-Length'))>96000000)throw Error()
    const bytes=await res.arrayBuffer()
    if(bytes.byteLength>96000000)throw Error()
    const decoder=new OfflineAudioContext(2,1,48000)
    buffer=await decoder.decodeAudioData(bytes)
   }
   if(ticket!==request||abort.signal.aborted)throw Error()
   asset=local;bed=buffer;status.ready=true
   status.message=[visual?'垫片就绪':'',audio?'备用音乐就绪':''].filter(Boolean).join(' · ')
  }catch(e){
   if(local?.tagName==='VIDEO'){local.removeAttribute('src');local.load()}
   if(ticket!==request)return
   status.message=e.message==='备用音乐最长 4 分钟。'?e.message:'预载失败，请核对原素材和解码支持。'
   throw Error(status.message)
  }finally{clearTimeout(timer);if(ticket===request){loading=null;status.loading=false}}
 }
 // Program tap feeds only approved output pixels and the master's stereo gain.
 function tap(){
  const r=read()
  if(!r?.bus||!r?.ac||!r.show?.ready||!canvas.captureStream)throw Error('当前浏览器不支持节目采集。')
  const out=r.ac.createMediaStreamDestination()
  let stream,silence,heartbeat,closed=false
  function close(){
   if(closed)return
   closed=true
   clearInterval(heartbeat)
   try{r.bus.disconnect(out)}catch{}
   try{silence?.stop()}catch{}
   silence?.disconnect()
   for(const track of new Set([...out.stream.getTracks(),...(stream?.getTracks()||[])]))track.stop()
  }
  try{
   // No active source can leave MediaRecorder without audio timestamps, even
   // while video keeps running. Clock the recording branch with digital zero.
   // Never connect this source to the master or the hardware destination.
   silence=r.ac.createConstantSource()
   silence.offset.value=0
   silence.connect(out)
   silence.start()
   stream=canvas.captureStream(30)
   r.bus.connect(out)
   stream.addTrack(out.stream.getAudioTracks()[0])
   // A held frame still needs timestamps for the duration of a long wait.
   heartbeat=setInterval(()=>{try{ctx.drawImage(canvas,0,0,1,1,0,0,1,1)}catch{}},500)
   return {stream,close}
  }catch(error){close();throw error}
 }
 return {load,blackout,picture,sound,quiet,restore,dispose,tap,status,
  active:()=>!!hold,hasPicture:()=>!!asset,hasAudio:()=>!!bed}
}
