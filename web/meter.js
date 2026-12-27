// The monitor is downstream of the mix. A broken diagnostic path must never
// prevent the bus from reaching the software destination.
class SceneTap extends AudioWorkletProcessor {
  constructor(options){
    super()
    this.batch=options?.processorOptions?.batch===8?8:1
    this.monitor=options?.processorOptions?.monitor===true
    this.count=0
    this.rendered=0
    this.callbacks=0
    this.queued=0
    this.active=0
    this.seq=0
    this.failedPosts=0
  }
  flush(){
    if(!this.count)return
    const pcm=this.pcm, frames=this.count
    this.count=0
    try{
      this.port.postMessage({base:this.base,discontinuity:this.jump,frames,pcm:pcm.buffer,
        seq:this.seq,quantumBase:this.quantumBase,quanta:this.quanta,timeFrame:this.timeFrame,
        renderBase:this.renderBase,queuedBase:this.queued,
        activeBase:this.activeBase,activeEnd:this.active,failedPosts:this.failedPosts},[pcm.buffer])
      this.queued+=frames
      this.seq++
    }catch{
      // Keep the cumulative render counters, but do not claim a sent packet.
      this.failedPosts++
    }
  }
  record(input,size,discontinuity){
    if(this.count&&(discontinuity||this.base+this.count!==currentFrame||this.count+size>this.pcm.length/2))this.flush()
    if(!this.count){
      this.pcm=new Int16Array(size*2*this.batch)
      this.base=currentFrame
      // Count process() calls independently of packet batching, clock stamps
      // and transport. currentTime is another label, not an independent device.
      this.quantumBase=this.callbacks-1
      this.quanta=0
      this.timeFrame=typeof currentTime==='number'?Math.round(currentTime*sampleRate):null
      this.jump=discontinuity
      this.renderBase=this.rendered-size
      this.activeBase=this.active
    }
    let nonzero=false
    for(let channel=0;channel<2;channel++){
      const source=input[channel]
      if(!source)continue
      for(let i=0;i<size;i++){
        const value=source[i]
        if(Math.abs(value)>1/32768)nonzero=true
        this.pcm[2*(this.count+i)+channel]=Math.max(-32768,Math.min(32767,Math.round(value*32768)))
      }
    }
    if(nonzero)this.active+=size
    this.quanta++
    this.count+=size
    if(this.count*2===this.pcm.length)this.flush()
  }
  process([input],[output]){
    const size=output[0].length
    const discontinuity=this.expected==null?0:currentFrame-this.expected
    // The production capture node is a silent observer in parallel with the
    // real bus. The original pass-through mode is retained for A/B probes.
    if(!this.monitor)for(let ch=0;ch<2;ch++)if(input[ch])output[ch].set(input[ch])
    this.expected=currentFrame+size
    this.rendered+=size
    this.callbacks++
    try{this.record(input,size,discontinuity)}
    catch{
      // A diagnostic allocation/encoding failure loses observations, never
      // the already mixed output. The next packet exposes the missing range.
      this.flush()
    }
    return true
  }
}
registerProcessor('scene-tap',SceneTap)
