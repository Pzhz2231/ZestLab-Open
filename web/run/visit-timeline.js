// Read the in-memory events of one stopped conductor. Never use a path
// selection, a permit, a scene completion or a timer to invent an entrance.
// Return ids, counters and same-clock positions only, never interaction values.
const terminal=new Set(['done','stop','failure'])
const rehearsalFormat='zestlab.rehearsal-record/1'
const sceneKinds=new Set(['sceneStart','sceneEnd','sceneLeave'])
const systemId=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value)
const time=x=>Number.isSafeInteger(x)&&x>=0
const validStart=e=>e.kind==='sceneStart'&&e.scene&&e.id===e.scene&&Number.isSafeInteger(e.visit)&&e.visit>0
export function visitTimeline(log,visit,phase){
 const rows=[]
 const first=log[0]?.seq,last=log.at(-1)?.seq
 const clipped=first>1
 let previous=null,active=null,issues=0,starts=0,exits=0
 function issue(){
  issues++
  if(active)active.gap=true
 }
 for(const e of log){
  const gap=!Number.isSafeInteger(e.seq)||e.seq<1||previous&&e.seq!==previous.seq+1
  if(gap||exits)issue()
  previous=e
  if(e.kind==='showStart'){starts++;continue}
  if(terminal.has(e.kind))exits++
  if(e.kind==='sceneStart'){
   if(!validStart(e)){issue();active=null;continue}
   const prev=rows.at(-1)
   const separated=prev&&(prev.visit+1!==e.visit||!prev.left||active!==prev||gap)
   if(separated)issue()
   if(prev&&!separated&&!prev.gap)prev.next=e.scene
   active={seq:e.seq,visit:e.visit,scene:e.scene,show:time(e.show)?e.show:null,until:e.seq,
    waits:0,decisions:0,releases:0,ends:0,cuts:0,results:0,completed:false,
    arms:[],left:false,gap:false,span:null,next:null}
   rows.push(active)
   if(active.show===null)issue()
   continue
  }
  if(!active)continue
  if(e.visit!==active.visit||e.scene!==active.scene){
   // A failed attempt to enter a different scene has no successful start.
   if(!active.left||e.kind==='failure')issue()
   continue
  }
  active.until=e.seq
  switch(e.kind){
   case 'waiting':active.waits++;break
   case 'director':active.decisions++;break
   case 'interaction':active.results++;break
   case 'released':active.releases++;break
   case 'arm':if(e.id)active.arms.push(e.id);break
   case 'mediaEnd':active.ends++;break
   case 'cut':active.cuts++;break
   case 'sceneEnd':if(e.id===e.scene)active.completed=true;break
   case 'sceneLeave':
    if(e.id!==e.scene||active.left){issue();break}
    active.left=true
    if(time(e.show)&&time(active.show)&&e.show>=active.show)active.span=e.show-active.show
    else issue()
    break
   case 'stop':case 'failure':active.interrupted=true;break
  }
 }
 if(!clipped&&(starts!==1||log[0]?.kind!=='showStart'||rows[0]&&rows[0].visit!==1))issues++
 if(!Number.isSafeInteger(visit)||(rows.at(-1)?.visit||0)!==visit)issues++
 if(exits!==1||previous?.kind!==({finished:'done',stopped:'stop',error:'failure'})[phase])issue()
 if(active&&!active.left&&!active.interrupted)issue()
 for(const row of rows)if(row.gap)row.span=null
 return {rows,first,last,clipped,incomplete:clipped||issues>0}
}

// A user-selected export is a local reference, never an authenticated
// receipt. Keep no labels, free text, guest values, file handles or credentials.
export function readVisits(data,{project,revision,scenes,arms,signals}){
 const fail=()=>{throw Error('请选择排练或 Live 退场后导出的单份记录。')}
 if(!data||!Array.isArray(data.entries)||!data.entries.length||data.entries.length>10000)fail()
 if(data.project!==project||data.revision!==revision)throw Error('工程编号或修订不同。请打开对应的工程版本。')
 const {phase}=data,rehearsal=data.format===rehearsalFormat
 if(!['finished','stopped','error'].includes(phase))throw Error('记录还没有退场。请在结束或停止后再导出。')
 let prev=0,lastTime=-1
 const log=data.entries.map((e,i)=>{
  if(!e||typeof e.kind!=='string'||!Object.hasOwn(signals,e.kind)||!time(e.seq)||
     e.seq<=prev||!time(e.visit)||!time(e.show)||e.show<lastTime||
     (e.kind==='showStart'&&(i||e.seq!==1||e.visit!==0))||
     (['stop','done','failure'].includes(e.kind)&&i!==data.entries.length-1))fail()
  prev=e.seq;lastTime=e.show
  if(e.scene!==''&&!scenes.has(e.scene))throw Error('有场景不属于当前总谱，未对照。')
  const isScene=sceneKinds.has(e.kind),path=e.kind==='arm'
  // Rehearsals keep sequence continuity but omit branch and control IDs.
  if(isScene&&(!e.scene||e.id!==e.scene||!e.visit)||path&&(rehearsal?e.id!=='':!arms.has(e.id)))throw Error('进场编号或分支无法定位，请核对工程版本。')
  return {kind:e.kind,seq:e.seq,visit:e.visit,scene:e.scene,show:e.show,id:isScene||path?e.id:''}
 })
 const end=log.at(-1)
 if(end.kind!==({finished:'done',stopped:'stop',error:'failure'})[phase])fail()
 return {...visitTimeline(log,end.visit,phase),phase,rehearsal}
}

// Construct fresh objects from fixed fields. Never serialize the conductor,
// the score, raw event objects, user labels, decisions, wall time or media.
export function rehearsalRecord(run,signals){
 const doc=run?.graph?.doc,project=doc?.projectId,revision=doc?.revision
 if(!run?.terminal||!systemId(project)||!Number.isSafeInteger(revision)||revision<1||
    !Array.isArray(run.log)||!run.log.length||run.log.length>10000)throw Error('排练尚未结束或记录无法核对。')
 const scenes=new Set(run.graph.tree.scenes.map(s=>s.id).filter(systemId))
 const entries=Array.from(run.log,({kind,seq,visit,show,scene,id})=>({
  kind,seq,visit,show,scene,id:sceneKinds.has(kind)?id:''
 }))
 const record={format:rehearsalFormat,project,revision,phase:run.phase,entries}
 // Validate exactly what the local reader will receive. A missing prefix
 // stays missing, including its original sequence numbers and visit counts.
 const report=readVisits(record,{project,revision,signals,scenes,arms:new Set()})
 if(entries.at(-1).visit!==run.visit)throw Error('本轮进场次数无法核对。')
 return {record,incomplete:report.incomplete}
}

export function downloadRehearsal(run,signals,status,warn){
 let url
 try{
  const {record,incomplete}=rehearsalRecord(run,signals)
  const file=new Blob([JSON.stringify(record)+'\n'],{type:'application/json'})
  const link=document.createElement('a')
  url=URL.createObjectURL(file)
  link.href=url
  link.download='ZestLab-排练记录-修订'+record.revision+'.json'
  link.click()
  status.textContent=incomplete?'已请求下载 · 记录有缺段':'已请求下载排练记录'
 }catch{
  warn('未能导出排练记录。请先保留本轮窗口，核对退场状态和浏览器下载权限。')
 }finally{
  if(url)setTimeout(()=>URL.revokeObjectURL(url),2000)
 }
}

export function compareVisits(report,plan){
 if(!plan?.length||report.incomplete)return null
 const rows=report.rows
 const first=rows.findIndex((r,i)=>r.scene!==plan[i])
 // No relabelling after a divergence. A planned scene beyond a manual
 // stop was not observed. It isn't evidence for an alternative route.
 if(first>=0)return {kind:'different',index:first}
 if(rows.length===plan.length)return {kind:report.phase==='finished'?'same':'stopped',index:rows.length}
 return {kind:report.phase==='finished'?'short':'stopped',index:rows.length}
}
