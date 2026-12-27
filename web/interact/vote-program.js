// Only render the public screen projection. No desk model or private tally enters this module.
import {publishedStageShares} from './captions.js'
const stages={ready:'即将开始',open:'投票中',paused:'暂停收取',closed:'已截止 · 等待公布',published:'结果公布'}
const face='system-ui, sans-serif'
function lines(ctx,label,width){
 const rows=[]
 let line=''
 for(const char of label){
  if(line&&ctx.measureText(line+char).width>width){rows.push(line);line=''}
  line+=char
 }
 if(line)rows.push(line)
 return rows
}
function fit(ctx,value,x,y,w,h,size){
 let rows
 for(;size>10;size--){
  ctx.font='600 '+size+'px '+face
  rows=lines(ctx,value,w)
  if(rows.length*size*1.22<=h)break
 }
 rows?.forEach((row,i)=>ctx.fillText(row,x,y+(i-(rows.length-1)/2)*size*1.22,w))
}
export function drawBallot(ctx,s,qr){
 const result=s.phase==='published'
 const shares=publishedStageShares(s)
 const counts=(result||s.phase==='open')&&s.counts
 const invite=qr&&['ready','open'].includes(s.phase)
 const width=invite?890:1152
 const cols=s.options.length>4?2:1
 const rows=Math.ceil(s.options.length/cols)
 const rowHeight=Math.min(104,(shares?388:420)/rows),columnWidth=(width+16)/cols
 const top=(shares?562:650)-rows*rowHeight
 const box=(x,y,w,h,c,r=12)=>{
  ctx.fillStyle=c;ctx.beginPath();ctx.roundRect(x,y,w,h,r);ctx.fill()
 }
 ctx.save()
 ctx.scale(ctx.canvas.width/1280,ctx.canvas.height/720)
 ctx.textBaseline='middle';ctx.textAlign='left'
 const edge=top-142
 // Stay inside the same 1216 px card, including the invitation's clear
 // margin. Footage outside the card is untouched in every state.
 const manual=result&&s.manual
 const accent=manual?'#ffd19b':result?'#a3ead3':s.phase==='open'?'#a8cdff':'#d3def2'
 const paper=ctx.createLinearGradient(32,edge,1248,678)
 paper.addColorStop(0,'rgba(23,34,55,.968)')
 paper.addColorStop(.62,'rgba(12,21,38,.954)')
 paper.addColorStop(1,'rgba(16,25,43,.968)')
 box(32,edge,1216,678-edge,paper,22)
 ctx.strokeStyle='rgba(204,223,255,.28)';ctx.lineWidth=1.5;ctx.stroke()
 const beam=ctx.createLinearGradient(60,0,602,0)
 beam.addColorStop(0,accent);beam.addColorStop(1,'rgba(174,209,255,0)')
 box(62,edge+1,540,2.5,beam,1)
 const status=result?(manual?'结果公布 · 导演指定　':'结果公布　')+s.result:stages[s.phase]
 const totals=Array.isArray(counts)&&counts.length===s.options.length&&
  counts.every(v=>Number.isSafeInteger(v)&&v>=0)?counts.reduce((n,v)=>n+v,0):0
 ctx.fillStyle=accent
 box(64,edge+22,5,19,accent,2.5)
 fit(ctx,status,81,edge+32,width-290,34,22)
 ctx.font='500 18px '+face;ctx.fillStyle='#c2cfe3';ctx.textAlign='right'
 ctx.fillText(totals?'票势按选择总数计算':counts?'分项票数':'观众投票',64+width,edge+32,262)
 ctx.fillStyle='#f8fbff';ctx.textAlign='left'
 fit(ctx,s.title,64,edge+89,width,79,40)
 if(invite){
  box(978,edge+28,244,244,'#fff',14)
  ctx.imageSmoothingEnabled=false
  ctx.drawImage(qr,988,edge+38,224,224)
  ctx.fillStyle='#e3eeff';ctx.font='550 20px '+face;ctx.textAlign='center'
  ctx.fillText('扫码参与本场投票',1100,edge+299,238)
 }
 s.options.forEach((name,i)=>{
  const letter=String.fromCharCode(65+i)
  const selected=result&&s.result===letter
  const x=64+(i%cols)*columnWidth,y=top+Math.floor(i/cols)*rowHeight
  const w=columnWidth-16,h=rowHeight-9,cy=y+h/2
  const ink=selected?'#10213a':'#f4f8ff',faint=selected?'#192c45':'#ccdcf6'
  box(x,y,w,h,selected?accent:'rgba(142,180,236,.118)')
  if(!selected){
   ctx.lineWidth=1;ctx.strokeStyle='rgba(189,215,255,.155)';ctx.stroke()
  }
  box(x+14,cy-17,34,34,selected?'#132744':'#354863',10)
  ctx.font='700 21px '+face;ctx.fillStyle=selected?accent:'#deecff'
  ctx.textAlign='center';ctx.fillText(letter,x+31,cy)
  ctx.fillStyle=ink;ctx.textAlign='left'
  fit(ctx,name,x+64,cy,w-(counts?172:86),h-9,rows>4?24:30)
  if(counts){
   ctx.textAlign='right';ctx.font='650 25px '+face;ctx.fillStyle=faint
   ctx.fillText(counts[i]+' 票',x+w-16,cy,90)
   if(totals&&counts[i])box(x+12,y+h-5,(w-24)*counts[i]/totals,3,selected?'#234364':'#92beff',1.5)
   ctx.textAlign='left'
  }
 })
 if(shares){
  // A separate, labelled legend keeps the scripted proportions outside
  // the audience count rows, tally bars and winner styling.
  box(64,572,1152,84,'#253149')
  ctx.textAlign='left';ctx.fillStyle='#eff3ff';ctx.font='650 22px '+face
  ctx.fillText('剧情预设',84,602)
  ctx.fillStyle='#cbd7ef';ctx.font='500 17px '+face
  ctx.fillText('非观众票数',84,630)
  const n=shares.length>6?Math.ceil(shares.length/2):shares.length
  const step=988/n
  shares.forEach((percent,i)=>{
   const x=208+(i%n)*step,y=shares.length>6?589+Math.floor(i/n)*37:609
   ctx.textAlign='left';ctx.fillStyle='#d6e0f1';ctx.font='600 19px '+face
   ctx.fillText(String.fromCharCode(65+i),x,y)
   ctx.textAlign='right'
   ctx.fillText(percent+'%',x+step-24,y)
   box(x,y+13,step-24,4,'#495970',2)
   if(percent)box(x,y+13,(step-24)*percent/100,4,'#c6d5f2',2)
  })
 }
 ctx.restore()
}

export function projectBallot(read,paint,qr,onStop,decorate){
 let closed=false,request,timer,expire,last='',card=null,epoch=0
 function draw(ctx){
  ctx.drawImage(card,0,0,ctx.canvas.width,ctx.canvas.height)
  decorate?.draw(ctx)
 }
 function discard(){
  decorate?.clear()
  if(card){card.width=0;card.height=0;card=null}
 }
 // Never extend the card's original deadline or redraw a previous sample.
 stop.invalidateDecoration=()=>{
  if(closed||!decorate)return
  epoch++;last=''
  decorate.clear()
  if(card)paint(draw)
 }
 function stop(){
  if(closed)return
  closed=true
  clearTimeout(timer);clearTimeout(expire);request?.abort()
  document.removeEventListener('visibilitychange',visibility)
  paint(null);discard();onStop()
 }
 function visibility(){if(document.hidden)stop()}
 async function poll(){
  if(closed)return
  request=new AbortController()
  const generation=epoch
  const begin=performance.now(),limit=setTimeout(()=>request?.abort(),700)
  try{
   const s=await read(request.signal)
   if(closed)return
   if(s.kind!=='vote'||!Object.hasOwn(stages,s.phase)||performance.now()-begin>650)return stop()
   const signature=JSON.stringify([s.phase,s.result,s.manual,s.counts,s.stageShares,qr?.naturalWidth])
   if(last!==signature){
    last=generation===epoch?signature:''
    discard()
    card=document.createElement('canvas')
    card.width=1280;card.height=720
    drawBallot(card.getContext('2d'),s,qr?.naturalWidth?qr:null)
    // Only an already-public screen snapshot can reach the optional renderer.
    if(generation===epoch&&(s.phase==='open'||s.phase==='published')&&Array.isArray(s.counts)&&s.counts.length===s.options.length)
     decorate?.update(s.counts)
    paint(draw)
   }
   clearTimeout(expire);expire=setTimeout(stop,800)
   timer=setTimeout(poll,165)
  }catch{stop()}
  finally{clearTimeout(limit)}
 }
 document.addEventListener('visibilitychange',visibility)
 poll()
 return stop
}
