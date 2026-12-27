import {ltcReceiver} from './smpte.js'
class TimecodeInput extends AudioWorkletProcessor{
 constructor(opts){
  super()
  this.consume=ltcReceiver(sampleRate,opts.processorOptions.fps,frame=>this.port.postMessage({frame,at:currentTime}))
 }
 process(input){
  if(input[0]?.[0])this.consume(input[0][0])
  // output is left silent; the SMPTE feed never reaches any loudspeaker.
  return true
 }
}
registerProcessor('zest-ltc',TimecodeInput)
