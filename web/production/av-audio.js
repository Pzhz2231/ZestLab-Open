// All positions are integer scene milliseconds; all audio decoded by the
// project store is 48 kHz mono/stereo s16. Keep the PCM in its original
// buffer and use views so a many-file operation only needs one source at once.
export const clamp=(x,a=0,b=1)=>Math.min(b,Math.max(a,x))
export const db=x=>20*Math.log10(Math.max(1e-9,x))
export const scale=x=>Math.pow(10,x/20)
export function samples(buffer){
 const v=new DataView(buffer)
 let i=12,channels=0
 while(i+8<=v.byteLength){
  const n=v.getUint32(i+4,true),tag=v.getUint32(i)
  if(i+8+n>v.byteLength)break
  if(tag===0x666d7420&&n>=16&&v.getUint16(i+8,true)===1&&v.getUint32(i+12,true)===48000&&v.getUint16(i+22,true)===16)channels=v.getUint16(i+10,true)
  if(tag===0x64617461&&[1,2].includes(channels)&&n%(channels*2)===0)
   return {channels,frames:n/(channels*2),data:new Int16Array(buffer,i+8,n/2)}
  i+=8+n+(n&1)
 }
 throw Error('音频格式异常，请重新导入素材。')
}
export function wave(frames,channels=2){
 if(!Number.isInteger(frames)||frames<=0||![1,2].includes(channels)||frames*channels*2>510*1024**2)throw Error('音频超出可用范围，请分段处理。')
 const size=frames*channels*2,v=new DataView(new ArrayBuffer(44+size))
 v.setUint32(0,0x52494646);v.setUint32(4,36+size,true);v.setUint32(8,0x57415645);v.setUint32(12,0x666d7420)
 v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,channels,true);v.setUint32(24,48000,true)
 v.setUint32(28,96000*channels,true);v.setUint16(32,2*channels,true);v.setUint16(34,16,true)
 v.setUint32(36,0x64617461);v.setUint32(40,size,true)
 return {frames,channels,data:new Int16Array(v.buffer,44),buffer:v.buffer}
}
export function cut(pcm,c){
 const frames=c.length*48,channels=pcm.channels
 const from=c.inMs*48*channels,to=from+frames*channels
 const slice=pcm.data.subarray(from,to)
 if(frames<=0||frames>600*48000||!Number.isInteger(frames)||c.loop!=='none')throw Error('请选择不循环且不超过 10 分钟的片段。')
 if(slice.length===frames*channels)return {channels,frames,data:slice}
 const data=new Int16Array(frames*channels);data.set(slice)
 return {channels,frames,data}
}
// K weighting at exactly 48 kHz, then four overlapping 100 ms slices per
// block. Very short clips use a single partial block; dBTP is not inferred.
export function measure(pcm){
 const {data,channels,frames}=pcm
 const bins=new Float64Array(Math.ceil(frames/4800))
 let peak=0
 for(let ch=0;ch<channels;ch++){
  let a=0,b=0,d=0,e=0
  for(let i=ch,j=0;j<frames;i+=channels,j++){
   const x=data[i]/32768
   peak=Math.max(peak,Math.abs(x))
   const y=1.53512485958697*x+a
   a=-2.69169618940638*x+1.69065929318241*y+b
   b=1.19839281085285*x-.73248077421585*y
   const z=y+d
   d=-2*y+1.99004745483398*z+e;e=y-.99007225036621*z
   bins[Math.floor(j/4800)]+=z*z
  }
 }
 const energy=[]
 for(let i=0;i<=Math.max(0,Math.floor(frames/4800)-4);i++){
  const n=Math.min(frames,19200)
  energy.push(((bins[i]||0)+(bins[i+1]||0)+(bins[i+2]||0)+(bins[i+3]||0))/n)
 }
 const integrated=rows=>rows.length?-.691+10*Math.log10(rows.reduce((s,v)=>s+v,0)/rows.length):-Infinity
 const first=energy.filter(e=>-.691+10*Math.log10(e)>-70)
 const gate=integrated(first)-10
 return {lufs:integrated(first.filter(e=>-.691+10*Math.log10(e)>gate)),peak}
}
export function targetLevel(result,gain,goal){
 if(!Number.isFinite(result.lufs)||!gain)return null
 const desired=scale(goal-result.lufs)
 const limit=scale(-1)/result.peak
 const percent=clamp(Math.round(desired*10000/gain),0,Math.min(200,Math.floor(limit*10000/gain)))
 if(!percent)return null
 const reached=result.lufs+db(percent*gain/10000)
 return {percent,reached,limited:Math.abs(reached-goal)>.25}
}
export function levels(pcm,ms=10){
 const {channels,data}=pcm,step=ms*48*channels
 const result=new Float32Array(Math.ceil(data.length/step))
 for(let i=0;i<result.length;i++){
  let e=0
  const start=i*step,end=Math.min(start+step,data.length)
  for(let j=start;j<end;j++)e+=data[j]*data[j]
  result[i]=Math.sqrt(e/(end-start))/32768
 }
 return result
}
// Dialogue gate with pre-roll, hold and linear-in-dB release. Evaluate on
// scene time, not clip time, so a late voice never ducks the first bar.
export function curve(envelope,offset,ms,{floor=-37,attenuation=12,rise=90,hold=180,release=440}={}){
 const n=Math.ceil(ms/10)+1
 const gain=new Float32Array(n).fill(1)
 const threshold=scale(floor),ranges=[]
 let active=null
 for(let i=0;i<envelope.length;i++){
  if(envelope[i]<threshold)continue
  const t=i*10+offset
  if(!active||t>active.end+hold)ranges.push(active={start:t,end:t+10})
  else active.end=t+10
 }
 let count=0
 for(const {start,end} of ranges){
  if(end-start<30||end+hold+release<0||start-rise>=ms)continue
  count++
  for(let i=Math.max(0,Math.floor((start-rise)/10));i<n&&i*10<=end+hold+release;i++){
   const t=i*10
   const reduction=clamp(Math.min((t-start+rise)/rise,(end+hold+release-t)/release))
   gain[i]=Math.min(gain[i],scale(-attenuation*reduction))
  }
 }
 return {gain,count}
}
export function compress(pcm,curve){
 const out=wave(pcm.frames,pcm.channels)
 for(let j=0;j<pcm.frames;j++){
  const k=Math.floor(j/480),frac=(j%480)/480,amp=curve[k]*(1-frac)+curve[k+1]*frac
  for(let ch=0;ch<pcm.channels;ch++){
   const i=j*pcm.channels+ch
   out.data[i]=Math.round(pcm.data[i]*amp)
  }
 }
 return out
}
// Combine changes in RMS and transient energy. Estimate the period from
// normalised lag correlation, then choose an onset that fits the pulse train.
export function tempo(pcm){
 const a=levels(pcm),strength=new Float32Array(a.length)
 let avg=0,max=0
 for(let i=0;i<a.length;i++){
  const v=a[i]
  strength[i]=Math.max(0,v-Math.max(avg*1.08,(a[i-1]||0)*.96))
  avg=avg*.8+v*.2;max=Math.max(max,strength[i])
 }
 if(max<.003||a.length<160)throw Error('可检测的节奏不足，请改用至少 2 秒且有明显节拍的片段。')
 const onsets=[]
 for(let i=0;i<a.length;i++){
  if(strength[i]<max*.09)continue
  if(i-(onsets.at(-1)??-30)<12){
   if(strength[i]>strength[onsets.at(-1)])onsets[onsets.length-1]=i
  }else onsets.push(i)
 }
 if(onsets.length<4)throw Error('起音太少，无法判断稳定节拍。')
 const onset=new Float32Array(a.length+4)
 for(const i of onsets)for(let k=0;k<5;k++)onset[i+k]+=Math.sqrt(strength[i])*(1-Math.abs(2-k)*.32)
 let best={score:0}
 for(let lag=30;lag<=100;lag++){
  let xx=0,yy=0,xy=0
  for(let i=lag;i<onset.length;i++){
   const u=onset[i],v=onset[i-lag]
   xx+=u*u;yy+=v*v;xy+=u*v
  }
  const score=xy/Math.sqrt((xx+.001)*(yy+.001))*(1-.06*Math.abs(Math.log2(lag/50)))
  if(score>best.score)best={score,lag}
 }
 if(best.score<.17)throw Error('节拍不稳定，建议手动定位切点。')
 const lag=best.lag
 let phase=0,high=-1
 for(let k=0;k<lag;k++){
  let sum=0
  for(let i=k;i<a.length;i+=lag)sum+=onset[i+2]
  if(sum>high){high=sum;phase=k}
 }
 const raw=[]
 for(let i=phase;i<a.length;i+=lag){
  let strongest=-1
  for(let j=Math.max(0,i-4);j<=Math.min(i+4,a.length-1);j++)
   if(strength[j]>=max*.09&&(strongest<0||strength[j]>strength[strongest]))strongest=j
  raw.push(strongest<0?i:strongest)
 }
 return {bpm:Math.round(60000*(raw.length-1)/((raw.at(-1)-raw[0])*10)*10)/10,confidence:best.score,beats:raw.map(v=>v*10)}
}
export function align(start,beats,window=100){
 let lo=0,hi=beats.length
 while(lo<hi){const mid=(lo+hi)>>1;if(beats[mid]<start)lo=mid+1;else hi=mid}
 const delta=[beats[lo-1],beats[lo]].filter(v=>v!=null).map(v=>v-start).sort((a,b)=>Math.abs(a)-Math.abs(b))[0]
 return Math.abs(delta)<=window?delta:0
}
export function addStem(dst,pcm,c,trackGain=100){
 const start=c.start*48,stop=Math.min(dst.frames,start+c.length*48),span=(c.outMs-c.inMs)*48
 if(span<=0||dst.channels!==2)throw Error('源片段范围无效。')
 let clipped=0
 for(let i=start;i<stop;i++){
  const elapsed=i-start
  const frame=c.inMs*48+elapsed%span
  if(frame>=pcm.frames)continue
  const gain=trackGain*c.gain/10000*Math.min(1,c.fadeIn?elapsed/(c.fadeIn*48):1,c.fadeOut?(stop-i)/(c.fadeOut*48):1)
  for(let ch=0;ch<2;ch++){
   const index=i*2+ch,x=Math.round(pcm.data[frame*pcm.channels+Math.min(ch,pcm.channels-1)]*gain)+dst.data[index]
   if(x>32767||x< -32768)clipped++
   dst.data[index]=clamp(x,-32768,32767)
  }
 }
 return clipped
}
