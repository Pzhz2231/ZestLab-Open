// Concurrent fullscreen requests on the same display can leave WebKit's
// native fullscreen controller mid-switch. Reserve one transition per display.
const outputScreens=new Map()
function occupiedDisplay(win){
 for(const [doc,busy] of outputScreens){
  try{
   const other=doc.defaultView
   if(!other||other.closed||other.document!==doc){outputScreens.delete(doc);continue}
   if(win===other||!busy())continue
   const a=win.screen,b=other.screen
   if(Number.isFinite(a.availLeft)&&Number.isFinite(b.availLeft)){
    if(a.availLeft===b.availLeft&&a.availTop===b.availTop)return true
   }else if(Math.abs(win.screenX-other.screenX)<Math.min(a.width,b.width)/2&&
            Math.abs(win.screenY-other.screenY)<Math.min(a.height,b.height)/2)return true
  }catch{outputScreens.delete(doc)}
 }
 return false
}

// Fullscreen belongs to the child document. A browser can reject the
// initial request if opening the popup has consumed user activation.
export function fullscreenOutput(d){
 const root=d.documentElement,win=d.defaultView
 const button=d.createElement('button')
 button.id='crewFullscreen'
 button.type='button'
 button.setAttribute('aria-keyshortcuts','F')
 d.body.append(button)
 const active=()=>!!(d.fullscreenElement||d.webkitFullscreenElement)
 const sync=()=>{
  const label=active()?'退出全屏':'进入全屏'
  button.title=label+' · F'
  button.textContent=label
 }
 let timer,pending=false
 outputScreens.set(d,()=>pending||active())
 win.addEventListener('pagehide',()=>outputScreens.delete(d),{once:true})
 function reveal(){
  win.clearTimeout(timer)
  d.body.classList.add('controlAwake')
  timer=win.setTimeout(()=>d.body.classList.remove('controlAwake'),2700)
 }
 async function toggle(initial=false){
  if(pending||!button.isConnected||initial&&active())return
  if(!active()&&occupiedDisplay(win)){
   if(!initial)button.textContent='请移到另一块屏幕，或先退出已有全屏'
   reveal()
   return
  }
  pending=true
  try{
   if(active())await (d.exitFullscreen||d.webkitExitFullscreen).call(d)
   else if(root.requestFullscreen)await root.requestFullscreen({navigationUI:'hide'})
   else if(root.webkitRequestFullscreen)await root.webkitRequestFullscreen()
   else throw Error()
  }catch{
   sync()
   if(!initial)button.textContent='请使用浏览器的全屏功能'
   reveal()
  }finally{pending=false}
 }
 const change=()=>{
  sync()
  if(active()){
   button.blur()
   d.body.classList.remove('controlAwake')
  }else reveal()
 }
 button.onclick=e=>{if(e.detail<2)toggle()}
 d.addEventListener('fullscreenchange',change)
 d.addEventListener('webkitfullscreenchange',change)
 d.addEventListener('pointermove',reveal,{passive:true})
 d.addEventListener('pointerdown',reveal,{passive:true})
 d.addEventListener('dblclick',e=>{if(!e.target.closest('button'))toggle()})
 d.addEventListener('keydown',e=>{
  if(!e.defaultPrevented&&!e.isComposing&&!e.repeat&&!e.ctrlKey&&!e.altKey&&!e.metaKey&&e.key.toLowerCase()==='f'){
   e.preventDefault();toggle()
  }
 })
 sync()
 if(!active()){reveal();toggle(true)}
}

// Multiple native fullscreen transitions in the same window group must
// finish in order. Clearing the canvas below is always synchronous.
let pendingExit
export function closeOutput(w,d){
 try{
  if(w.closed||d&&w.document!==d)return
  // Retire the actual picture first, even if the browser keeps the tab.
  if(d){
   const video=d.querySelector('video')
   d.body.replaceChildren()
   if(video){video.pause();video.removeAttribute('src');video.load()}
  }
  const finish=()=>{
   outputScreens.delete(d)
   try{if(!w.closed&&(!d||w.document===d))w.close()}catch{}
  }
  // WebKit can leave a fullscreen popup stuck open if close() races
  // the transition back to a normal window.
  if(d?.fullscreenElement||d?.webkitFullscreenElement){
   const leave=async()=>{
    let timer
    try{
     if(w.closed||w.document!==d)return
     const timeout=new Promise(resolve=>{timer=setTimeout(resolve,1100)})
     await Promise.race([timeout,(d.exitFullscreen||d.webkitExitFullscreen).call(d)])
     if(w.closed||w.document!==d)return
     // Give the browser a paint opportunity to commit the fullscreen exit.
     await Promise.race([timeout,new Promise(resolve=>w.requestAnimationFrame(()=>w.requestAnimationFrame(resolve)))])
    }catch{}finally{clearTimeout(timer);finish()}
   }
   const task=pendingExit?pendingExit.then(leave,leave):leave()
   pendingExit=task
   task.finally(()=>{if(pendingExit===task)pendingExit=null})
  }else finish()
 }catch{}
}
