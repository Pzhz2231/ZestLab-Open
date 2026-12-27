// Small, closed data format for the offline example. Never accept arbitrary
// documents, scene graphs, URLs or executable plugins from imported files.
import {prepare} from './graph.js'
import {cuePassages} from '../scene/cue-passages.js'
import {Conductor} from './conductor.js'
import {silentPlayer} from './virtual.js'
import {clipPlan,markers} from '../scene/cue-plan.js'

const labTracks=[
 {id:'sea',name:'潮声',kind:'audio',start:0,length:8000,loop:'scene'},
 {id:'light',name:'灯塔',kind:'image',start:0,length:9000,loop:'none'}
]
const labCheck=(ok,message)=>{if(!ok)throw Error(message)}
const labShape=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).every(k=>keys.includes(k))
function labName(s){
 labCheck(typeof s==='string'&&s.trim()&&s.length<=40&&!/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(s),'名称须为 1 至 40 个可见字符')
 return s.trim()
}
function labAction(a){
 const clip=labTracks.find(c=>c.id===a?.clipId)
 labCheck(clip&&['play','stop','level','fade'].includes(a?.op),'只能使用潮声和灯塔的预设动作')
 const {clipId,op,value}=a
 const number=op==='fade'||op==='level'
 labCheck(labShape(a,number?['clipId','op','value']:['clipId','op']),'动作包含不支持的字段')
 if(!number)return {clipId,op}
 labCheck(clip.kind==='audio','只能调整潮声的音量')
 if(op==='fade')labCheck(Number.isInteger(value)&&value>=1&&value<=60000,'淡出时长须为 0.001 至 60 秒')
 else labCheck(Number.isInteger(value)&&value>=0&&value<=200,'音量须为 0 至 200 的整数')
 return {clipId,op,value}
}

export function labScore(input){
 labCheck(labShape(input,['title','format','cues'])&&input.format==='zestlab.cue-lab/1','请选择 Cue 排练台导出的 JSON 文件')
 labCheck(Array.isArray(input.cues)&&input.cues.length>0&&input.cues.length<=64,'每份排练单保留 1 至 64 个 Cue')
 const title=labName(input.title)
 const cues=input.cues.map(n=>{
  labCheck(labShape(n,['name','ms','mode','actions']),'请检查 Cue 字段')
  const {mode,ms}=n
  labCheck(Number.isInteger(ms)&&ms>=0&&ms<=600000,'时间位置须在 0 至 600 秒之间')
  labCheck(['auto','go','A','B'].includes(mode),'请选择触发方式')
  labCheck(Array.isArray(n.actions)&&n.actions.length<=2,'每个 Cue 最多包含两个动作')
  const actions=n.actions.map(labAction)
  labCheck(new Set(actions.map(a=>a.clipId)).size===actions.length,'请为每个片段保留一个动作')
  return {name:labName(n.name),ms,mode,actions}
 }).sort((a,b)=>a.ms-b.ms)
 const nodes=cues.map((row,i)=>({
  name:row.name,id:'cue'+i,type:'control',action:row.mode==='go'?'director':'event',
  relation:{source:null,trigger:'elapsed',seconds:row.ms/1000,effect:'cue',target:'next',condition:''},
  cue:{test:['A','B'].includes(row.mode)?'航线 == '+row.mode:'',actions:row.actions.map(a=>({
   op:a.op,clipId:a.clipId,...(a.op==='level'?{level:a.value/100}:a.op==='fade'?{ms:a.value}:{})
  }))}
 }))
 const tracks=[]
 for(const clip of labTracks){
  const owners=nodes.filter(n=>n.cue.actions.some(a=>a.clipId===clip.id&&a.op==='play'))
  labCheck(owners.length<=1,'「'+clip.name+'」已有起播点，请先移除原动作')
  if(nodes.some(n=>n.cue.actions.some(a=>a.clipId===clip.id)))tracks.push({id:'track-'+clip.id,clips:[{...clip}]})
 }
 const scene={id:'tide',type:'scene',name:title,tracks,nodes}
 const graph=prepare({content:{score:{nodes:[scene]}},revision:1})
 const points=markers(graph.first),plan=clipPlan(graph.first,points)
 return {document:{format:input.format,title,cues},graph,plan,points}
}

// Consume elapsed milliseconds in exact intervals, including any Cue or
// media boundary between two animation frames. Time spent waiting for GO
// keeps the sea moving. An explicit pause freezes both clocks.
export function labRehearsal(score,route){
 labCheck(['A','B'].includes(route),'请选择航线')
 const player=silentPlayer(score.graph)
 let review
 const run=new Conductor(score.graph,player,async()=>({simulation:true}),()=>review?.sample())
 review=cuePassages(run)
 let position=0
 function tick(ms){
  labCheck(Number.isSafeInteger(ms)&&ms>=0&&ms<=3600000,'无效时间间隔')
  if(run.phase!=='running')return
  const end=position+ms
  for(let i=0;i<512;i++){
   const before=player.changes
   const {frame,delta}=player.sample(run.index,position,position)
   run.frame(frame)
   if(run.terminal)return
   if(player.changes!==before)continue
   if(position>=end)return
   const next=run.markerLine[run.markerIndex]
   const wait=next&&!run.markerWait?Math.max(0,next.at-run.scoreTime()):Infinity
   const step=Math.min(end-position,delta,wait)
   if(step<=0)break
   position+=step
  }
  throw Error('时钟未能前进，请检查 Cue')
 }
 async function go(){
  if(run.phase!=='running'||run.pending)return false
  const id=run.markerWait?.g.n.id
  const ok=id?await run.approve(id):run.advance()
  if(ok)tick(0)
  return ok
 }
 run.start(null,new Map([['航线',route]]))
 tick(0)
 return {run,review,go,tick,level:id=>run.terminal?0:player.level(id)}
}
