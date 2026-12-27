// Forward, non-drop LTC and MTC quarter-frame receiver. Invalid/dropped data
// never extrapolates a cue. A reversed transport must re-lock from scratch.
export const rates=[24,25,30]
const two=n=>String(n).padStart(2,'0')
export function frameOf(h,m,s,f,fps){
 if(!rates.includes(fps)||![h,m,s,f].every(n=>Number.isInteger(n)&&n>=0)||h>=24||m>=60||s>=60||f>=fps)return null
 return ((h*60+m)*60+s)*fps+f
}
export function parseCode(text,fps){
 if(!/^\d{2}:\d{2}:\d{2}:\d{2}$/.test(text))return null
 return frameOf(...text.split(':').map(Number),fps)
}
export function renderCode(n,fps){
 if(n==null||!rates.includes(fps))return '––:––:––:––'
 return [Math.floor(n/(fps*3600))%24,Math.floor(n/(fps*60))%60,Math.floor(n/fps)%60,n%fps].map(two).join(':')
}
export function decodeLTC(bits,fps){
 if(bits.length!==80||bits[10]!==0||bits.slice(64).join('')!=='0011111111111101')return null
 const split=(i,tens)=>{
  let d=0,t=0
  for(let j=0;j<4;j++)d|=bits[i+j]<<j
  for(let j=0;j<tens;j++)t|=bits[i+8+j]<<j
  return d>9?null:d+10*t
 }
 return frameOf(split(48,2),split(32,3),split(16,3),split(0,2),fps)
}
export function ltcReceiver(hz,fps,frame){
 // Quantise Schmitt transitions in sample space. 0 has a full bit interval,
 // 1 has two halves. Reject edges outside the selected input frame rate.
 const cell=hz/(80*fps)
 let bits=[],time=0,last=0,high=false,half=false,sync=0
 function lose(){bits=[];half=false;sync=0}
 function bit(v){
  bits.push(v);if(bits.length>80)bits.shift()
  sync=(sync<<1|v)&65535
  if(sync!==0x3ffd||bits.length!==80)return
  const f=decodeLTC(bits,fps)
  if(f!==null)frame(f,time)
  lose()
 }
 return samples=>{
  for(const sample of samples){
   time++
   if(high?sample>=-.045:sample<=.045)continue
   high=!high
   const d=(time-last)/cell
   last=time
   if(d>=.35&&d<=.66){
    if(half){half=false;bit(1)}else half=true
   }else if(d>=.78&&d<=1.22){
    if(half)lose()
    bit(0)
   }else lose()
  }
 }
}
export function mtcReceiver(fps,frame){
 let count=0
 const data=new Array(8)
 return packet=>{
  if(packet.length!==2||packet[0]!==0xf1)return
  const i=packet[1]>>4
  if(i!==count)count=0
  if(i!==count)return
  data[count++]=packet[1]&15
  if(count!==8)return
  count=0
  const [f,F,s,S,m,M,h,H]=data
  if(H>7||F>1||M>3||S>3||[24,25,0,30][H>>1]!==fps)return
  const n=frameOf(h+16*(H&1),m+16*M,s+16*S,f+16*F,fps)
  // All eight pieces refer to the first of two elapsed forward frames.
  if(n!==null)frame((n+2)%(fps*86400))
 }
}
export function syncTracker(fps,step){
 let count=0,position=null,last=-Infinity
 return {
  get value(){return position},
  locked(now){return count>=4&&now>=last&&now-last<245},
  update(frame,now){
   const elapsed=now-last
   const continuous=position!==null&&frame-position===step&&elapsed>=3&&elapsed<245
   const previous=position
   count=continuous?count+1:1
   position=frame;last=now
   return {previous,continuous,locked:this.locked(now)}
  }
 }
}
