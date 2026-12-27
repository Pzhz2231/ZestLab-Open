import {indexCues} from '../web/scene/cue-search.js'

// A read-only cursor over the authored score. It never seeks a running
// conductor and does not enter the document or the edit history.
export function cueLocator({q,stamp,edit,running}){
 const list=q('#rows'),rail=q('.over'),search=q('#query'),box=q('#findBox')
 const open=q('#find'),hint=q('#hint'),empty=q('#noCues')
 const intro='点选时间轴定位 Cue，或直接点列表编辑。'
 let entries=[],hits=[],index=0,locked=false,gesture=null,priorTop=0
 const description=i=>entries[i].time+' · '+entries[i].name+' · '+entries[i].mode
 function mark(i,reveal=true){
  if(!entries[i]||locked)return
  entries[index]?.row.removeAttribute('data-picked')
  entries[index]?.pin.removeAttribute('data-picked')
  index=i
  const {row,pin}=entries[i]
  row.dataset.picked=pin.dataset.picked=''
  rail.setAttribute('aria-valuenow',i+1)
  rail.setAttribute('aria-valuetext',description(i))
  if(!box.hidden)q('#matches').textContent=(hits.indexOf(i)+1)+' / '+hits.length
  if(!box.hidden&&matchMedia('(max-width:900px)').matches&&reveal)
   row.scrollIntoView({block:'nearest',inline:'nearest'})
  if(document.activeElement===rail)hint.textContent=description(i)+'　↵ 编辑'
  if(reveal&&!row.hidden){
   const r=row.getBoundingClientRect(),b=list.getBoundingClientRect()
   if(r.top<b.top+4)list.scrollTop+=r.top-b.top-4
   else if(r.bottom>b.bottom-4)list.scrollTop+=r.bottom-b.bottom+4
  }
 }
 function clear(){
  if(!entries[index])return
  entries[index].row.removeAttribute('data-picked')
  entries[index].pin.removeAttribute('data-picked')
 }
 function filter(){
  const tokens=search.value.trim().toLowerCase().split(/\s+/)
  hits=[]
  entries.forEach(({text,row,pin},i)=>{
   const visible=tokens.every(term=>text.includes(term))
   row.hidden=!visible
   pin.toggleAttribute('data-faded',!visible)
   if(visible)hits.push(i)
  })
  empty.hidden=!!hits.length
  list.hidden=!hits.length
  if(!hits.length){
   clear();q('#matches').textContent='0 项'
  }else mark(hits[0])
 }
 function close(returnFocus=false){
  if(box.hidden)return
  search.value='';box.hidden=empty.hidden=true;list.hidden=false
  q('#order').hidden=q('#cueActions').hidden=false
  open.setAttribute('aria-expanded','false')
  for(const {row,pin} of entries){row.hidden=false;pin.removeAttribute('data-faded')}
  hits=entries.map((_,i)=>i)
  clear();list.scrollTop=priorTop
  hint.textContent=intro
  if(returnFocus)open.focus({preventScroll:true})
 }
 function show(){
  if(locked||running()||q('#edit').open)return
  if(box.hidden){
   priorTop=list.scrollTop
   q('#order').hidden=q('#cueActions').hidden=true
   box.hidden=false;open.setAttribute('aria-expanded','true')
   hint.textContent='↑ ↓ 选择匹配项，回车编辑。'
   filter()
  }
  search.focus();search.select()
  if(matchMedia('(max-width:900px)').matches)box.closest('.list').scrollIntoView({block:'start'})
 }
 open.onclick=show
 q('#dismiss').onclick=()=>close(true)
 search.oninput=filter
 document.addEventListener('keydown',e=>{
  if(e.isComposing||q('#edit').open||locked||e.defaultPrevented)return
  if((e.metaKey||e.ctrlKey)&&!e.altKey&&e.key.toLowerCase()==='k'){
   e.preventDefault();show();return
  }
  if(box.hidden)return
  if(e.key==='Escape'){e.preventDefault();close(true);return}
  if(e.target!==search||!hits.length||e.altKey||e.ctrlKey||e.metaKey)return
  if(e.key==='Enter'){e.preventDefault();if(!e.repeat)edit(index)}
  if(['ArrowDown','ArrowUp'].includes(e.key)){
   e.preventDefault()
   mark(hits[(hits.indexOf(index)+(e.key==='ArrowDown'?1:-1)+hits.length)%hits.length])
  }
 })
 rail.onfocus=()=>{if(!locked){close();mark(index)}}
 rail.onblur=()=>{if(!locked)hint.textContent=intro}
 rail.onkeydown=e=>{
  if(locked||e.isComposing||e.altKey||e.ctrlKey||e.metaKey)return
  if(e.key==='Enter'||e.key===' '){
   e.preventDefault();if(!e.repeat)edit(index);return
  }
  const next={ArrowLeft:index-1,ArrowRight:index+1,ArrowUp:index+1,ArrowDown:index-1,
   Home:0,End:entries.length-1,PageUp:index+5,PageDown:index-5}[e.key]
  if(typeof next==='number'){e.preventDefault();mark(Math.min(entries.length-1,Math.max(0,next)))}
 }
 function nearest(x,cycle){
  const distance=entries.map(e=>Math.abs(e.pin.getBoundingClientRect().left-x))
  const d=Math.min(...distance),best=distance.indexOf(d)
  // A second tap cycles coincident marks without changing their authored time.
  const near=hits.filter(i=>distance[i]<=d+4&&distance[i]<=10)
  mark(cycle&&near.includes(index)?near[(near.indexOf(index)+1)%near.length]:best)
 }
 rail.onpointerdown=e=>{
  if(locked||e.button!==0||!e.isPrimary)return
  e.preventDefault()
  const cycle=rail===document.activeElement
  close();rail.focus({preventScroll:true})
  gesture={id:e.pointerId,x:e.clientX};rail.setPointerCapture(e.pointerId);nearest(e.clientX,cycle)
 }
 rail.onpointermove=e=>{
  if(gesture?.id!==e.pointerId||locked||!e.buttons||Math.abs(gesture.x-e.clientX)<2)return
  gesture.x=e.clientX;nearest(e.clientX,false)
 }
 rail.onlostpointercapture=()=>{gesture=null}
 list.addEventListener('focusin',e=>{
  const i=entries.findIndex(v=>v.button===e.target)
  if(i!==-1)mark(i,false)
 })
 const bind=score=>{
  close();locked=false;index=0
  const labels=indexCues([score.graph.first],ms=>stamp(ms,true))
  entries=score.points.map((point,i)=>{
   const {terms,time}=labels.get(point.id),row=list.children[i],button=row.querySelector('button')
   const mode=button.querySelector('.cueState').textContent
   const text=[terms,time,mode,button.title].join(' ').toLowerCase()
   return {name:point.name,time,mode,text,row,button,pin:q('#pins').children[i]}
  })
  hits=entries.map((_,i)=>i)
  rail.setAttribute('aria-valuemax',entries.length)
  mark(0,false);clear()
 }
 function controls(active){
  if(active&&!locked){close();clear();gesture=null}
  locked=active
  open.disabled=active;rail.tabIndex=active?-1:0
  rail.setAttribute('aria-disabled',String(active))
  if(active)hint.textContent='试排中。停止后可继续编辑。'
  else if(box.hidden)hint.textContent=intro
 }
 return {bind,controls}
}
