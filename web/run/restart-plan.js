// All comparisons are in 48 kHz samples. A saved position is immutable.
// "score" is a director's explicit new timing choice, never inferred history.
const MAX=86400*48000
const whole=n=>Number.isSafeInteger(n)&&n>=0&&n<=MAX
export function restartPlan(scene,position,retime=false){
 const [frame,total,offsets]=position
 const entries=(scene.tracks||[]).flatMap((t,i)=>t.clips.map((c,j)=>({
  id:c.id,track:t.id,start:c.start*48,duration:c.length*48,loop:c.loop==='scene',
  name:(i+1)+' · '+t.name+' / '+(j+1)+' · '+c.name
 })))
 const invalid=()=>{throw Error('片段状态与保存点不一致，请返回核对上场记录。')}
 if(!whole(frame)||!whole(total)||total<frame||!Array.isArray(offsets)||typeof retime!=='boolean')invalid()
 const seen=new Set()
 const rows=[]
 let earliest=0
 for(const row of offsets){
  if(!Array.isArray(row)||row.length!==3)invalid()
  const [index,delay,pause]=row,clip=entries[index]
  if(!Number.isInteger(index)||!clip||seen.has(index))invalid()
  seen.add(index)
  if(delay===-1){
   if(pause!==-1)invalid()
   clip.cut=true
  }else{
   if(!whole(delay)||delay>frame)invalid()
   const at=clip.start+delay
   if(pause!==-1&&(!whole(pause)||pause>frame||pause<at||(!clip.loop&&pause>=at+clip.duration)))invalid()
   if(retime)continue
   earliest=Math.max(earliest,delay,pause)
   if(pause>=0)clip.paused=pause
   clip.start=at
  }
  rows.push(row)
 }
 const playable=entries.filter(c=>!c.cut).sort((a,b)=>a.start-b.start)
 let end=frame
 for(const c of playable){
  c.end=c.loop?Infinity:c.start+c.duration
  end=Math.max(end,c.end-1)
 }
 return {frame,total,rows,entries,playable,earliest,latest:Math.min(MAX-(total-frame),end)}
}

export function restartAt(plan,ms){
 // null preserves sub-millisecond audio precision at the last checkpoint.
 const at=ms==null?plan.frame:ms*48
 if(ms!=null&&!whole(ms)||!whole(at)||at<plan.earliest||at>plan.latest)
  throw Error('该位置无法保留当前片段状态，请重新选择。')
 return at
}
