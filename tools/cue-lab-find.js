import {indexCues,indexClipCues} from '../web/scene/cue-search.js'

// A read-only cursor over the authored score. It never seeks a running
// conductor and does not enter the document or the edit history.
export function cueLocator({q,stamp,edit,running}){
 const list=q('#rows'),rail=q('.over'),search=q('#query'),box=q('#findBox')
 const open=q('#find'),hint=q('#hint'),empty=q('#noCues')
 const linked=q('#linked')
 const intro='点片段名查关联，点时间轴定位 Cue。'
 let lanes=[],scope=null,restore=null
 let entries=[],hits=[],index=0,locked=false,gesture=null,priorTop=0
 const description=i=>entries[i].time+' · '+entries[i].name+' · '+entries[i].mode
 function mark(i,reveal=true){
  if(!entries[i]||locked)return
  entries[index]?.row.removeAttribute('data-picked')
  entries[index]?.pin.removeAttribute('data-picked')
  index=i
  const {row,pin}=entries[i]
  row.dataset.picked=pin.dataset.picked=''
  for(const lane of lanes)lane.el.toggleAttribute('data-target',lane.ids.has(entries[i].id))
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
  for(const lane of lanes)lane.el.removeAttribute('data-target')
  entries[index].row.removeAttribute('data-picked')
  entries[index].pin.removeAttribute('data-picked')
 }
 function setScope(next){
  scope=next
  linked.hidden=!next
  linked.querySelector('span').textContent=next?.name||''
  for(const lane of lanes)lane.button.setAttribute('aria-pressed',String(next===lane))
  search.setAttribute('aria-label',next?'在「'+next.name+'」的关联 Cue 中查找':'查找 Cue')
  search.placeholder=next?'筛选关联 Cue':'名称、时间或动作'
  empty.textContent=next?'这个片段没有匹配的 Cue。清空搜索词，或移除片段筛选。':'没找到匹配的 Cue。试试「GO」或「潮声」。'
 }
 function filter(preferred){
  const tokens=search.value.trim().toLowerCase().split(/\s+/)
  hits=[]
  entries.forEach(({id,text,row,pin},i)=>{
   const visible=(!scope||scope.ids.has(id))&&tokens.every(term=>text.includes(term))
   row.hidden=!visible
   pin.toggleAttribute('data-faded',!visible)
   if(visible)hits.push(i)
  })
  empty.hidden=!!hits.length
  list.hidden=!hits.length
  if(!hits.length){
   clear();q('#matches').textContent='0 项'
  }else mark(hits.includes(preferred)?preferred:hits[0])
 }
 function close(returnFocus=false){
  if(box.hidden)return
  const origin=scope?.button||open
  restore=null;setScope(null)
  search.value='';box.hidden=empty.hidden=true;list.hidden=false
  q('#order').hidden=q('#cueActions').hidden=false
  open.setAttribute('aria-expanded','false')
  for(const {row,pin} of entries){row.hidden=false;pin.removeAttribute('data-faded')}
  hits=entries.map((_,i)=>i)
  clear();list.scrollTop=priorTop
  hint.textContent=intro
  if(returnFocus){
   origin.focus({preventScroll:true,focusVisible:true})
   origin.scrollIntoView({block:'nearest'})
  }
 }
 function show(lane=null){
  if(locked||running()||q('#edit').open)return
  const fromList=box.hidden
  if(lane){
   if(lane===scope)return leaveScope()
   if(!scope&&!fromList)restore={query:search.value,index,top:list.scrollTop}
   setScope(lane);search.value=''
  }
  if(fromList){
   priorTop=list.scrollTop
   q('#order').hidden=q('#cueActions').hidden=true
   box.hidden=false;open.setAttribute('aria-expanded','true')
  }
  hint.textContent=scope?'仅看「'+scope.name+'」　↑ ↓ 选择，回车编辑。':'↑ ↓ 选择匹配项，回车编辑。'
  if(lane||fromList)filter()
  search.focus({preventScroll:true});search.select()
  if(matchMedia('(max-width:900px)').matches)box.closest('.list').scrollIntoView({block:'start'})
 }
 function leaveScope(){
  if(!restore)return close(true)
  const previous=restore;restore=null
  setScope(null);search.value=previous.query;filter(previous.index)
  list.scrollTop=previous.top
  show()
 }
 linked.onclick=()=>{
  restore=null;setScope(null);filter(index);show()
 }
 open.onclick=()=>show()
 q('#dismiss').onclick=()=>close(true)
 search.oninput=()=>filter()
 document.addEventListener('keydown',e=>{
  if(e.isComposing||q('#edit').open||locked||e.defaultPrevented)return
  if((e.metaKey||e.ctrlKey)&&!e.altKey&&e.key.toLowerCase()==='k'){
   e.preventDefault();show();return
  }
  if(box.hidden)return
  if(e.key==='Escape'){e.preventDefault();if(scope)leaveScope();else close(true);return}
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
  const links=indexClipCues(labels)
  lanes=[...q('#lanes').querySelectorAll('[data-clip]')].map(el=>{
   const button=el.querySelector('button'),name=button.textContent
   const ids=new Set((links.get(el.dataset.clip)||[]).map(link=>link.id))
   const lane={el,button,name,ids}
   button.type='button'
   button.title='查看「'+name+'」关联的 '+ids.size+' 个 Cue'
   button.setAttribute('aria-label',button.title)
   button.setAttribute('aria-controls','rows')
   const badge=document.createElement('span')
   badge.textContent=String(ids.size)
   button.append(badge)
   button.onclick=()=>show(lane)
   return lane
  })
  setScope(null)
  entries=score.points.map((point,i)=>{
   const {terms,time}=labels.get(point.id),row=list.children[i],button=row.querySelector('button')
   const mode=button.querySelector('.cueState').textContent
   const text=[terms,time,mode,button.title].join(' ').toLowerCase()
   return {id:point.id,name:point.name,time,mode,text,row,button,pin:q('#pins').children[i]}
  })
  hits=entries.map((_,i)=>i)
  rail.setAttribute('aria-valuemax',entries.length)
  mark(0,false);clear()
 }
 function controls(active){
  if(active&&!locked){close();clear();gesture=null}
  locked=active
  for(const lane of lanes)lane.button.disabled=active
  open.disabled=active;rail.tabIndex=active?-1:0
  rail.setAttribute('aria-disabled',String(active))
  if(active)hint.textContent='试排中。停止后可继续编辑。'
  else if(box.hidden)hint.textContent=intro
 }
 return {bind,controls}
}
