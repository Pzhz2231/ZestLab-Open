// Browser-only controller. Imported names are always written as text.
import {actionName,cueAt} from '../web/scene/cue-plan.js'
import {labScore,labRehearsal} from '../web/run/cue-lab.js'
import {signals} from '../web/run/graph.js'
import {showCuePassage} from '../web/scene/cue-passages.js'
import {cueLocator} from './cue-lab-find.js'

const example=/* TIDE */ null
const q=s=>document.querySelector(s)
function part(tag,text){
 const node=document.createElement(tag)
 if(text!==undefined)node.textContent=text
 return node
}
const stamp=(ms,precise=false)=>{
 const two=n=>String(n).padStart(2,'0')
 const tail=String(Math.trunc(ms)%1000).padStart(3,'0')
 return two(Math.floor(ms/60000))+':'+two(Math.floor(ms/1000)%60)+'.'+(precise?tail.replace(/0{1,2}$/,''):tail[0])
}
const modes={auto:'自动',go:'导演 GO',A:'条件 A',B:'条件 B'}
const hints={auto:'到达此处时执行。',go:'等导演放行。已起播的片段继续运行。',
 A:'模拟结果选灯塔时执行，选潮声时跳过。',B:'模拟结果选潮声时执行，选灯塔时跳过。'}
const names={sea:'潮声',light:'灯塔'}
const dialog=q('#edit'),form=q('form'),fields=form.elements
const undo=[],redo=[]
let score=labScore(example),route='A',session,editing,serial=0
let frameId,lastTime=0,elapsed=0,extent=8000
const clean=()=>JSON.stringify(score.document)
let saved=clean()
const running=()=>session&&!session.run.terminal
const percentage=ms=>100*Math.min(1,Math.max(0,ms/extent))+'%'
const reduced=matchMedia('(prefers-reduced-motion: reduce)')
const canvas=q('canvas')
const projection=labOutput(q('#project'),drawSea,report)

// The procedural sea is an indicator of the virtual media clock. Nothing
// on this page can acquire a device, play a sound or start a Live session.
function drawSea(ms,volume,lit,canvas){
 const w=canvas.clientWidth,h=canvas.clientHeight
 if(!w||!h)return
 const ctx=canvas.getContext('2d')
 const ratio=Math.min(canvas.ownerDocument.defaultView.devicePixelRatio||1,2,2560/w,1600/h)
 if(canvas.width!==Math.round(w*ratio)||canvas.height!==Math.round(h*ratio)){
  canvas.width=Math.round(w*ratio);canvas.height=Math.round(h*ratio)
 }
 ctx.setTransform(ratio,0,0,ratio,0,0)
 const t=reduced.matches?0:ms/1000
 const horizon=h*.6,x0=w*.746,y0=h*.394
 const sky=ctx.createLinearGradient(0,0,0,h)
 sky.addColorStop(0,'#081424');sky.addColorStop(.6,lit?'#316381':'#173f5b');sky.addColorStop(1,'#09192e')
 ctx.fillStyle=sky;ctx.fillRect(0,0,w,h)
 let glow=ctx.createRadialGradient(x0,horizon,1,x0,horizon,w*.44)
 glow.addColorStop(0,lit?'#ffc88772':'#6acdea45');glow.addColorStop(1,'#328ed400')
 ctx.fillStyle=glow;ctx.fillRect(0,0,w,h)
 for(let i=0;i<74;i++){
  const x=(i*49.17%101)/101*w,y=(i*i*4.81%80)/164*h
  ctx.fillStyle='rgba(209,235,255,'+(.22+.14*Math.sin(i*14+t*.66))+')'
  ctx.fillRect(x,y,i%7===0?1.7:1,i%7===0?1.7:1)
 }
 // Low horizon, islands and one tiny lighthouse.
 for(let n=0;n<2;n++){
  ctx.beginPath();ctx.moveTo(0,horizon)
  for(let i=0;i<=100;i++){
   const x=i*w/100,k=Math.max(0,Math.sin(i*.12+4+n)*.58+Math.sin(i*.21+n)*.3+.35)
   ctx.lineTo(x,horizon-h*.072*k+n*h*.025)
  }
  ctx.lineTo(w,h);ctx.lineTo(0,h);ctx.closePath()
  ctx.fillStyle=n?'#102d44':'#204660';ctx.fill()
 }
 const unit=h/310
 ctx.save();ctx.translate(x0,y0);ctx.scale(unit,unit)
 ctx.fillStyle='#0b1c30';ctx.beginPath();ctx.moveTo(-6,2);ctx.lineTo(6,2)
 ctx.lineTo(10,61);ctx.lineTo(-10,61);ctx.closePath();ctx.fill()
 ctx.fillRect(-9,-2,18,4);ctx.fillRect(-6,-10,12,9)
 ctx.beginPath();ctx.moveTo(-9,-10);ctx.lineTo(0,-17);ctx.lineTo(9,-10);ctx.fill()
 ctx.fillStyle=lit?'#fff6cb':'#618494';ctx.fillRect(-4,-8,8,5)
 if(lit){
  ctx.translate(0,-5);ctx.rotate(-.045+.1*Math.sin(t*1.7))
  const beam=ctx.createLinearGradient(0,0,-w*.72/unit,0)
  beam.addColorStop(0,'#ffe8ad9c');beam.addColorStop(1,'#ffe6a400')
  ctx.fillStyle=beam;ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(-w*.72/unit,-52);ctx.lineTo(-w*.72/unit,52);ctx.fill()
  glow=ctx.createRadialGradient(0,0,1,0,0,62)
  glow.addColorStop(0,'#fff3b8');glow.addColorStop(1,'#ffd68000')
  ctx.fillStyle=glow;ctx.fillRect(-65,-65,130,130)
 }
 ctx.restore()
 ctx.fillStyle='#0b2236';ctx.fillRect(0,horizon,w,h-horizon)
 for(let i=0;i<41;i++){
  const u=i/40
  ctx.strokeStyle='rgba(112,209,237,'+(.12+.22*(1-u)+.14*Math.sin(i*4.1))+')'
  ctx.lineWidth=.65+u*.45
  ctx.beginPath()
  for(let x=0;x<=w+4;x+=4){
   const phase=x/w*11+u*3.5
   const a=h*(.011+u*(.047+.064*Math.min(volume,1.4)))
   const y=horizon+(h-horizon)*u+a*(Math.sin(phase-t*1.16)*.6+.34*Math.cos(phase*1.6+t*.84+i*.14))
   ctx.lineTo(x,y)
  }
  ctx.stroke()
 }
 if(lit)for(let i=0;i<23;i++){
  ctx.fillStyle='rgba(255,226,165,'+(.64-i*.021)+')'
  const r=(i+2)*.82
  ctx.fillRect(x0-r+Math.sin(i*17+t*3.1)*r,horizon+i*h*.0127,r*1.62,1.35)
 }
}

const locator=cueLocator({q,stamp,edit,running})
function updateControls(){
 const locked=Boolean(running())
 for(const b of document.querySelectorAll('#rename,#open,#add,#reset,[data-route],#rows button'))b.disabled=locked
 q('#undo').disabled=locked||!undo.length
 q('#redo').disabled=locked||!redo.length
 q('#add').disabled=locked||score.points.length===64
 q('#pause').disabled=q('#stop').disabled=!locked
 locator.controls(locked)
}
function report(value,error=false){
 q('#message').textContent=value
 q('#message').dataset.error=error
}
function clearRun(){
 cancelAnimationFrame(frameId)
 if(running())session.run.halt()
 for(const detail of q('#rows').querySelectorAll('.cuePassage'))detail.remove()
 session=null
 lastTime=0;elapsed=0
}
function renderDocument(){
 clearRun()
 q('#title').textContent=score.document.title
 q('#rename').setAttribute('aria-label','修改名称 · '+score.document.title)
 extent=score.points.reduce((n,p)=>Math.max(n,cueAt(p)+500),3000)
 for(const p of score.plan.values())if(Number.isFinite(p.until))extent=Math.max(extent,p.until)
 extent=Math.ceil(extent/1000)*1000
 q('#ticks').replaceChildren(...[0,1,2,3,4].map(i=>part('span',String(extent*i/4000)+'s')))
 q('#pins').replaceChildren();q('#rows').replaceChildren();q('#lanes').replaceChildren()
 score.points.forEach((node,i)=>{
  const pin=part('i');pin.style.left=percentage(cueAt(node));q('#pins').append(pin)
  const row=part('li'),b=part('button'),body=part('span'),state=part('span',modes[score.document.cues[i].mode])
  const detail=node.cue.actions.map(a=>names[a.clipId]+' · '+actionName(a)).join('　')
  b.type='button';b.dataset.mode=score.document.cues[i].mode
  b.title=node.name+' · '+(detail||'仅标记')
  body.className='cueInfo';state.className='cueState'
  body.append(part('b',node.name),part('small',detail||'仅标记'))
  b.append(part('time',stamp(cueAt(node),true)),body,state)
  b.onclick=()=>edit(i);row.append(b);q('#rows').append(row)
 })
 for(const [id,p] of score.plan){
  const lane=part('div'),bed=part('div'),bar=part('b')
  lane.className='lane '+id;lane.dataset.clip=id
  const end=Math.min(extent,p.until)
  bar.style.left=percentage(p.start);bar.style.width=percentage(end-p.start)
  if(p.conditional)bar.className='conditional'
  const endLabel=p.until===Infinity?'离场':stamp(p.until,true)
  const label=names[id]+' · '+stamp(p.start,true)+' 至 '+endLabel+(p.conditional?' · 受条件影响':'')
  lane.title=label;lane.setAttribute('aria-label',label)
  bed.append(bar);lane.append(part('button',names[id]),bed);q('#lanes').append(lane)
 }
 if(!score.plan.size){
  const lane=part('div');lane.className='lane';lane.append(part('span','标记'),part('div'));q('#lanes').append(lane)
 }
 q('#log ol').replaceChildren(part('li','开始试排后，可在这里回看执行顺序。'))
 locator.bind(score)
 updateControls();paint(true)
}

let viewKey='',drawAt=-1
function paint(force=false){
 const run=session?.run,live=running(),paused=run?.phase==='paused'
 const position=run?.last.position||0,cursor=run?.scoreTime()||0
 const waiting=live&&run.markerWait?.g.n
 const pending=live&&run.gates.find(g=>g.state==='future')?.n
 const focus=waiting||pending
 const gate=Boolean(live&&(waiting||run.manualExit))
 const volume=session?.level('sea')||0
 const on=id=>live&&run.last.active.includes(id)
 const value=(key,text)=>{const el=q(key);if(el.textContent!==text)el.textContent=text}
 value('#scoreTime',stamp(cursor))
 value('#mediaTime',stamp(position))
 value('#level b',!run?'—':Math.round(volume*100)+'%')
 q('#head').style.left=percentage(cursor)
 const key=[run?.phase,run?.log.length,session?.review.version,run?.manualExit,focus?.id,run?.pending].join('/')
 if(force||viewKey!==key){
  viewKey=key
  const play=q('#play')
  play.disabled=Boolean(live&&(!gate||paused||run.pending))
  play.dataset.go=Boolean(gate&&!paused)
  play.textContent=paused?'已暂停':waiting?'GO · 放行':live&&run.manualExit?'结束本场':live?'试排中':run?'重新试排':'开始试排'
  q('#pause').textContent=paused?'继续':'暂停'
  const status=paused?'暂停':waiting?'等待导演 GO':live&&run.manualExit?'等待离场':live?'试排中':
   run?.phase==='error'?'试排中断':run?'试排结束':'准备就绪'
  q('.stage').dataset.state=waiting?'waiting':live?'running':'idle'
  value('#phase',status)
  const caption=run?.reason||(waiting?waiting.name:pending?'下一条 · '+pending.name:
   !run?'首个 Cue · '+score.points[0].name:live&&run.manualExit?'确认结束本场':live?'片段继续播放':'本轮已走完')
  const label=q('#caption')
  if(label.textContent!==caption){
   label.dataset.new='false';label.textContent=caption;label.title=caption
   if(!reduced.matches)requestAnimationFrame(()=>{label.dataset.new='true'})
  }
  let reportAdded=false
  q('#rows').querySelectorAll('button').forEach((button,i)=>{
   const row=button.parentElement,result=session?.review.get(score.points[i].id)
   if(result&&!row.querySelector('.cuePassage')){
    showCuePassage(row,result);reportAdded=true
   }
   const state=run?.gates[i]?.state||'future',current=focus===score.points[i]
   const changed=current&&!button.hasAttribute('aria-current')
   if(current)button.setAttribute('aria-current','step')
   else button.removeAttribute('aria-current')
   button.dataset.state=state
   button.querySelector('.cueState').textContent=({waiting:'待放行',skipped:'已跳过',done:'已执行',failed:'未完成'})[state]||modes[button.dataset.mode]
   if((changed||current&&reportAdded)&&live&&!q('#rows').contains(document.activeElement)){
    const box=q('#rows'),r=button.getBoundingClientRect(),bounds=box.getBoundingClientRect()
    if(r.bottom>bounds.bottom||r.top<bounds.top)box.scrollTop+=r.top-bounds.top-8
   }
  })
  for(const lane of document.querySelectorAll('[data-clip]'))lane.dataset.on=Boolean(on(lane.dataset.clip))
  if(run&&q('#log').open)paintLog()
  updateControls()
 }
 if(force||position-drawAt>=32||!live||paused||position<drawAt||!drawAt){
  drawAt=position
  const display=[on('sea')?position:0,volume,on('light')]
  drawSea(...display,canvas)
  if(run?.terminal)projection.close()
  projection.update(...display)
 }
}
function paintLog(){
 if(!session)return
 const lines=session.run.log.map(e=>part('li',[stamp(e.show,true),signals[e.kind]||e.kind,e.name,e.detail].filter(Boolean).join('　')))
 q('#log ol').replaceChildren(...lines)
}
q('#log').ontoggle=paintLog
function advance(now){
 if(!running()||session.run.phase!=='running')return
 try{
  const ms=Math.max(0,now-lastTime)+elapsed
  lastTime=now;elapsed=ms-Math.floor(ms)
  session.tick(Math.floor(ms));paint()
 }catch(err){fail(err)}
}
function animate(now){
 advance(now)
 if(running()&&session.run.phase==='running')frameId=requestAnimationFrame(animate)
}
function fail(error){
 projection.close();clearRun();paint(true);report(error.message,true)
}
q('#play').onclick=async e=>{
 if(e.detail>1||q('#play').disabled)return
 try{
  if(running()){
   const active=session
   advance(performance.now())
   if(session===active)await active.go()
   if(active===session)paint(true)
   return
  }
  clearRun()
  report('静音试排仅在本页运行。')
  session=labRehearsal(score,route)
  lastTime=performance.now()
  paint(true)
  if(running())frameId=requestAnimationFrame(animate)
 }catch(err){fail(err)}
}
function togglePause(){
 if(!running())return
 cancelAnimationFrame(frameId)
 if(session.run.phase==='running')advance(performance.now())
 if(!running())return
 session.run.pause();paint(true)
 if(session.run.phase==='running'){
  lastTime=performance.now();frameId=requestAnimationFrame(animate)
 }
}
q('#pause').onclick=togglePause
q('#stop').onclick=()=>{
 projection.close();clearRun();paint(true);q('#play').focus({preventScroll:true})
 q('#log ol').replaceChildren(part('li','试排已停止。'))
}
document.addEventListener('visibilitychange',()=>{
 if(document.hidden&&running()&&session.run.phase==='running')togglePause()
})
window.addEventListener('pagehide',clearRun)
window.addEventListener('pageshow',()=>paint(true))
new ResizeObserver(()=>paint(true)).observe(canvas)
reduced.addEventListener('change',()=>paint(true))
document.querySelectorAll('[data-route]').forEach(b=>{
 b.onclick=()=>{
  if(running())return
  route=b.dataset.route
  for(const other of document.querySelectorAll('[data-route]'))other.setAttribute('aria-pressed',other===b)
  if(session)renderDocument()
 }
})

function replace(input,note){
 const next=labScore(input)
 if(JSON.stringify(next.document)===clean())return
 undo.push(score.document)
 if(undo.length>60)undo.shift()
 redo.length=0
 score=next;renderDocument();report(note)
}
function travel(from,to,note){
 if(!from.length||running())return
 to.push(score.document)
 score=labScore(from.pop());renderDocument();report(note)
}
q('#undo').onclick=()=>travel(undo,redo,'已撤销')
q('#redo').onclick=()=>travel(redo,undo,'已重做')
q('#reset').onclick=()=>replace(example,'已恢复示例，可撤销')
q('#open').onclick=()=>q('#file').click()
q('#file').onchange=async e=>{
 const file=e.target.files[0],revision=clean(),request=++serial
 e.target.value=''
 if(!file||running())return
 try{
  if(file.size>131072)throw Error('请选择小于 128 KB 的排练单')
  const data=JSON.parse(await file.text())
  if(request!==serial||running()||revision!==clean()||dialog.open)throw Error('排练单已变化，请重新打开')
  replace(data,'已打开排练单，可撤销')
  saved=clean()
  report('已打开排练单')
 }catch(err){report(err instanceof SyntaxError?'JSON 格式有误，原排练单已保留':err.message,true)}
}
q('#save').onclick=()=>{
 const link=part('a')
 const blob=new Blob([JSON.stringify(score.document,null,2)+'\n'],{type:'application/json'})
 const url=URL.createObjectURL(blob)
 link.href=url;link.download='zestlab.cue.json'
 document.body.append(link);link.click();link.remove()
 setTimeout(()=>URL.revokeObjectURL(url),30000)
 saved=clean();report('已请求下载排练单，可用「打开」继续编辑。')
}
window.addEventListener('beforeunload',e=>{
 if(clean()!==saved){e.preventDefault();e.returnValue=''}
})
document.addEventListener('keydown',e=>{
 if(dialog.open||e.isComposing||e.repeat||e.defaultPrevented||e.target.closest('input'))return
 if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){
  e.preventDefault();q(e.shiftKey?'#redo':'#undo').click()
 }else if(e.code==='Space'&&!e.target.closest('button,summary,input')&&running()){
  e.preventDefault()
  q(!q('#play').disabled?'#play':'#pause').click()
 }
})

function choose(buttons,data,value){
 for(const b of buttons)b.setAttribute('aria-pressed',b.dataset[data]===value)
}
const modeButtons=q('#modes').querySelectorAll('button')
function changeMode(mode){
 choose(modeButtons,'mode',mode)
 q('#tip').textContent=hints[mode]
}
modeButtons.forEach(b=>b.onclick=()=>changeMode(b.dataset.mode))
function operations(clipId,initial){
 const group=part('fieldset'),buttons=part('div'),label=part('label'),input=part('input')
 group.dataset.track=clipId;buttons.className='toggle'
 group.append(part('legend',names[clipId]),buttons,label)
 const types={none:'无动作',play:'播放',stop:'停止'}
 if(clipId==='sea')Object.assign(types,{level:'音量',fade:'淡出'})
 const values={level:35,fade:2}
 if(initial?.op==='level')values.level=initial.value
 if(initial?.op==='fade')values.fade=initial.value/1000
 input.type='number';input.required=true
 function selectOp(op){
  if(!input.disabled&&group.dataset.op)values[group.dataset.op]=input.value
  group.dataset.op=op
  choose(buttons.children,'op',op)
  label.hidden=input.disabled=!['level','fade'].includes(op)
  if(!input.disabled){
   const fade=op==='fade'
   label.replaceChildren(fade?'淡出时长（秒）':'音量（%）',input)
   Object.assign(input,{min:fade?'.001':'0',max:fade?'60':'200',step:fade?'.001':'1',value:String(values[op])})
  }
 }
 for(const [key,name] of Object.entries(types)){
  const b=part('button',name)
  b.type='button';b.dataset.op=key
  b.onclick=()=>selectOp(key);buttons.append(b)
 }
 selectOp(initial?.op||'none')
 return group
}
function edit(i){
 if(running()||dialog.open)return
 editing=i
 const rename=i==='title',create=i===-1
 const row=score.document.cues[i]
 q('#heading').textContent=rename?'排练单名称':create?'新建 Cue':'编辑 Cue'
 fields.name.value=rename?score.document.title:row?.name||'Cue '+(score.points.length+1)
 fields.seconds.value=(row?.ms??Math.min(600000,score.document.cues.at(-1).ms+1000))/1000
 q('#at').hidden=fields.seconds.disabled=q('#settings').hidden=rename
 q('#del').hidden=rename||create||score.points.length<=1
 q('#error').textContent=''
 changeMode(row?.mode||'auto')
 q('#ops').replaceChildren(...Object.keys(names).map(id=>operations(id,row?.actions.find(a=>a.clipId===id))))
 dialog.showModal()
 fields.name.focus();fields.name.select()
}
q('#rename').onclick=()=>edit('title')
q('#add').onclick=()=>edit(-1)
q('#close').onclick=q('#cancel').onclick=()=>dialog.close()
q('#del').onclick=()=>{
 if(!Number.isInteger(editing)||editing<0||score.points.length<=1)return
 const next=structuredClone(score.document);next.cues.splice(editing,1)
 replace(next,'已移除 Cue，可撤销')
 dialog.close();q('#undo').focus({preventScroll:true})
}
form.onsubmit=e=>{
 e.preventDefault()
 try{
  const next=structuredClone(score.document),name=fields.name.value.trim()
  if(editing==='title')next.title=name
  else{
   const actions=[]
   for(const g of q('#ops').children){
    const {track:clipId,op}=g.dataset
    if(op==='none')continue
    const action={clipId,op},value=g.querySelector('input')?.valueAsNumber
    if(op==='level')action.value=value
    if(op==='fade')action.value=Math.round(value*1000)
    actions.push(action)
   }
   const ms=Math.round(fields.seconds.valueAsNumber*1000)
   const mode=q('#modes [aria-pressed=true]').dataset.mode
   next.cues[editing===-1?next.cues.length:editing]={name,ms,mode,actions}
  }
  const changed=next.cues[editing===-1?next.cues.length-1:editing]
  const updated=[...next.cues].sort((a,b)=>a.ms-b.ms).indexOf(changed)
  replace(next,'已更新。导出 JSON 可保留修改。')
  dialog.close()
  const origin=editing==='title'?q('#rename'):q('#rows').querySelectorAll('button')[updated]
  origin?.focus({preventScroll:true})
  if(editing!=='title'){
   const list=q('#rows'),r=origin.getBoundingClientRect(),b=list.getBoundingClientRect()
   if(r.top<b.top||r.bottom>b.bottom)list.scrollTop+=r.top-b.top-5
  }
 }catch(err){q('#error').textContent=err.message}
}
renderDocument()
