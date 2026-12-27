// A plan is an ordered list of scene visits, never a set of player commands.
// The digest covers the editor model in both windows, not package bytes.
const format='zestlab.rehearsal-route/1'
const limit=4096
export async function fingerprint(source){
 if(!crypto.subtle)throw Error('请在本机地址核对路线。')
 const normalized=JSON.stringify(source,(key,value)=>{
  if(!value||typeof value!=='object'||Array.isArray(value))return value
  return Object.fromEntries(Object.keys(value).sort().map(k=>[k,value[k]]))
 })
 const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(normalized))
 return Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('')
}
export async function routeFile(data,project,revision,visits){
 if(!visits.length||visits.length>limit)throw Error('进场次数不在对照单可记录范围内。')
 const model=await fingerprint(data)
 return JSON.stringify({format,project,revision,model,visits})+'\n'
}
async function read(file,graph){
 if(file.size>262144)throw Error('对照单过大，请选择 Studio 导出的路线文件。')
 let sheet
 try{sheet=JSON.parse(await file.text())}catch{throw Error('无法读取对照单，请重新导出。')}
 if(sheet?.format!==format||Object.keys(sheet).length!==5||!Array.isArray(sheet.visits)||
    !sheet.visits.length||sheet.visits.length>limit)throw Error('请选择完整的 .zestroute.json 对照单。')
 const {doc}=graph
 if(sheet.project!==doc.projectId||sheet.revision!==doc.revision)throw Error('不是这份工程的修订 '+doc.revision+'，未载入。')
 const index=new Set(graph.tree.scenes.map(s=>s.id))
 if(sheet.visits.some(id=>typeof id!=='string'||!index.has(id)))throw Error('有场景无法定位，未载入。')
 const data={name:doc.name,description:doc.content.description,nodes:doc.content.score.nodes,assets:doc.assetRefs||[]}
 if(sheet.model!==await fingerprint(data))throw Error('工程内容不一致，未载入。')
 return sheet.visits
}

export function routeReader(root){
 const panel=document.createElement('details')
 panel.className='routeReader'
 panel.innerHTML='<summary><span>排练对照</span><small>选取路线</small></summary>'+
  '<div class="rrNote" hidden></div><div class="rrTools"><input type="file" accept=".json" hidden><button type="button">打开对照单</button><button type="button" hidden>移除</button></div>'+
  '<p role="status"></p><div class="rrRows"></div><small>仅比对本轮进场顺序。计划不控制选路，也不能证明屏幕出画。</small>'
 root.append(panel)
 const [load,clear]=panel.querySelectorAll('button')
 const field=panel.querySelector('input'),status=panel.querySelector('p'),rows=panel.querySelector('.rrRows')
 const badge=panel.querySelector('summary small')
 const note=panel.querySelector('.rrNote')
 let lastVisit=-1
 let plan=null,host=null,epoch=0,stamp=''
 function empty(message){
  ++epoch;plan=null;stamp='';field.value='';load.disabled=false;clear.hidden=true
  status.textContent=message
  rows.replaceChildren()
  badge.textContent='选取路线'
  panel.removeAttribute('data-state')
 }
 const label=id=>{
  const node=host.graph.find(id)
  return node?.type==='scene'?host.graph.tree.num(id)+' · '+node.name:'未知场景'
 }
 function line(what,value){
  const row=document.createElement('div'),k=document.createElement('span')
  k.textContent=what;row.append(k,value);return row
 }
 function refresh(){
  if(!plan||!host)return
  const {log,phase,visit}=host
  const key=[phase,visit,log[0]?.seq,log.at(-1)?.seq].join('/')
  if(stamp===key)return
  stamp=key
  const actual=log.filter(e=>e.kind==='sceneStart')
  const n=actual.length,m=plan.length,finished=phase==='finished'
  const missing=log.some((e,i)=>e.seq!==i+1)||actual.some((e,i)=>e.visit!==i+1||e.id!==e.scene)||
   n!==visit||(phase!=='prepared'&&log.filter(e=>e.kind==='showStart').length!==1)
  const diverged=actual.findIndex((e,i)=>e.scene!==plan[i])
  const latest=actual.at(-1)
  const different=diverged!==-1||finished&&n!==m
  panel.dataset.state=missing?'gap':different?'different':'follow'
  badge.textContent=missing?'记录不全':different?'顺序有差异':n+' / '+m+(finished?' · 已结束':' · 已进场')
  const pair=[]
  if(latest)pair.push(line('上次进入',label(latest.id)+'　#'+latest.seq))
  if(missing)pair.push(line('待核对','本轮进场记录不全，无法逐场对应。'))
  else if(diverged!==-1){
   const entered=actual[diverged]
   pair.push(line('首处差异','第 '+(diverged+1)+' 次进场'),
    line('原计划',diverged<m?label(plan[diverged]):'已走完计划'),
    line('实际进入',label(entered.scene)+'　#'+entered.seq))
  }else if(n<m)pair.push(line(host.terminal?'未进入':'计划下一场',label(plan[n])))
  else pair.push(line('顺序一致',finished?'演出已结束。':host.terminal?'演出已中断。':'已进入计划末场。'))
  rows.replaceChildren(...pair)
 }
 function update(run){
  if(host?.graph?.doc!==run?.graph?.doc){
   // A newly attached execution window has its own locked document. Do not
   // inherit the old comparison just because the revision numbers coincide.
   lastVisit=-1
   empty(host&&plan?'执行窗口已更换，请重新核对。':'在 Studio 的演出准备中推演到结束，再保存对照单。')
  }
  host=run;panel.hidden=!host
  if(host&&host.visit!==lastVisit){
   lastVisit=host.visit
   const entered=host.log.findLast(e=>e.kind==='sceneStart'&&e.visit===lastVisit&&e.scene===e.id)
   const text=entered&&host.graph.find(entered.id)?.note?.trim()
   note.hidden=!text
   note.textContent=text?'第 '+host.graph.tree.num(entered.id)+' 场笔记　'+text:''
  }
  refresh()
 }
 load.onclick=()=>{field.value='';field.click()}
 clear.onclick=()=>{empty('已移除本窗的排练对照。');load.focus({preventScroll:true})}
 field.onchange=async()=>{
  const file=field.files[0]
  if(!file||!host)return
  empty('核对工程与修订…')
  const token=epoch
  load.disabled=true
  try{
   const ids=await read(file,host.graph)
   if(token!==epoch)return
   plan=ids
   status.textContent='修订 '+host.graph.doc.revision+' · 计划进场 '+ids.length+' 次'
   clear.hidden=false
   refresh()
  }catch(error){if(token===epoch)empty(error.message)}
  finally{if(token===epoch)load.disabled=false}
 }
 panel.hidden=true
 return update
}
