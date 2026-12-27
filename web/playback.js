import {programOutput} from './run/program-output.js'
// Studio local preview. Host validates revision, object ownership and fixed media
// versions. This layer accepts compiled cues only, never commands or upload JSON.
const HZ=48000, MS=HZ/1000
const clockTrace=new URLSearchParams(location.search).get('capture')==='clock'
const clamp=(n,lo,hi)=>Math.min(hi,Math.max(lo,n))
const demand=(ok,message='场景预演计划无效，请检查素材和时间设置')=>{if(!ok)throw Error(message)}
const sample=n=>Number.isSafeInteger(n)&&n>=0
const time=ms=>Number.isFinite(ms)?Math.round(Math.max(0,ms)*MS):0
const sourceAt=(c,p)=>c.inSample+(c.loop==='none'?Math.min(p-c.startSample,c.span-1):(p-c.startSample)%c.span)
function localUrl(s){
  demand(typeof s==='string'&&s.trim())
  const u=new URL(s,location.href)
  demand(u.origin===location.origin&&/^https?:$/.test(u.protocol)&&!u.username&&!u.password,'只能预演当前工作区的素材')
  return u.href
}
function compile(plan,empty=false){
  demand(plan?.clockHz===HZ&&Array.isArray(plan.cues)&&(empty||plan.cues.length),'没有可预演的媒体')
  const ids=new Set()
  const cues=plan.cues.map((c,order)=>{
    demand(c&&typeof c.id==='string'&&c.id&&typeof c.trackId==='string'&&c.trackId&&!ids.has(c.id))
    ids.add(c.id)
    demand(['audio','video','image'].includes(c.kind)&&['none','repeat','scene'].includes(c.loop))
    demand([c.startSample,c.inSample,c.outSample,c.durationSamples,c.fadeInSamples,c.fadeOutSamples].every(sample))
    const span=c.outSample-c.inSample, end=c.loop==='scene'?Infinity:c.startSample+c.durationSamples
    demand(c.durationSamples>0&&(end===Infinity||sample(end)))
    demand(c.kind==='image'||span>0&&(!Number.isFinite(end)||c.loop!=='none'||c.durationSamples<=span))
    demand(Number.isFinite(c.gain)&&c.gain>=0&&c.gain<=2)
    const url=c.kind==='audio'?'':localUrl(c.url)
    const audioUrl=c.audioUrl?localUrl(c.audioUrl):''
    return {...c,span,end,url,audioUrl,until:Infinity,order}
  })
  const visuals=cues.filter(c=>c.kind!=='audio')
  // Keep layer order from the compiler. An earlier same-track hold must never
  // reappear after its successor has played, even when seeking backwards.
  const next=new Map()
  for(const c of [...visuals].sort((a,b)=>b.startSample-a.startSample)){
    c.until=next.get(c.trackId)??Infinity
    next.set(c.trackId,c.startSample)
  }
  return {cues,visuals,length:cues.reduce((n,c)=>Math.max(n,c.end),0)}
}
const present=(c,p)=>c.startSample<=p&&p<c.end
const held=(c,p)=>c.hold&&p>=c.end&&p<c.until
const visible=(c,p)=>present(c,p)||held(c,p)
const sourcePosition=(c,p)=>sourceAt(c,Math.max(c.startSample,Math.min(p,c.end-1)))/HZ

// Envelope points belong to scene time, even if resuming halfway through a fade.
function automate(param,c,from,at){
  const fin=c.fadeInSamples,fout=Number.isFinite(c.end)?c.fadeOutSamples:0
  const length=c.end-c.startSample
  const gain=t=>c.gain*Math.min(1,fin?t/fin:1,fout?(length-t)/fout:1)
  param.setValueAtTime(gain(from),at)
  const points=fin+fout>length?[length*fin/(fin+fout),length]:[fin,length-fout,length]
  for(const t of new Set(points))
    if(t>from&&Number.isFinite(t))param.linearRampToValueAtTime(gain(t),at+(t-from)/HZ)
}

function waitFor(el,type,signal){
  return new Promise((resolve,reject)=>{
    const finish=e=>{
      el.removeEventListener(type,finish);el.removeEventListener('error',finish)
      signal.removeEventListener('abort',finish)
      if(e.type===type)resolve()
      else reject(Error('无法读取媒体，请检查素材版本或格式'))
    }
    signal.throwIfAborted()
    el.addEventListener(type,finish)
    el.addEventListener('error',finish)
    signal.addEventListener('abort',finish)
  })
}
async function still(video,target,signal){
  const t=Math.min(target,Math.max(0,video.duration-.0001))
  if(video.seeking||Math.abs(video.currentTime-t)>.00001){
    const ready=waitFor(video,'seeked',signal)
    video.currentTime=t
    await ready
    demand(Math.abs(video.currentTime-t)<.01,'视频源不支持准确定位，请检查媒体服务')
  }
  if(video.readyState<2)await waitFor(video,'loadeddata',signal)
  // Chromium can dispatch seeked before the new picture is available to
  // drawImage. Allow the compositor to latch the decoded image before detach.
  await new Promise(resolve=>requestAnimationFrame(resolve))
  signal.throwIfAborted()
}

function report(capture){
  return {events:[],frames:[],segments:[],archive:[],ranges:[],capture:{enabled:capture,
    integrity:{order:'unobserved',time:'unobserved',unsafe:false,packets:0,
      rawFrames:0,projectedFrames:0,late:0,orderBreaks:0,labelBreaks:0,truncated:false},channels:2,format:'PCM16LE',
    frames:0,gaps:0,truncated:false,tap:{packets:0,clock:0,diagnostic:0,transport:0,unknown:0,
      incomplete:0,latePackets:0,overlapFrames:0,counterBreaks:0,pairedLabels:0,timeLabelDifferences:0}},resources:{contexts:0,media:0,sources:0,taps:0},chunks:[]}
}
function event(r,name,more={}){
  const log=r.log.events
  if(log.length<4096||name==='released'||name==='detached'||name==='error')log.push({name,run:r.serial,wall:performance.now(),audio:Math.round((r.ac?.currentTime||0)*HZ),...more})
}
// Count only missing frames inside the requested window. If loss straddles
// a boundary or multiple producer counters disagree, do not guess its cause.
function captureLoss(prev,p,gap){
  const unknown={cause:'unknown',clock:0,diagnostic:0,transport:0,unknown:gap}
  if(!prev||p.base-prev.end!==gap)return unknown
  const rendered=p.renderBase-prev.renderEnd
  const transport=p.queuedBase-prev.queuedEnd
  const clock=gap-rendered,diagnostic=rendered-transport
  const lostPackets=p.seq-prev.seq-1,failedPosts=p.failedPosts-prev.failedPosts
  if(![clock,diagnostic,transport,lostPackets,failedPosts].every(sample)||
      Boolean(lostPackets)!==Boolean(transport))return unknown
  const causes=Object.entries({clock,diagnostic,transport}).filter(([,v])=>v)
  return {cause:causes.length===1?causes[0][0]:'mixed',clock,diagnostic,transport,
    unknown:0,lostPackets,failedPosts,rendered,
    // Active quanta are evidence of a nonzero software mix, never device output.
    nonzeroBlockFrames:diagnostic?null:p.activeBase-prev.activeEnd}
}
// Observe producer order before projecting into clock-addressed PCM. A repeated
// stamp with a NEW packet is not a duplicate delivery. Never shift, splice or
// overwrite samples here. Only classify a pair after the next packet arrives.
function contiguous(a,b){
  return a.seq+1===b.seq&&a.renderBase+a.frames===b.renderBase&&
    a.queuedBase+a.frames===b.queuedBase&&a.failedPosts===b.failedPosts&&
    a.quantumBase+a.quanta===b.quantumBase&&a.activeEnd===b.activeBase
}
// A bounded receipt log exists only in capture mode. Keep original buffers,
// including collisions, separate from the legacy time-addressed projection.
// rawFrame indexes received data, never a guessed replacement show clock.
function archivePacket(r,p){
  const seg=r.segment,log=r.log,q=log.capture.integrity
  if(!seg||!log.capture.enabled||q.truncated)return
  const state=seg.evidence??={rawStart:q.rawFrames,rawFrames:0,anchor:null,orderBreaks:0,
    labelBreaks:0,late:0,packets:0,sealed:false}
  if(state.sealed)return
  // Bound both tiny malformed messages and ordinary 120s + startup margins.
  if(q.packets>=50000||q.rawFrames+p.frames>121*HZ){
    q.truncated=q.unsafe=log.capture.truncated=true
    q.order=q.time='uncertain'
    return
  }
  const {pcm,...metadata}=p
  const rawFrame=q.rawFrames
  const prev=r.received
  const late=Boolean(prev&&p.seq<=prev.seq)
  const entry={run:r.serial,rawFrame,...metadata,late}
  log.archive.push({entry,data:new Int16Array(pcm,0,p.frames*2)})
  q.rawFrames+=p.frames;q.packets++
  state.rawFrames+=p.frames;state.packets++
  if(q.order==='unobserved'||q.order==='continuous')q.order='observing'
  if(q.time==='unobserved'||q.time==='consistent')q.time='observing'
  if(late){
    q.late++;state.late++
    // An identical immediate redelivery is not a missing quantum. Retain
    // both observations but never claim an ambiguous packet as verified.
    const last=r.receivedData
    if(['seq','frames','base','timeFrame','renderBase','queuedBase','quantumBase','quanta',
      'activeBase','activeEnd','failedPosts','discontinuity'].every(k=>p[k]===prev[k])&&last&&last.every((v,i)=>v===log.archive.at(-1).data[i]))return
  }
  entry.uniqueFrame=state.uniqueFrames||0
  if(!late)state.uniqueFrames=entry.uniqueFrame+p.frames
  const valid=[p.seq,p.renderBase,p.queuedBase,p.quantumBase,p.quanta,p.failedPosts,p.activeBase,p.activeEnd].every(sample)&&
    p.quanta>0&&p.quanta<=p.frames&&p.activeEnd>=p.activeBase&&p.activeEnd-p.activeBase<=p.frames
  if(late||!valid||prev&&!contiguous(prev,p)){
    q.orderBreaks++;state.orderBreaks++;q.order='broken';q.unsafe=true
  }
  // Registration-time jumps outside the show window remain in the raw
  // archive. They cannot align or repair a later observation.
  if(p.base<=seg.origin&&p.base+p.frames>seg.origin){
    if(state.anchor===null)state.anchor=entry.uniqueFrame+seg.origin-p.base
    else state.ambiguous=true
  }
  if((state.anchor!==null||p.base>=seg.origin)&&
    (state.ambiguous||state.anchor===null||p.base-seg.origin!==entry.uniqueFrame-state.anchor||
     sample(p.timeFrame)&&p.timeFrame!==p.base||
     prev&&prev.base+prev.frames>seg.origin&&p.base!==prev.base+prev.frames)){
    q.labelBreaks++;state.labelBreaks++;q.time='uncertain';q.unsafe=true
  }
  if(!late){r.received=entry;r.receivedData=log.archive.at(-1).data}
  return rawFrame
}
function sealArchive(r){
  const log=r.log,seg=r.segment,q=log.capture.integrity
  if(!seg||!log.capture.enabled)return
  const s=seg.evidence
  const target=Math.max(0,Math.min(r.fence??seg.limit,seg.limit)-seg.origin)
  if(s){
    s.sealed=true;s.target=target
    s.observedFromAnchor=s.anchor===null?null:Math.max(0,(s.uniqueFrames||0)-s.anchor)
  }
  const insufficient=!s||!target||s.anchor===null||s.observedFromAnchor<target
  q.order=q.orderBreaks?'broken':insufficient||q.truncated||q.partial?'uncertain':'continuous'
  if(insufficient)q.partial=true
  q.unsafe=!!(q.unsafe||insufficient||q.labelBreaks||log.capture.inconsistent||
    log.capture.truncated||log.capture.gaps||log.capture.tap.incomplete)
  q.time=q.unsafe?'uncertain':'consistent'
}
// Diagnostic export is opt-in, detached and binary. No raw audio is added to
// diagnostics(), event logs, provider requests or the live rendering path.
function copyArchive(log){
  const raw=new Int16Array(log.capture.integrity.rawFrames*2)
  for(const {entry,data} of log.archive)raw.set(data,entry.rawFrame*2)
  return {raw,...structuredClone({sampleRate:HZ,channels:2,records:log.archive.map(a=>a.entry),
    segments:log.segments,projection:log.ranges,capture:log.capture})}
}
function captureBlock(r,p){
  const {base,discontinuity=0,frames,pcm}=p
  const prev=r.lastPacket,stats=r.log.capture.tap
  if(sample(p.timeFrame)&&p.timeFrame!==base)stats.timeLabelDifferences++
  if(!sample(base)||!sample(frames)||!frames||!pcm||pcm.byteLength<frames*4||pcm.byteLength>frames*32){
    const q=r.log.capture.integrity
    q.order='broken';q.time='uncertain';q.unsafe=true;q.orderBreaks++
    event(r,'capture-incomplete',{cause:'invalid-block'})
    return
  }
  const rawFrame=archivePacket(r,p)
  const hasOrder=sample(p.seq)
  if(hasOrder&&prev&&p.seq<=prev.seq){stats.latePackets++;return}
  const stamp=hasOrder?{base,end:base+frames,frames,seq:p.seq,discontinuity,
    renderBase:p.renderBase,renderEnd:p.renderBase+frames,
    queuedBase:p.queuedBase,queuedEnd:p.queuedBase+frames,
    activeBase:p.activeBase,activeEnd:p.activeEnd,failedPosts:p.failedPosts,
    quantumBase:p.quantumBase,quanta:p.quanta,timeFrame:p.timeFrame}:null
  r.lastPacket=stamp
  const segment=r.segment
  if(!segment)return
  const samples=new Int16Array(pcm,0,frames*2),n=frames
  const limit=Math.min(segment.limit,r.fence??Infinity)
  const end=Math.min(base+n,limit)
  const frontier=segment.origin+segment.frames
  const start=Math.max(base,frontier)
  const paired=r.backstep
  r.backstep=null
  if(paired&&stamp&&prev&&contiguous(prev,stamp)&&stamp.discontinuity===128&&
     base===prev.end+128&&base===frontier+128&&base<=limit){
    stats.pairedLabels++
    event(r,'capture-label-pair',{at:frontier-segment.origin,frames:128,
      before:paired,collision:prev,after:stamp})
  }
  const overlap=Math.max(0,Math.min(end,frontier)-Math.max(base,segment.origin))
  // Check the sequence even if a backwards label concealed missing samples
  // and the clock projection happens to be contiguous.
  const hiddenBreak=stamp&&prev&&sample(prev.quantumBase)&&sample(stamp.quantumBase)&&
    end>segment.origin&&base<limit&&base<=frontier&&prev.end>=segment.origin&&!contiguous(prev,stamp)
  if(overlap||hiddenBreak){
    stats.overlapFrames+=overlap
    if(hiddenBreak)stats.counterBreaks++
    r.log.capture.inconsistent=true
    const first=frontier-segment.origin
    if(!hiddenBreak&&prev&&stamp&&contiguous(prev,stamp)&&overlap===128&&n===128&&
       discontinuity===-128&&stamp.quanta===1&&prev.end===end&&end===frontier)r.backstep=prev
    let peak=0
    for(let i=0;i<samples.length;i++)peak=Math.max(peak,Math.abs(samples[i]))
    // Not an estimate of lost audio. Quarantine the recording even if the
    // last packet collided and no following forward gap can be measured.
    event(r,'capture-incomplete',{cause:hiddenBreak?'counter-break':'overlapping-label',
      at:first,overlap,peak,before:prev,packet:stamp})
    if(r.log.events.length>=4096)r.log.capture.truncated=true
  }
  if(end>start){
    const gap=start-segment.origin-segment.frames
    stats.packets++
    if(gap){
      r.log.capture.inconsistent=true
      const loss=captureLoss(prev,p,gap)
      for(const key of ['clock','diagnostic','transport','unknown'])stats[key]+=loss[key]
      event(r,'capture-gap',{firstMissing:start-segment.origin-gap,frames:gap,discontinuity,context:r.ac?.state,
        packet:p.seq,...loss})
    }
    r.log.capture.gaps+=gap
    const frame=segment.startFrame+start-segment.origin
    if(rawFrame!==undefined){
      r.log.ranges.push({run:r.serial,frame,rawFrame:rawFrame+start-base,frames:end-start})
      r.log.capture.integrity.projectedFrames+=end-start
    }
    r.log.chunks.push({frame,samples:samples.subarray((start-base)*2,(end-base)*2)})
    segment.frames=end-segment.origin
    r.log.capture.frames=segment.startFrame+segment.frames
  }
  if(base+n>=r.fence)r.flush?.()
  if(base>=segment.limit&&segment.capped)r.log.capture.truncated=true
}

// Bound concurrent decoding even when a score references many long clips.
// All assets are still verified and ready before any show clock starts.
async function prepareBatch(items,limit,decode,signal){
  let next=0
  await Promise.all(Array.from({length:Math.min(items.length,limit)},async()=>{
    while(next<items.length){
      signal.throwIfAborted()
      await decode(items[next++])
    }
  }))
}
// A still has no transport. It can share decoded pixels across visits and
// tracks. Keep a distinct decoder per video cue, even at identical URLs.
function visualGroups(visuals){
  const images=new Map(),groups=[]
  for(const c of visuals){
    if(c.kind==='image'&&images.has(c.url)){
      images.get(c.url).push(c)
      continue
    }
    const group=[c]
    groups.push(group)
    if(c.kind==='image')images.set(c.url,group)
  }
  return groups
}
async function decodeUnit(r,c,kind,load){
  if(!r.loading)return load()
  const progress=r.loading
  const unit={id:c.id,kind}
  progress.active.add(unit)
  try{
    await load()
    progress.done++
  }catch(error){
    if(r.signal.aborted)throw error
    progress.failed??=unit
    throw error
  }finally{progress.active.delete(unit)}
}
async function prepareVisuals(r,groups){
  return prepareBatch(groups,6,group=>{
    const c=group[0]
    return decodeUnit(r,c,c.kind,async()=>{
      await prepareVisual(r,c)
      r.signal.throwIfAborted()
      const first=r.media.get(c.id)
      for(const other of group.slice(1)){
        r.media.set(other.id,{...first,c:other,shared:true})
      }
    })
  },r.signal)
}
function audioUnits(r){
  const units=new Map()
  for(const cue of r.model.cues)if(cue.audioUrl&&cue.end>r.from&&!units.has(cue.audioUrl))units.set(cue.audioUrl,cue)
  return units
}
async function prepareAudio(r,volume,units=audioUnits(r)){
  const {ac,model,log,signal}=r
  demand(ac.sampleRate===HZ,'当前浏览器无法建立 48 kHz 预演时钟')
  const bus=r.bus=ac.createGain()
  bus.channelCount=2;bus.channelCountMode='explicit';bus.gain.value=volume
  // Peak meters monitor L/R independently. Summing the channels first would
  // incorrectly report silence for an inverted stereo pair.
  const splitter=r.splitter=ac.createChannelSplitter(2)
  bus.connect(splitter)
  r.waveform=new Float32Array(512)
  r.analysers=[0,1].map(channel=>{
    const meter=ac.createAnalyser()
    meter.fftSize=r.waveform.length
    splitter.connect(meter,channel)
    return meter
  })
  const pending=[ac.resume()]
  if(log.capture.enabled){
    demand(ac.audioWorklet,'此环境无法回采，请在受信本机环境中验证')
    pending.push(ac.audioWorklet.addModule(new URL('./meter.js',import.meta.url)))
  }
  pending.push(prepareBatch([...units],4,([url,c])=>decodeUnit(r,c,'audio',async()=>{
    const response=await fetch(url,{signal,mode:'same-origin',redirect:'error'})
    demand(response.ok,'无法读取音轨，请检查素材版本')
    const bytes=await response.arrayBuffer()
    signal.throwIfAborted()
    const buf=await ac.decodeAudioData(bytes)
    signal.throwIfAborted()
    demand(buf.length&&buf.sampleRate===HZ,'音轨解码失败')
    r.buffers.set(url,buf)
  }),signal))
  await Promise.all(pending)
  signal.throwIfAborted()
  demand(ac.state==='running','预演时钟未启动，请手动重试')
  if(log.capture.enabled){
    const tap=r.tap=new AudioWorkletNode(ac,'scene-tap',{processorOptions:{monitor:true,batch:new URLSearchParams(location.search).get('tapBatch')==='8'?8:1},numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[2]})
    log.resources.taps++
    tap.port.onmessage=e=>captureBlock(r,e.data)
    tap.onprocessorerror=()=>r.fail(Error('软件回采中断，请重新预演'))
    // The bus, not a diagnostic callback, supplies the software destination.
    // The monitor inspects input but its output is always silent.
    log.capture.tap.parallel=true
    bus.connect(tap);tap.connect(ac.destination)
  }
  bus.connect(ac.destination)
}
function playableBuffer(r,c){
  const source=r.buffers.get(c.audioUrl)
  demand(source,'未能读取音轨')
  if(c.outSample<=source.length)return source
  // Independent WAV lengths round to the nearest millisecond in the editor.
  // A movie may legitimately have a shorter soundtrack. Never speed it up
  // or begin another iteration early to cover the silent tail.
  demand(c.kind==='video'||c.outSample-source.length<=24,'音轨长度不足，请检查播放起止点')
  event(r,'silent-tail',{id:c.id,samples:c.outSample-source.length})
  if(c.loop==='none')return source
  const key=c.audioUrl+'#padded:'+c.outSample
  if(!r.padded.has(key)){
    const padded=r.ac.createBuffer(source.numberOfChannels,c.outSample,HZ)
    for(let k=0;k<source.numberOfChannels;k++)padded.copyToChannel(source.getChannelData(k),k)
    r.padded.set(key,padded)
  }
  return r.padded.get(key)
}
function scheduleSource(r,c,buffer,from,origin,ended){
  const {ac,log}=r
  if(sourceAt(c,Math.max(c.startSample,from))>=buffer.length)return null
  const node=ac.createBufferSource(),gain=ac.createGain(),fader=ac.createGain()
  const link={node,gain,fader,c}
  r.nodes.push(link);log.resources.sources++
  node.buffer=buffer
  if(c.loop!=='none'){
    node.loop=true;node.loopStart=c.inSample/HZ;node.loopEnd=c.outSample/HZ
  }
  const start=Math.max(c.startSample,from),at=origin+start-from,offset=sourceAt(c,start)
  node.connect(gain);gain.connect(fader);fader.connect(r.bus)
  fader.gain.value=c.level??1
  automate(gain.gain,c,start-c.startSample,at/HZ)
  node.onended=()=>{
    event(r,'audio-ended',{id:c.id})
    if(ended)ended(link)
  }
  node.start(at/HZ,offset/HZ)
  if(Number.isFinite(c.end))node.stop((origin+c.end-from)/HZ)
  event(r,'schedule',{id:c.id,at,offset,start,end:Number.isFinite(c.end)?c.end:null})
  return link
}
function schedule(r){
  const {ac,model,from,log}=r
  const sources=model.cues.filter(c=>c.audioUrl&&c.end>from).map(c=>[c,playableBuffer(r,c)])
  const origin=r.origin=Math.ceil(ac.currentTime*HZ/128)*128+3072
  const remaining=model.length-from
  const room=Math.max(0,120*HZ-log.capture.frames)
  r.segment={run:r.serial,origin,startFrame:log.capture.frames,positionSample:from,frames:0,
    limit:origin+Math.min(room,remaining),capped:room<remaining}
  log.segments.push(r.segment)
  for(const [c,buffer] of sources)scheduleSource(r,c,buffer,from,origin)
  demand(ac.currentTime*HZ<origin,'媒体调度未能及时完成，请减少同时预演的素材后重试')
}
async function prepareVisual(r,c){
  const {signal,log}=r
  const v=c.kind==='image'?new Image():document.createElement('video')
  const src={el:v,c,running:false,final:false}
  r.media.set(c.id,src);log.resources.media++
  if(c.kind==='image'){
    v.src=c.url
    await v.decode()
    signal.throwIfAborted()
    demand(v.naturalWidth&&v.naturalHeight,'图片解码失败')
    return
  }
  v.muted=true;v.defaultMuted=true;v.volume=0;v.playsInline=true;v.preload='auto'
  const meta=waitFor(v,'loadedmetadata',signal)
  v.src=c.url
  await meta
  signal.throwIfAborted()
  demand(v.videoWidth&&v.videoHeight&&Number.isFinite(v.duration)&&c.outSample/HZ<=v.duration+.001,'视频长度或画幅不符，请检查素材版本')
  await still(v,sourcePosition(c,r.from),signal)
  signal.throwIfAborted()
  v.onerror=()=>r.fail(Error('视频读取中断，请重新预演'))
}
function clock(r){
  return clamp(Math.round(r.ac.currentTime*HZ)-r.origin+r.from,r.from,r.model.length)
}
function watchFrame(r,m){
  const {el:v,c}=m
  function frame(now,data){
    if(r.signal.aborted||!m.running)return
    const p=clock(r),target=sourcePosition(c,p)
    m.lastFrame=data.mediaTime
    if(r.show)r.show.callbacks++
    const driftMs=(data.mediaTime-target)*1000
    // rVFC runs before rAF. At a loop boundary it can still report the
    // previous cycle's frame. Log it, but do not publish an out-of-range frame.
    const accepted=present(c,p)&&!v.seeking&&data.mediaTime*HZ<c.outSample&&Math.abs(driftMs)<130
    if(accepted)m.lastAccepted=data.mediaTime
    if(accepted&&m.surface){
      m.surface.drawImage(v,0,0,m.surface.canvas.width,m.surface.canvas.height)
      m.paintEpoch++
    }
    if((r.log.capture.enabled||clockTrace)&&r.log.frames.length<18000){
      r.log.frames.push({run:r.serial,id:c.id,wall:now,positionSample:p,
        target,media:data.mediaTime,driftMs,presented:data.presentedFrames,
        muted:v.muted,seeking:v.seeking,accepted})
    }
    m.callback=v.requestVideoFrameCallback(frame)
  }
  if(v.requestVideoFrameCallback){
    if(c.loop!=='none'||c.outSample/HZ<v.duration-.001){
      // Only trimmed/looping media needs a staging surface for asynchronous seeks.
      const off=document.createElement('canvas')
      const scale=Math.min(1,r.width/v.videoWidth,r.height/v.videoHeight)
      off.width=Math.max(1,Math.round(v.videoWidth*scale))
      off.height=Math.max(1,Math.round(v.videoHeight*scale))
      m.surface=off.getContext('2d',{alpha:false})
      m.surface.drawImage(v,0,0,off.width,off.height)
      m.paintEpoch=(m.paintEpoch||0)+1
    }
    m.callback=v.requestVideoFrameCallback(frame)
  }
}
function freeze(r,m,retainSurface=false){
  const {el:v,c}=m
  if(m.running){
    m.running=false
    if(m.callback)v.cancelVideoFrameCallback(m.callback)
    v.pause()
    if(!retainSurface)m.surface=null
    event(r,'video-paused',{id:c.id})
  }
}
function follow(r,m,p){
  const {el:v,c}=m
  if(!present(c,p)){
    freeze(r,m)
    if(!m.final&&held(c,p)){
      m.final=true
      v.currentTime=sourcePosition(c,p)
      event(r,'hold',{id:c.id})
    }
    return
  }
  if(!m.running){
    m.running=true
    event(r,'video-play',{id:c.id})
    watchFrame(r,m)
    v.play().catch(()=>{if(m.running)r.fail(Error('浏览器未能播放视频，请手动重试'))})
  }
  if(v.seeking)return
  const target=sourcePosition(c,p),lag=target-v.currentTime
  const cycle=c.loop==='none'?0:Math.floor((p-c.startSample)/c.span)
  const wrap=m.cycle!==undefined&&m.cycle!==cycle
  m.cycle=cycle
  if(wrap||Math.abs(lag)>.13||v.ended&&c.loop!=='none'){
    v.currentTime=target
    if(v.paused)v.play().catch(()=>{if(m.running)r.fail(Error('无法继续播放视频'))})
    event(r,'resync',{id:c.id,driftMs:-lag*1000})
  }else{
    // A small rate correction avoids seeking on ordinary frame quantization.
    const rate=Math.abs(lag)<.022?1:clamp(1+lag*.7,.94,1.06)
    if(Math.abs(v.playbackRate-rate)>.003)v.playbackRate=rate
  }
}
function paint(r,p,context){
  const {width:w,height:h}=context.canvas
  context.fillStyle='#000'
  context.fillRect(0,0,w,h)
  for(let i=r.model.visuals.length-1;i>=0;i--){
    const c=r.model.visuals[i]
    if(c.suppressed||!visible(c,p))continue
    drawVisual(context,r.media.get(c.id))
  }
}
function drawVisual(context,m){
    const {width:w,height:h}=context.canvas, el=m?.el
    if(!el)return
    const sw=el.videoWidth||el.naturalWidth,sh=el.videoHeight||el.naturalHeight
    const k=Math.min(w/sw,h/sh)
    context.drawImage(m.surface?.canvas||el,(w-sw*k)/2,(h-sh*k)/2,sw*k,sh*k)
}


// Reuse a composition only if we can name its exact inputs. A direct, live
// video element may advance between callbacks and must always be read anew.
// Staged decoders write only on an accepted frame. An item may keep its ID
// across repeat visits, so identity, layer order and visit all matter.
function layerPaint(item){
  if(item.c.kind!=='video'||item.frozen||item.done)return 0
  return item.m.surface?item.m.paintEpoch:NaN
}
function samePaint(record,layers,visit){
  if(record.visit!==visit||record.layers?.length!==layers.length)return false
  for(let i=0;i<layers.length;i++){
    if(record.layers[i]!==layers[i]||record.epochs[i]!==layerPaint(layers[i]))return false
  }
  return true
}
function rememberPaint(record,layers,visit){
  record.visit=visit
  record.layers=layers
  const epochs=record.epochs??=[]
  epochs.length=layers.length
  for(let i=0;i<layers.length;i++)epochs[i]=layerPaint(layers[i])
}

async function release(r){
  if(!r||r.signal.aborted)return
  r.abort.abort()
  clearTimeout(r.timeout)
  cancelAnimationFrame(r.raf)
  const {ac,log}=r
  clearInterval(r.sampleClock)
  if(ac){
    ac.onstatechange=null
    r.fence=Math.round(ac.currentTime*HZ)
    if(r.bus)r.bus.gain.value=0
  }
  for(const {node,gain,fader} of r.nodes){
    node.onended=null
    try{node.stop()}catch{}
    node.disconnect();gain.disconnect();fader.disconnect();log.resources.sources--
  }
  r.nodes.length=0;r.buffers.clear();r.padded.clear()
  if(r.show){
    // Compiled show cues and carried items also retain decoded audio.
    for(const cue of r.model.cues)delete cue.buffer
    r.show.entries.clear()
    r.show.drawn=null;r.show.paint=null
    r.show.mirrors?.clear()
  }
  for(const m of r.media.values()){
    if(m.shared)continue
    const v=m.el
    if(m.c.kind==='video'){
      freeze(r,m);v.onerror=null;v.pause();v.removeAttribute('src');v.load()
    }else v.removeAttribute('src')
    log.resources.media--
  }
  r.media.clear()
  event(r,'detached')
  // All sources are silent now. Only diagnostics may need to drain messages.
  if(r.tap){
    const s=r.segment
    if(s&&ac.state==='running'&&s.origin+s.frames<Math.min(r.fence,s.limit)){
      await new Promise(resolve=>{
        const deadline=setTimeout(resolve,125)
        r.flush=()=>{clearTimeout(deadline);resolve()}
      })
    }
    if(s&&s.origin+s.frames<Math.min(r.fence,s.limit)){
      const frames=Math.min(r.fence,s.limit)-s.origin-s.frames
      log.capture.tap.incomplete+=frames
      event(r,'capture-incomplete',{frames,context:ac.state,packet:r.lastPacket?.seq,cause:'unobserved-tail'})
    }
    sealArchive(r)
    r.tap.onprocessorerror=null;r.tap.port.close();r.tap.disconnect();log.resources.taps--
  }
  r.bus?.disconnect();r.splitter?.disconnect()
  if(ac){
    try{await ac.close();log.resources.contexts--}
    catch{event(r,'close-failed')}
  }
  event(r,'released')
}

export function createPlayer(canvas,onState=()=>{},layers=null){
  const ctx=canvas.getContext('2d',{alpha:false})
  const capture=new URLSearchParams(location.search).get('capture')==='1'
  let projection=null,outputRevision=0,layerRevision=0,mirrorRevision=0
  let overlay=null
  function sceneLayer(sh){
    if(!layers)return false
    // The manually projected interaction always takes precedence over a scene decoration.
    if(projection&&overlay)layers.drop()
    const next=projection?null:layers.frame(sh.index,position/MS)
    if(next===overlay)return false
    if(overlay?.target!==next?.target)layerRevision++
    overlay=next
    return true
  }
  // One clean Program image, and only while it carries a decoration. A
  // video element can already point at a newer decoded frame when paused.
  // Toggling an extension must not sample it or replay a projected card.
  function releaseBase(sh){
    if(sh.plate){sh.plate.canvas.width=0;sh.plate.canvas.height=0}
    sh.plate=null
  }
  function preserveBase(sh){
    if(sh.plateMissing)return
    try{
      if(!sh.plate){
        const copy=document.createElement('canvas')
        copy.width=canvas.width;copy.height=canvas.height
        sh.plate=copy.getContext('2d',{alpha:false})
      }
      sh.plate.drawImage(canvas,0,0)
    }catch{
      // If optional storage is unavailable, fall back to the ordinary
      // source redraw rather than overwriting a card with a stale image.
      releaseBase(sh);sh.plateMissing=true
    }
  }
  function revisitBase(sh){
    // Without a saved plate the existing canvas is already undecorated,
    // unless the underlying graphics context failed to allocate one.
    if(layers&&!sh.plate)preserveBase(sh)
    if(sh.plate){
      outputRevision++
      try{ctx.drawImage(sh.plate.canvas,0,0);return}
      catch{releaseBase(sh);sh.plateMissing=true}
    }
    blank()
    for(const item of sh.drawn)drawVisual(ctx,item.m)
  }
  function drawOverlay(){
    if(!overlay)return
    try{ctx.drawImage(overlay.image,0,0,canvas.width,canvas.height)}
    catch{layers.outputFailed(overlay.target);overlay=null;layerRevision++}
  }
  function composeTrack(sh,mirror,track,layers){
    const own=layers.filter(item=>item.c.trackId===track)
    if(samePaint(mirror,own,sh.serial))return
    const {cx,canvas:to}=mirror
    cx.fillStyle='#000';cx.fillRect(0,0,to.width,to.height)
    // Draw this track directly. Program can already include a moderated layer
    // when the first assignment arrives (including while paused).
    for(const item of own)drawVisual(cx,item.m)
    rememberPaint(mirror,own,sh.serial)
    mirror.revision=++mirrorRevision
  }
  let model=null,job=null,volume=1,disposed=false,serial=0,log=report(capture)
  let state='stopped',position=0,message='',levels=[0,0]
  const relief=programOutput(canvas,()=>job,changed=>{
    // Invalidate outstanding encodes only on a cut, not every video frame.
    if(changed)layerRevision++
    outputRevision++;job?.show?.mirrors?.clear()
  })
  let cleanup=Promise.resolve(),armedClock
  // The Live execution window owns the user's audio activation. Hold the
  // actual 48 kHz context until GO, without creating any sources or cues.
  function armAudio(clock){
    demand(!disposed&&!job&&!armedClock&&clock.state==='running'&&clock.sampleRate===HZ,'音频未就绪，请重新启用')
    armedClock=clock
  }
  function view(){
    if(job?.show&&state!=='loading'){
      const sh=job.show
      return {state,clockGap:sh.clockGap||0,position:position/MS,showPosition:sh.sample/MS,index:sh.index,serial:sh.serial,
        active:[...sh.active],held:[...sh.held],pausedClips:[...sh.local],completed:[...sh.completed],faded:[...sh.faded],
        level:Math.max(...levels),levels:[...levels],...(message?{message}:{})}
    }
    const show=model&&['playing','paused','ended'].includes(state)
    return {state,position:position/MS,active:show?model.cues.filter(c=>!c.suppressed&&present(c,position)).map(c=>c.id):[],
      held:show?model.visuals.filter(c=>!c.suppressed&&held(c,position)).map(c=>c.id):[],level:Math.max(...levels),levels:[...levels],...(message?{message}:{})}
  }
  function emit(next,error=''){
    state=next;message=error
    if(next!=='playing')levels=[0,0]
    try{onState(view())}catch(e){console.error('预演状态回调异常',e)}
  }
  function blank(){
    outputRevision++
    ctx.fillStyle='#000';ctx.fillRect(0,0,canvas.width,canvas.height)
  }
  function retire(){
    const old=job;job=null
    if(old?.show&&layers){releaseBase(old.show);layers.drop();overlay=null;layerRevision++;outputRevision++}
    if(old?.show&&projection){projection=null;layerRevision++;outputRevision++}
    if(old)cleanup=Promise.all([cleanup,release(old)]).then(()=>{})
    return cleanup
  }
  function stop(){
    relief.dispose()
    ++serial
    const done=retire()
    model=null;position=0;blank();emit('stopped')
    return done
  }
  async function pause(){
    if(job?.show)return pauseShow(job)
    if(!job||!job.play)return
    const r=job
    if(state==='playing')position=clock(r)
    ++serial
    event(r,'pause',{positionSample:position})
    const done=retire()
    emit('paused')
    await done
  }
  function fail(r,error){
    if(r!==job)return
    event(r,'error')
    retire();blank()
    emit('error',error instanceof Error&&!(error instanceof DOMException)&&/[\u4e00-\u9fff]/.test(error.message)
      ?error.message:'媒体加载或解码失败，请检查格式后重试')
  }
  async function finish(r){
    // Settle the actual final frame before detaching native video decoders.
    cancelAnimationFrame(r.raf)
    const p=Math.max(0,r.model.length-1)
    r.timeout=setTimeout(()=>fail(r,Error('末帧读取超时，请重新预演')),8000)
    try{
      const final=[]
      for(const m of r.media.values())if(m.c.kind==='video'){
        freeze(r,m)
        if(visible(m.c,p))final.push(still(m.el,sourcePosition(m.c,p),r.signal))
      }
      await Promise.all(final)
      if(r!==job)return
      paint(r,p,ctx)
      event(r,'ended',{positionSample:position})
      await retire()
      if(serial===r.serial)emit('ended')
    }catch(e){fail(r,e)}
  }
  function readLevels(r){
    levels=r.analysers.map((meter,channel)=>{
      meter.getFloatTimeDomainData(r.waveform)
      let peak=0
      for(const value of r.waveform)peak=Math.max(peak,Math.abs(value))
      const peakLog=r.show?.peakLog
      if(peakLog&&peak>peakLog[channel].level){
        peakLog[channel].level=peak
        peakLog[channel].position=r.show.sample/MS
      }
      return peak
    })
  }
  function tick(r){
    if(r!==job)return
    try{
      if(r.ac.currentTime*HZ<r.origin){r.raf=requestAnimationFrame(()=>tick(r));return}
      const p=position=clock(r)
      if(p>=r.model.length){finish(r);return}
      for(const m of r.media.values())if(m.c.kind==='video')follow(r,m,p)
      paint(r,p,ctx)
      readLevels(r)
      if(r!==job)return
      r.raf=requestAnimationFrame(()=>tick(r))
      emit('playing')
    }catch(e){fail(r,e)}
  }
  async function run(plan,ms,play){
    if(disposed)return
    const ticket=++serial
    const old=retire()
    if(plan!==null){
      log=report(capture)
      try{model=compile(plan)}
      catch(error){model=null;position=0;blank();emit('error',error.message);return}
    }
    if(!model)return
    position=Math.min(model.length,time(ms))
    if(play&&position>=model.length)play=false
    const abort=new AbortController()
    const r=job={model,log,abort,signal:abort.signal,serial:ticket,from:position,play,
      width:canvas.width,height:canvas.height,padded:new Map(),buffers:new Map(),media:new Map(),nodes:[],fail:e=>fail(r,e)}
    event(r,play?'play':'cue',{positionSample:position})
    r.timeout=setTimeout(()=>fail(r,Error('媒体准备超时，请检查素材后重试')),20000)
    emit('loading')
    if(job!==r)return
    try{
      // Keep resume() on the initiating user gesture, even when a previous
      // worklet still has diagnostic messages to flush.
      if(play){r.ac=new AudioContext({sampleRate:HZ});log.resources.contexts++}
      const p=Math.min(position,model.length-1)
      r.from=play?position:p
      const visuals=model.visuals.filter(c=>visible(c,p)||play&&c.startSample>p)
      await Promise.all([old,play?prepareAudio(r,volume):null,prepareVisuals(r,visualGroups(visuals))])
      if(job!==r)return
      clearTimeout(r.timeout)
      paint(r,p,ctx)
      if(!play){
        event(r,'still',{positionSample:position})
        await retire()
        if(ticket===serial)emit('paused')
        return
      }
      schedule(r)
      r.ac.onstatechange=()=>{
        if(r===job&&r.ac.state!=='running')fail(r,Error('预演时钟中断，请手动重试'))
      }
      tick(r)
    }catch(e){fail(r,e)}
  }
  // An entire rehearsal uses the same bus, native video elements and sample
  // counter as the single-scene player. Only the set of scheduled clips changes.
  function preparation(){
    const load=job?.loading
    if(!load)return null
    const next=load.failed||load.active.values().next().value
    return {done:load.done,total:load.total,kind:next?.kind,id:next?.id}
  }
  async function prepareShow(plans,describeCue=()=>null){
    if(disposed)return false
    const ticket=++serial,old=retire()
    log=report(capture);log.clock=[];position=0;blank()
    let compiled
    try{
      demand(Array.isArray(plans)&&plans.length,'没有可排练的场景')
      compiled=plans.map(p=>compile(p,true))
      const cues=compiled.flatMap(p=>p.cues)
      demand(new Set(cues.map(c=>c.id)).size===cues.length,'排练计划包含重复的模块')
      model={cues,visuals:compiled.flatMap(p=>p.visuals),length:Infinity}
    }catch(err){model=null;emit('error',err.message);return false}
    const abort=new AbortController()
    const show={plans:compiled,index:-1,sample:0,serial:0,active:[],held:[],local:[],
      completed:new Set(),faded:new Set(),entries:new Map(),callbacks:0,paused:false,ready:false}
    const r=job={model,show,log,abort,signal:abort.signal,serial:ticket,from:0,play:true,
      width:canvas.width,height:canvas.height,padded:new Map(),buffers:new Map(),media:new Map(),
      nodes:[],fail:e=>fail(r,e)}
    event(r,'prepare-show')
    emit('loading')
    if(r!==job)return false
    try{
      const visuals=visualGroups(model.visuals),audio=audioUnits(r)
      r.loading={total:visuals.length+audio.size,done:0,active:new Set()}
      r.timeout=setTimeout(()=>{
        const current=preparation()
        const hint=current?.id&&describeCue(current.id,current.kind)
        fail(r,Error('排练素材准备超时'+(hint?' · 仍在读取 '+hint:'')+'，请检查媒体后重试'))
      },45000)
      r.ac=armedClock||new AudioContext({sampleRate:HZ})
      armedClock=null;log.resources.contexts++
      await Promise.all([old,prepareAudio(r,volume,audio),prepareVisuals(r,visuals)])
      if(job!==r)return false
      clearTimeout(r.timeout)
      for(const c of model.cues)if(c.audioUrl){
        try{c.buffer=playableBuffer(r,c)}
        catch(error){r.loading.failed={id:c.id,kind:'audio'};throw error}
      }
      // Count shared decoded PCM only once. Browser/driver overhead, video
      // decode queues and transient compressed files are separate and unknown.
      show.decodedBytes=0
      for(const group of [r.buffers,r.padded])for(const buffer of group.values()){
        show.decodedBytes+=buffer.length*buffer.numberOfChannels*Float32Array.BYTES_PER_ELEMENT
      }
      show.peakLog=[{level:-1},{level:-1}]
      r.loading=null
      r.ac.onstatechange=()=>{
        if(r===job&&!show.paused&&r.ac.state!=='running')fail(r,Error('排练时钟中断，请停止并重新准备'))
      }
      event(r,'show-ready',{scenes:compiled.length})
      show.ready=true
      emit('paused')
      return true
    }catch(err){
      const item=r.loading?.failed
      const detail=item&&describeCue(item.id,item.kind)
      if(detail){
        const reason=err instanceof Error&&!(err instanceof DOMException)&&/[一-龥]/.test(err.message)?err.message:'媒体解码失败，请检查格式'
        err=Error(detail+' · '+reason)
      }
      fail(r,err);return false
    }
  }
  function monitorShow(r){
    if(r!==job)return
    const {show:sh,log}=r
    const sample=sh.paused?sh.sample:Math.max(sh.resumeFrom||0,clock(r))
    const row={wall:performance.now(),sample,index:sh.index,serial:sh.serial,position:Math.max(0,sample-sh.start)/MS,
      state,context:r.ac.state,callbacks:sh.callbacks,resources:{...log.resources},levels:[...levels]}
    const anchor=sh.clockAnchor
    if(sh.paused||!anchor){
      sh.clockAnchor=sh.paused?null:row
      sh.clockGap=0;sh.clockWindow=null
    }else{
      const elapsed=row.wall-anchor.wall
      if(elapsed>=4000){
        const gap=Math.round(elapsed-(row.sample-anchor.sample)/MS)
        sh.clockGap=gap;sh.clockWindow=Math.round(elapsed)
        if(Math.abs(gap)>250)event(r,'audio-clock-gap',{gap,elapsed})
        sh.clockAnchor=row
      }
    }
    if(log.clock.length>=7200)log.clock.shift()
    log.clock.push(row)
  }
  function unlink(r,link){
    const i=r.nodes.indexOf(link)
    if(i<0)return
    link.node.onended=null;link.node.disconnect();link.gain.disconnect();link.fader.disconnect()
    r.nodes.splice(i,1);r.log.resources.sources--
  }
  function haltSource(r,item,at){
    const src=item.source
    if(!src)return
    item.source=null
    const future=at>clock(r)&&item.c.startSample<at
    src.node.onended=()=>unlink(r,src)
    src.node.stop(future?(r.origin+at)/HZ:0)
    if(!future)unlink(r,src)
  }
  function activateSound(r,item,from){
    const c=item.c
    if(!c.buffer){
      item.audioDone=true
      return
    }
    item.audioDone=false
    item.source=scheduleSource(r,c,c.buffer,from,r.origin+from,src=>{
      unlink(r,src)
      if(item.source!==src)return
      item.source=null;item.audioDone=true
    })
    if(!item.source)item.audioDone=true
    else if(item.fadeEnd)fadeSource(r,item,from)
  }
  // Automation is visit-local. Keep the clip envelope, transport, and the
  // original buffer source intact when a Cue changes a running fader.
  function fadeSource(r,item,at){
    const {source,fadeStart,fadeEnd,fadeLevel}=item
    const gain=source.fader.gain,start=(r.origin+at)/HZ,end=(r.origin+fadeEnd)/HZ
    gain.cancelScheduledValues(start)
    gain.setValueAtTime(fadeLevel*(fadeEnd-at)/(fadeEnd-fadeStart),start)
    gain.linearRampToValueAtTime(0,end)
    source.node.stop(end)
  }
  function cueAudio(id,value,fade){
    const r=job,sh=r?.show,item=sh?.entries.get(id)
    if(!sh?.ready||sh.pending||sh.paused||!item?.source||item.carried||item.done||
        item.local!==null||item.fadeEnd||item.c.kind!=='audio')return false
    if(fade?(!Number.isInteger(value)||value<1||value>60000):(!Number.isFinite(value)||value<0||value>2))return false
    // Audio starts at a buffer boundary just ahead of the rendered frame.
    // Only a source already fired by the conductor may receive another Cue
    // in that interval. Never pre-empt a future automatic track start.
    const now=Math.max(clock(r),sh.resumeFrom||0)
    const at=item.c.manual?Math.max(now,item.c.startSample):now
    if(!present(item.c,at)||at<item.resumeAt)return false
    try{
      const gain=item.source.fader.gain
      if(fade){
        item.fadeStart=at;item.fadeEnd=Math.min(item.c.end,at+time(value))
        item.fadeLevel=at>now?(item.c.level??1):gain.value
        fadeSource(r,item,at)
        event(r,'cue-fade',{id,at,end:item.fadeEnd})
      }else{
        item.c.level=item.c.suppressed?0:value
        if(at>now)gain.setValueAtTime(item.c.level,(r.origin+at)/HZ)
        else gain.setTargetAtTime(item.c.level,(r.origin+at)/HZ,.004)
        event(r,'cue-level',{id,at,level:item.c.level})
      }
      return true
    }catch(e){fail(r,e);return false}
  }
  function insertShowClip(r,base,start,from=0,local=null,primed=false){
    const sh=r.show,c={...base,startSample:start,end:base.loop==='scene'?Infinity:start+base.durationSamples}
    const m=r.media.get(c.id)
    const item={c,m,serial:sh.serial,local:null,videoDone:c.kind!=='video',order:base.order}
    if(m){
      m.c=c;m.lastFrame=null;m.lastAccepted=null;m.final=false;m.cycle=undefined
      if(!primed&&c.kind==='video'&&Math.abs(m.el.currentTime-c.inSample/HZ)>.0001)m.el.currentTime=c.inSample/HZ
    }
    sh.entries.set(c.id,item)
    item.local=local
    if(local!==null||from>=c.end)item.audioDone=true
    else activateSound(r,item,from)
  }
  function removeShowClip(r,item,at){
    haltSource(r,item,at)
    if(item.m&&item.c.kind==='video'){
      freeze(r,item.m)
      item.m.surface=null
    }
    r.show.entries.delete(item.c.id)
    // A re-entered scene reuses its decoder. Seek the detached, silent element
    // while it is off stage. A carried frame only reaches here after takeover.
    if(item.c.kind==='video'&&!item.finalizing&&!r.signal.aborted){
      const v=item.m.el,home=item.c.inSample/HZ
      if(Math.abs(v.currentTime-home)>.0001){
        v.currentTime=home
        event(r,'return-to-in',{id:item.c.id,media:home})
      }
    }
  }
  function exitShowClip(r,item,choice,at,restarting){
    const {c,m}=item
    const action=typeof choice==='string'?choice:choice?.action
    if(!restarting&&!item.carried&&item.local===null&&c.startSample<at){
      if(c.kind==='audio'&&at<c.end&&item.source){
        if(action==='continue'||action==='fade'&&item.fadeEnd){
          item.carried=true;event(r,'carry',{id:c.id,at});return
        }
        if(action==='fade'&&Number.isFinite(choice.durationMs)&&choice.durationMs>0){
          const end=Math.min(c.end,at+time(choice.durationMs))
          item.carried=true;item.fadeStart=at;item.fadeEnd=end;item.fadeLevel=c.level??1
          fadeSource(r,item,at)
          event(r,'fade',{id:c.id,at,end});return
        }
      }
      if(m&&action==='hold'&&!item.replaced&&!c.suppressed){
        haltSource(r,item,at)
        if(c.kind==='video')freeze(r,m)
        item.carried=true;item.frozen=true;event(r,'carry-frame',{id:c.id,at});return
      }
    }
    removeShowClip(r,item,at)
  }
  // Leave a short audio render-quantum margin. Both outgoing and incoming
  // nodes target the same sample. No UI callback runs inside enter().
  const boundary=r=>Math.max(0,Math.ceil(r.ac.currentTime*HZ/128)*128+1024-r.origin)
  function checkpoint(){
    const sh=job?.show
    if(!sh?.ready||sh.index<0||sh.pending)return null
    const shifts=[],frame=sh.sample-sh.start
    if(frame<0)return null
    for(const item of sh.entries.values()){
      if(item.carried||item.resumeAt>sh.sample)return null
      const base=sh.plans[sh.index].cues[item.order]
      const delay=item.c.startSample-sh.start-base.startSample
      if(item.local>sh.sample)return null
      if(delay||item.local!==null)shifts.push([item.order,delay,item.local===null?-1:item.local-sh.start])
    }
    for(const [i,base] of sh.plans[sh.index].cues.entries()){
      if(!sh.entries.has(base.id))shifts.push([i,-1,-1])
    }
    return [frame,sh.sample,shifts]
  }
  // Decode the target before establishing the new audio origin. No audible
  // preroll, no action replay, and no flash of the first frame on Program.
  async function prime(index,[frame,total,rows],ms){
    const r=job,sh=r?.show,plan=sh?.plans[index]
    demand(sh?.ready&&sh.index<0&&plan&&sample(frame)&&sample(total)&&total>=frame)
    const shifts=new Map(rows.map(([i,delay,local])=>[i,{delay,local}]))
    const offset=ms==null?frame:time(ms)
    // The host re-reads the sealed cursor before priming. Never schedule a
    // paused frame from the future or a cut that the director did not re-arm.
    demand(ms==null||sample(ms))
    let latest=frame
    for(const [i,c] of plan.cues.entries()){
      const adj=shifts.get(i)
      if(adj?.delay===-1)continue
      if(adj)demand(adj.delay<=offset&&adj.local<=offset)
      latest=Math.max(latest,c.end+(adj?.delay||0)-1)
    }
    demand(offset<=latest&&total-frame+offset<=86400*HZ)
    const seek=async (base,i)=>{
      demand(!base.manual)
      if(base.kind!=='video')return
      const adj=shifts.get(i),at=adj?.local>=0?adj.local:offset
      if(adj?.delay===-1)return
      const sampleAt=at-(adj?.delay||0)
      if(sampleAt<base.startSample)return
      const m=r.media.get(base.id)
      await still(m.el,sourcePosition(base,sampleAt),r.signal)
    }
    const timeout=setTimeout(()=>fail(r,Error('恢复定位超时，请检查媒体')),15000)
    try{
      await Promise.all(plan.cues.map(seek))
      demand(r===job&&!r.signal.aborted)
      sh.prime={index,offset,total:total-frame+offset,shifts}
    }finally{clearTimeout(timeout)}
  }
  function enter(index,exitChoices={}){
    const r=job,sh=r?.show
    if(!sh?.ready||sh.paused||sh.pending||!Number.isInteger(index)||!sh.plans[index])return false
    try{
      const saved=sh.prime
      sh.prime=null
      if(saved)demand(sh.index<0&&saved.index===index)
      if(sh.index<0){
        r.origin=Math.ceil(r.ac.currentTime*HZ/128)*128+1024
        r.segment={run:r.serial,origin:r.origin,startFrame:0,positionSample:0,frames:0,limit:r.origin+120*HZ,capped:true}
        if(saved){
          r.origin-=saved.total
          r.segment.positionSample=saved.total
          sh.resumeFrom=saved.total
        }
        r.log.segments.push(r.segment)
        r.sampleClock=setInterval(()=>monitorShow(r),1000)
      }
      const at=boundary(r),incoming=sh.plans[index]
      const repeats=new Set(incoming.cues.map(c=>c.id))
      const choices=exitChoices instanceof Map?exitChoices:new Map(Object.entries(exitChoices||{}))
      for(const item of [...sh.entries.values()])exitShowClip(r,item,choices.get(item.c.id),at,repeats.has(item.c.id))
      sh.start=at-(saved?.offset||0);sh.index=index;sh.serial++;sh.pending=true
      sh.completed.clear();sh.faded.clear();sh.active=[];sh.held=[];sh.local=[]
      for(const [i,base] of incoming.cues.entries())if(!base.manual){
        const adj=saved?.shifts.get(i)
        if(adj?.delay===-1)continue
        insertShowClip(r,base,sh.start+base.startSample+(adj?.delay||0),
          saved?at:0,adj?.local>=0?sh.start+adj.local:null,!!saved)
      }
      if(saved)event(r,'restored',{index,at,offset:saved.offset})
      event(r,'enter',{index,serial:sh.serial,at})
      cancelAnimationFrame(r.raf)
      r.raf=requestAnimationFrame(()=>tickShow(r))
      return true
    }catch(e){fail(r,e);return false}
  }
  function commandClip(id,action){
    const r=job,sh=r?.show
    if(!sh?.ready||sh.paused||sh.index<0)return false
    // Scene-start actions can target a scheduled source before the first
    // animation frame. Keep later clip controls tied to an active visit.
    if(sh.pending&&action!=='fire'&&action!=='cut')return false
    const p=Math.max(clock(r),sh.resumeFrom||0),item=sh.entries.get(id),c=item?.c
    try{
      if(action==='fire'){
        const base=sh.plans[sh.index].cues.find(c=>c.id===id&&c.manual)
        if(!base||item||sh.completed.has(id))return false
        const at=sh.pending&&r.ac.currentTime*HZ+128<r.origin+sh.start?sh.start:boundary(r)
        insertShowClip(r,base,at)
        event(r,'fire',{id,at})
        return true
      }
      if(!item)return false
      if(action==='cut'){
        removeShowClip(r,item,p)
        event(r,'cut',{id,at:p})
        return true
      }
      if(item.carried||item.done||item.finalizing)return false
      if(action==='pause'){
        if(item.local!==null||!present(c,p)||p>=item.fadeEnd)return false
        item.local=p
        haltSource(r,item,p)
        if(c.kind==='video')freeze(r,item.m)
        event(r,'pause-clip',{id,at:p})
        return true
      }
      if(action==='resume'&&item.local!==null){
        const at=boundary(r),delta=at-item.local
        c.startSample+=delta;c.end+=delta;item.local=null
        if(item.fadeEnd){item.fadeStart+=delta;item.fadeEnd+=delta}
        item.resumeAt=at
        activateSound(r,item,at)
        event(r,'resume-clip',{id,at,delta})
        return true
      }
    }catch(e){fail(r,e)}
    return false
  }
  // Freeze the show's sample position, not the device clock. Suspending
  // Chromium's AudioContext mid-render can skip worklet quanta. Keep its
  // bus open, stop sources at one common boundary and record actual silence.
  function pauseShow(r){
    const sh=r.show
    if(!sh.ready||sh.paused||sh.index<0)return
    try{
      const at=Math.max(sh.sample,boundary(r))
      sh.clockAnchor=null;sh.clockGap=0;sh.clockWindow=null
      sh.paused=true
      cancelAnimationFrame(r.raf)
      for(const item of sh.entries.values()){
        if(item.source&&Math.min(item.c.end,item.fadeEnd??Infinity)>at){
          haltSource(r,item,at);item.restart=true
        }
        if(item.m?.running)freeze(r,item.m)
      }
      sh.sample=at;position=Math.max(0,at-sh.start)
      sh.quietAt=r.origin+at
      event(r,'pause-show',{at,device:sh.quietAt});emit('paused')
    }catch(e){fail(r,e)}
  }
  function resumeShow(r){
    if(relief.active())relief.restore()
    const sh=r.show
    if(!sh.paused||sh.index<0)return
    try{
      demand(r.ac.state==='running','音频时钟已中断，请停止后重新准备')
      const at=sh.sample,device=Math.max(sh.quietAt,Math.ceil(r.ac.currentTime*HZ/128)*128+1024)
      r.origin=device-at
      for(const item of sh.entries.values()){
        if(!item.restart)continue
        item.restart=false
        activateSound(r,item,at)
      }
      sh.paused=false;sh.resumeFrom=at
      event(r,'resume-show',{at,device})
      r.raf=requestAnimationFrame(()=>tickShow(r))
    }catch(e){fail(r,e)}
  }
  function completeVideo(r,item,p){
    const {m,c}=item,v=m.el
    if(item.videoDone||item.finalizing)return
    const natural=c.loop==='none'&&Math.abs(c.outSample/HZ-v.duration)<.001
    if(natural&&m.running){
      if(!v.ended){
        demand(p<c.end+HZ*2,'未收到视频结束回执，请停止并检查素材')
        return
      }
      demand(m.lastFrame!==null||v.getVideoPlaybackQuality?.().totalVideoFrames>0,'未收到视频画面回执')
      freeze(r,m);item.videoDone=true
      event(r,'video-ended',{id:c.id,at:p,media:v.currentTime,lastFrame:m.lastFrame})
      return
    }
    // Trimmed clips end at an authored out-point, not the stream's end. Wait
    // for the decoder's seeked + decoded image rather than a timer.
    // While seeking to the last in-range frame the decoder may still expose
    // a rejected frame. Keep only this clip's staging surface, not the composite.
    freeze(r,m,true)
    item.finalizing=true
    still(v,sourcePosition(c,c.end-1),r.signal).then(()=>{
      if(job!==r||r.show.entries.get(c.id)!==item||item.carried)return
      m.surface=null
      item.finalizing=false;item.videoDone=true
      event(r,'video-out',{id:c.id,at:clock(r),media:v.currentTime,lastFrame:m.lastFrame})
    }).catch(err=>{if(r.show.entries.get(c.id)===item)fail(r,err)})
  }
  function tickShow(r){
    if(r!==job||r.show.paused)return
    const sh=r.show,p=clock(r)
    r.raf=requestAnimationFrame(()=>tickShow(r))
    if(r.ac.currentTime*HZ<r.origin||p<sh.start||p<(sh.resumeFrom||0))return
    try{
      // Recompose each visit, even an empty scene or the same retained layer.
      // A previous Program composite may include an interaction that has ended.
      if(sh.pending){sh.drawn=null;releaseBase(sh);sh.plateMissing=false}
      sh.pending=false;sh.sample=p;position=p-sh.start
      const visuals=[]
      sh.active=[];sh.held=[];sh.local=[]
      for(const item of sh.entries.values()){
        const {c,m}=item
        if(p<c.startSample)continue
        if(item.frozen){visuals.push(item);continue}
        if(item.local!==null||p<item.resumeAt){
          sh.local.push(c.id)
          if(m&&!c.suppressed)visuals.push(item)
          continue
        }
        if(c.kind==='video'&&p<c.end)follow(r,m,p)
        if(p>=Math.min(c.end,item.fadeEnd??Infinity)&&!item.done){
          if(c.kind==='video')completeVideo(r,item,p)
          if(item.audioDone&&item.videoDone){
            item.done=true
            if(!item.carried){
              if(item.fadeEnd)sh.faded.add(c.id)
              sh.completed.add(c.id)
              event(r,'completed',{id:c.id,at:p,index:sh.index,serial:sh.serial})
            }else event(r,'carry-ended',{id:c.id,at:p})
          }
        }
        if(c.suppressed)continue
        if(!item.done)sh.active.push(c.id)
        if(m&&!item.replaced&&(!item.done||c.hold))visuals.push(item)
      }
      // A new stage surface takes over a retained frame once. Removing the
      // newcomer later must not bring back a stale picture.
      const latest=sh.latest??=new Map()
      latest.clear()
      for(const item of visuals)if(!item.frozen){
        const {trackId,startSample}=item.c
        if((latest.get(trackId)??-Infinity)<startSample)latest.set(trackId,startSample)
      }
      const visible=[]
      for(const item of visuals){
        if(item.frozen&&latest.size){
          event(r,'takeover',{id:item.c.id,at:p})
          removeShowClip(r,item,p)
          continue
        }
        if(item.done&&latest.get(item.c.trackId)>item.c.startSample){
          item.replaced=true
          continue
        }
        if(item.done||item.frozen)sh.held.push(item.c.id)
        visible.push(item)
      }
      visible.sort((a,b)=>b.order-a.order)
      // Held frames and idle audio-only scenes have no image changes.
      // Keep monitoring real audio and completion callbacks even when pixels are stable.
      const paint=sh.paint??={}
      const changedLayer=sceneLayer(sh)
      if(changedLayer||projection||!sh.drawn||!samePaint(paint,visible,sh.serial)){
        blank()
        for(const item of visible)drawVisual(ctx,item.m)
        if(layers){
          if(overlay||projection)preserveBase(sh)
          else releaseBase(sh)
        }
        drawOverlay()
        sh.drawn=visible
        rememberPaint(paint,visible,sh.serial)
      }
      // A changing Program overlay or a moving neighbour is not a new frame
      // on an independent still track. Each mirror owns its own pixel serial.
      if(sh.mirrors)for(const [id,mirror] of sh.mirrors){
        if(mirror.canvas.width<=1){sh.mirrors.delete(id);continue}
        composeTrack(sh,mirror,id,visible)
      }
      // Only Program receives the approved layer. Track mirrors above stay clean.
      if(projection){ctx.save();try{projection(ctx)}finally{ctx.restore()}}
      readLevels(r)
      emit('playing')
    }catch(e){fail(r,e)}
  }
  function status(){
    return {...view(),clockHz:HZ,resources:{...log.resources},drawn:job?.show?.drawn?.map(item=>item.c.id)||[]}
  }
  function diagnostics(){
    const {chunks,archive,ranges,...data}=log
    // The stack at the actual canvas draw, bottom to top. Never infer
    // composited visibility from callback timestamps or clip start alone.
    const drawn=job?.show?.drawn?.map(item=>item.c.id)||[]
    return structuredClone({...view(),clockHz:HZ,...data,drawn})
  }
  // Historical clock-addressed projection. Never treat unobserved slots as
  // captured silence. Read capture.gaps and capture-incomplete before use.
  function capturePCM(){
    const out=new Int16Array(log.capture.frames*2)
    for(const {frame,samples} of log.chunks)out.set(samples,frame*2)
    return out
  }
  // Bus edits do not recreate a source, seek the scene or reset fade automation.
  function mix(levels){
    if(!model)return
    for(const c of model.cues){
      const change=levels.get(c.id)
      if(!change||!Number.isFinite(change.level))continue
      c.suppressed=change.suppressed
      c.level=clamp(change.level,0,2)
    }
    if(job?.ac){
      for(const {c,fader} of job.nodes)
        if(!job.show?.entries.get(c.id)?.fadeEnd)fader.gain.setTargetAtTime(c.level,job.ac.currentTime,.004)
    }
  }
  function setVolume(value){
    if(!Number.isFinite(value))return
    volume=clamp(value,0,1)
    if(job?.bus)job.bus.gain.value=volume
  }
  function dispose(){
    if(disposed)return cleanup
    disposed=true;removeEventListener('pagehide',stop)
    if(armedClock){
      const pending=armedClock;armedClock=null
      cleanup=Promise.all([cleanup,pending.close().catch(()=>{})]).then(()=>{})
    }
    return stop()
  }
  addEventListener('pagehide',stop)
  return Object.freeze({play:(plan,fromMs=0)=>run(plan,fromMs,true),
    cue:(plan,ms=0)=>run(plan,ms,false),pause,stop,dispose,mix,setVolume,diagnostics,capturePCM,captureArchive:()=>copyArchive(log),
    // The relay may reuse static pixels only within a single route assignment.
    relief,curtain:()=>relief.active(),
    outputRevision(route='program'){
      if(relief.active())return outputRevision
      const sh=job?.show
      const mirror=route!=='program'&&!sh?.pending&&sh?.mirrors?.get(route)
      // Two disjoint serial spaces. A new visit forces a fresh composition.
      return mirror?.revision&&mirror.visit===sh.serial?-mirror.revision:outputRevision
    },
    layerRevision:()=>layerRevision,
    refreshDecoration(){
      if(relief.active())return
      // Redraw from the existing visit, including a paused frame. No source
      // restart, independent-track refresh, room transition or clock change.
      const sh=job?.show
      if(!layers||!sh||sh.pending||!sh.drawn||projection)return
      if(!sceneLayer(sh))return
      revisitBase(sh)
      drawOverlay()
    },
    project(draw){
      layerRevision++;outputRevision++
      const sh=job?.show
      projection=draw
      if(relief.active())return
      if(!sh||sh.pending||!sh.drawn)return
      if(state==='paused'||!draw){
       revisitBase(sh)
       sceneLayer(sh)
       drawOverlay()
       if(draw){ctx.save();try{draw(ctx)}finally{ctx.restore()}}
      }
    },
    signal(route='program'){
      if(relief.active())return relief.status.kind==='black'?'black':'video'
      const sh=job?.show
      if(sh?.pending)return 'waiting'
      const layer=route==='program'?sh?.drawn?.at(-1):sh?.drawn?.findLast(item=>item.c.trackId===route)
      if(route==='program'&&projection)return 'video'
      if(route==='program'&&overlay&&!layer)return state==='paused'?'hold':'video'
      return !layer?'black':state==='paused'||layer.frozen||layer.done?'hold':'video'
    },
    // Independent local crew outputs must not replace a registered receiver's
    // persistent track mirror, nor inherit Program-only audience overlays.
    copyCrewTrack(to,track){
      const cx=to.getContext('2d',{alpha:false}),sh=job?.show
      cx.fillStyle='#000';cx.fillRect(0,0,to.width,to.height)
      if(!sh||sh.pending||sh.index<0)return
      for(const item of sh.drawn||[])if(item.c.trackId===track)drawVisual(cx,item.m)
    },
    copyStage(to,route){
      const cx=to.getContext('2d',{alpha:false}),sh=job?.show
      if(!sh||sh.pending||sh.index<0){cx.fillStyle='#000';cx.fillRect(0,0,to.width,to.height);return}
      if(relief.active()||route==='program'){cx.drawImage(canvas,0,0,to.width,to.height);return}
      sh.mirrors??=new Map()
      if(sh.mirrors.get(route)?.canvas!==to){
        const mirror={canvas:to,cx}
        composeTrack(sh,mirror,route,sh.drawn||[])
        sh.mirrors.set(route,mirror)
      }
    },
    monitor(){
      const sh=job?.show
      if(!sh?.ready||job.signal.aborted)return null
      return {
        peak:sh.peakLog.map(x=>x.level<0?null:{...x}),
        clockWindow:sh.clockWindow??null,clockGap:sh.clockWindow?sh.clockGap:null,
        pcmBytes:sh.decodedBytes,media:log.resources.media,sources:log.resources.sources
      }
    },
    status,armAudio,prepareShow,preparation,prime,checkpoint,enter,fire:id=>commandClip(id,'fire'),cut:id=>commandClip(id,'cut'),
    cueLevel:(id,level)=>cueAudio(id,level,false),cueFade:(id,ms)=>cueAudio(id,ms,true),
    pauseClip:id=>commandClip(id,'pause'),resumeClip:id=>commandClip(id,'resume'),
    resume:()=>job?.show?resumeShow(job):state==='paused'?run(null,position/MS,true):Promise.resolve(),
    seek:ms=>job?.show?Promise.resolve(false):run(null,ms,!!job?.play)})
}

// A director may inspect a proposed score position before a fresh start.
// Isolated decoders, no running player, AudioContext, callbacks into the score,
// Program layer or reuse of a frame from a previous execution.
export async function inspectStill(plan,position,canvas,signal,offsets=[]){
  const times=new Map(offsets.map(([i,delay,local])=>[i,{delay,local}]))
  const shifted=offsets.length?{...plan,cues:plan.cues.flatMap((c,i)=>{
    const adj=times.get(i)
    if(!adj)return [c]
    if(adj.delay===-1)return []
    return [{...c,startSample:c.startSample+adj.delay,restAt:adj.local}]
  })}:plan
  const model=compile(shifted,true)
  demand(sample(position)&&!plan.cues.some(c=>c.manual),'此场需要执行事件，不能从编排推断画面')
  const at=c=>c.restAt>=0?c.restAt:position
  const layers=model.visuals.filter(c=>!c.suppressed&&visible(c,at(c))).reverse()
  const cx=canvas.getContext('2d')
  cx.fillStyle='#000'
  cx.fillRect(0,0,canvas.width,canvas.height)
  const details=[]
  for(const c of layers){
    signal.throwIfAborted()
    const el=c.kind==='image'?new Image():document.createElement('video')
    const release=()=>{
      if(c.kind==='video')el.pause()
      el.removeAttribute('src')
      if(c.kind==='video')el.load()
    }
    signal.addEventListener('abort',release,{once:true})
    try{
      let target=null
      if(c.kind==='image'){
        el.src=c.url
        await el.decode()
        demand(el.naturalWidth&&el.naturalHeight)
      }else{
        el.defaultMuted=el.muted=true;el.playsInline=true;el.volume=0;el.preload='auto'
        const ready=waitFor(el,'loadedmetadata',signal)
        el.src=c.url
        await ready
        signal.throwIfAborted()
        demand(el.videoWidth&&el.videoHeight&&Number.isFinite(el.duration)&&c.outSample/HZ<=el.duration+.001)
        target=sourcePosition(c,at(c))
        await still(el,target,signal)
      }
      signal.throwIfAborted()
      drawVisual(cx,{el})
      details.push({id:c.id,at:target===null?null:target*1000,held:held(c,at(c)),paused:c.restAt>=0})
    }finally{
      signal.removeEventListener('abort',release)
      if(!signal.aborted)release()
    }
  }
  return details.reverse()
}
