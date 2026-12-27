import {fullscreenOutput,closeOutput} from '../web/run/output-window.js'

// A local rehearsal projection. Pass only the three display values needed
// by the procedural scene. No document copy, RPC, history or second clock.
function labOutput(button,render,notice){
 let screen,last
 const style=/* OUTPUT_STYLE */ ''
 function status(on){
  button.setAttribute('aria-pressed',String(on))
  button.querySelector('span').textContent=on?'收回':'分屏'
  const label=on?'关闭独立舞台':'打开独立舞台'
  button.title=label
  button.setAttribute('aria-label',label)
 }
 function release(item){
  if(screen!==item)return
  screen=null;status(false)
 }
 function close(){
  if(!screen)return
  const item=screen
  release(item)
  closeOutput(item.win,item.doc)
 }
 function draw(){
  if(!screen||!last)return
  const item=screen
  try{
   if(item.win.closed||item.win.document!==item.doc)return release(item)
   render(...last,item.surface)
  }catch{
   close()
   notice('分屏已断开。可重新打开独立舞台。',true)
  }
 }
 button.onclick=e=>{
  if(e.detail>1)return
  if(screen){close();notice('独立舞台已关闭。');return}
  let win
  try{
   win=window.open('','_blank','popup,fullscreen=yes,resizable=yes,width='+window.screen.availWidth+',height='+window.screen.availHeight)
   if(!win)return notice('请允许打开弹窗，再点一次「分屏」。',true)
   const doc=win.document
   win.opener=null
   doc.documentElement.lang='zh-CN'
   doc.title='ZestLab Open · 独立舞台'
   const css=doc.createElement('style')
   css.textContent=style
   doc.head.append(css)
   const surface=doc.createElement('canvas')
   surface.setAttribute('aria-label','虚拟舞台 · 静音模拟')
   doc.body.replaceChildren(surface)
   const item=screen={doc,win,surface}
   win.addEventListener('pagehide',()=>release(item),{once:true})
   win.addEventListener('resize',()=>{if(screen===item)draw()})
   status(true)
   fullscreenOutput(doc)
   notice('独立舞台已打开。按 F 或双击舞台切换全屏。')
   draw()
  }catch{
   if(screen)close()
   else if(win)try{win.close()}catch{}
   notice('无法打开独立舞台，请检查浏览器的弹窗设置。',true)
  }
 }
 status(false)
 window.addEventListener('pagehide',close)
 return {update(ms,volume,lit){last=[ms,volume,lit];draw()},close}
}
