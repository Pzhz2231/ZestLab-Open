import {caption,edgeColor} from './captions.js'
// This reader receives only the existing public projection. An operator
// acknowledgement may retire pixels here but never introduce new text.
export function projectText(read,paint){
 const reduce=matchMedia('(prefers-reduced-motion: reduce)')
 const omitted=new Set(),layouts=new Map()
 let live=true,timer,expiry,deadline,uncertain=true,turn=0,attached=false,current=null,lastKey=null
 function reset(){
  clearTimeout(deadline)
  current=null;layouts.clear();uncertain=true;lastKey=null
  if(attached){paint(null);attached=false}
 }
 function invalidate(){turn++;clearTimeout(expiry);reset()}
 function draw(){
  clearTimeout(deadline)
  const now=performance.now()
  if(current)current.lines=current.lines.filter(p=>{
   if(p.until<=now)omitted.add(p.id)
   return !omitted.has(p.id)
  })
  for(const id of layouts.keys())if(!current?.lines.some(p=>p.id===id))layouts.delete(id)
  if(!current?.lines.length){
   if(attached){paint(null);attached=false}
   return
  }
  const {lines,v,question}=current
  deadline=setTimeout(draw,Math.ceil(Math.min(...lines.map(p=>p.until))-now))
  // The projection closure reads the latest lines and timing on every redraw.
  // Re-register only when public content changes, so an unchanged poll does
  // not bump layer/output revisions and discard frames being encoded.
  const key=JSON.stringify([question,v,lines.map(p=>[p.id,p.text,p.slot])])
  if(attached&&key===lastKey)return
  lastKey=key
  paint(ctx=>{
   const {width:w,height:h}=ctx.canvas
   const key=w+'-'+h+'-'+reduce.matches
   ctx.textBaseline='middle'
   for(const p of lines){
    const progress=1-(p.until-performance.now())/(v.speed*1000)
    if(progress>=1||omitted.has(p.id))continue
    if(layouts.get(p.id)?.key!==key)layouts.set(p.id,{key,...caption(ctx,w,h,p,v,reduce.matches,question)})
    const {rows,size,face,y,scroll,width}=layouts.get(p.id)
    ctx.font='600 '+size+'px '+face
    ctx.textAlign=scroll?'left':'center'
    const x=scroll?w-(w+width)*progress:w/2
    ctx.lineWidth=Math.min(h*.006,size*.16);ctx.lineJoin='round';ctx.strokeStyle=edgeColor(v.ink);ctx.fillStyle=v.ink
    rows.forEach((row,i)=>{
     const at=y+(i-(rows.length-1)/2)*size*1.22
     ctx.strokeText(row,x,at);ctx.fillText(row,x,at)
    })
   }
  })
  attached=true
 }
 async function poll(){
  if(!live||document.hidden)return
  const serial=++turn,start=performance.now()
  const timeout=new AbortController()
  const abort=setTimeout(()=>timeout.abort(),700)
  try{
   const s=await read(timeout.signal)
   if(!live||serial!==turn)return
   const now=performance.now()
   if(now-start>650)throw Error('stale')
   if(uncertain)for(const p of s.lines)omitted.add(p.id)
   uncertain=false
   const v=s.visual,old=new Map(current?.lines.map(p=>[p.id,p.until]))
   const lines=s.phase==='open'&&v.transparent?s.lines.filter(p=>!omitted.has(p.id)).map(p=>({
    ...p,until:Math.min(old.get(p.id)??Infinity,now+v.speed*1000-p.age)
   })):[]
   current={lines,v,question:s.kind==='qa'}
   clearTimeout(expiry);expiry=setTimeout(reset,800)
   draw()
  }catch{if(turn===serial)reset()}
  finally{
   clearTimeout(abort)
   if(live&&!document.hidden&&turn===serial)timer=setTimeout(poll,165)
  }
 }
 function visibility(){clearTimeout(timer);invalidate();if(!document.hidden)poll()}
 document.addEventListener('visibilitychange',visibility)
 poll()
 function stop(){live=false;clearTimeout(timer);invalidate();document.removeEventListener('visibilitychange',visibility)}
 stop.retire=id=>{
  if(!live)return
  // Discard replies started before the acknowledgement; no assumptions
  // about another tab's clock or the contents of a director queue.
  ++turn;clearTimeout(timer)
  if(Number.isInteger(id))omitted.add(id)
  else for(const p of current?.lines||[])omitted.add(p.id)
  draw()
  if(!document.hidden)timer=setTimeout(poll,0)
 }
 return stop
}
