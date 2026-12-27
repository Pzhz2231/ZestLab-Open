import {mtcReceiver,syncTracker,parseCode,renderCode} from './smpte.js'
import {currentWait} from '../production/crew-model.js'
export function clockSource(authorized,notify){
 let source=null,scope=0,rate,tracker,armed=null,alignment=null,lastNote=''
 function disconnect(){
  scope++;armed=null;alignment=null
  source?.stop();source=null;lastNote=''
 }
 const frameNow=()=>renderCode(tracker?.value,rate)
 function valid(){
  return !!armed&&source&&authorized()&&currentWait(armed.run,armed.gate)&&armed.run.turn===armed.turn&&
   performance.now()-armed.at<60000&&tracker.locked(performance.now())
 }
 function frame(ticket,n){
  if(ticket!==scope||!source)return
  const next=tracker.update(n,performance.now())
  if(!next.continuous){alignment=null;if(armed)cancel('时码跳变，本次触发已解除。');return}
  if(!armed)return
  if(!valid())return cancel('触发条件发生变化，已解除。')
  if(n>=armed.target&&next.previous<armed.target){
   const cue=armed;armed=null
   if(cue.run.manual(cue.gate)){
    cue.run.send('action',cue.run.scene,'外部时码 · '+frameNow())
    lastNote='已触发一次 · '+frameNow()
   }else lastNote='未放行，请手动核对。'
   notify(lastNote)
  }
 }
 function cancel(text='已解除本次时码触发。'){armed=null;lastNote=text;notify(text)}
 function arm(run,gate,code){
  const target=parseCode(code,rate),n=tracker?.value
  if(!source||!authorized()||!tracker?.locked(performance.now())||!currentWait(run,gate))throw Error('需要稳定的外部时码与当前场的有效等待点。')
  if(target===null||target<n+rate||target>n+rate*59)throw Error('目标需在 1 至 59 秒内，使用 HH:MM:SS:FF。')
  lastNote='';armed={at:performance.now(),run,turn:run.turn,gate,target}
 }
 async function open(kind,fps,port){
  disconnect()
  const ticket=scope
  rate=fps
  tracker=syncTracker(fps,kind==='MTC'?2:1)
  if(kind==='MTC'){
   if(!port)throw Error('请先取得 MIDI 权限并选择输入设备。')
   const consume=mtcReceiver(fps,n=>frame(ticket,n))
   const receive=e=>{if(performance.now()-e.timeStamp<140)consume(e.data)}
   await port.open()
   if(ticket!==scope){if(!source)port.close().catch(()=>{});return}
   port.addEventListener('midimessage',receive)
   source={kind,stop:()=>{port.removeEventListener('midimessage',receive);port.close().catch(()=>{})}}
  }else{
   if(!navigator.mediaDevices||!window.AudioWorkletNode)throw Error('浏览器不支持本机线路输入。')
   const ac=new AudioContext({latencyHint:'interactive'});let stream,node
   const stop=()=>{
    if(node){node.port.onmessage=null;node.port.close();node.disconnect()}
    stream?.getTracks().forEach(t=>t.stop());ac.close().catch(()=>{})
   }
   try{
    await ac.resume()
    if(ticket!==scope)return stop()
    stream=await navigator.mediaDevices.getUserMedia({audio:{...(port?{deviceId:{exact:port}}:{}),echoCancellation:false,noiseSuppression:false,autoGainControl:false,channelCount:1}})
    if(ticket!==scope)return stop()
    await ac.audioWorklet.addModule(new URL('./ltc-input.js',import.meta.url))
    if(ticket!==scope)return stop()
    node=new AudioWorkletNode(ac,'zest-ltc',{processorOptions:{fps}})
    node.port.onmessage=e=>{if(ac.currentTime-e.data.at<.105)frame(ticket,e.data.frame)}
    node.onprocessorerror=()=>{if(ticket===scope){disconnect();notify('时码读取中断。')}}
    stream.getAudioTracks()[0].onended=node.onprocessorerror
    ac.createMediaStreamSource(stream).connect(node);node.connect(ac.destination)
    source={kind:'LTC',stop}
   }catch(e){stop();throw e}
  }
 }
 return {
  open,disconnect,arm,cancel,
  get on(){return !!source},get armed(){return !!armed},
  zero(run){
   if(!source||!tracker.locked(performance.now()))throw Error('等待连续时码。')
   alignment=tracker.value-run.last.showPosition*rate/1000
  },
  read(run){
   if(!source)return {code:'––:––:––:––',note:'尚未连接',locked:false}
   const locked=tracker.locked(performance.now())
   if(armed&&!valid())cancel('失去同步或等待条件已变化，已解除。')
   const delta=locked&&alignment!=null?Math.round((tracker.value-alignment)*1000/rate-run.last.showPosition):null
   return {code:frameNow(),note:source.kind+' · '+rate+' fps · '+(locked?'稳定':'等待连续输入')+
    (delta===null?'':' · 外部偏差 '+(delta>=0?'+':'')+delta+' ms')+
    (armed?' · 待触发 '+renderCode(armed.target,rate):lastNote?' · '+lastNote:''),locked}
  }
 }
}
