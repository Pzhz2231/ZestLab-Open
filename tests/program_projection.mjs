// Public interaction projection only repaints when content changes.
import assert from 'node:assert/strict'
import {projectText} from '../web/interact/program.js'

globalThis.matchMedia=()=>({matches:false})
globalThis.document={hidden:false,addEventListener(){},removeEventListener(){}}

const visual={placement:'bottom',speed:60,ink:'#54ffdf',font:'sans',region:'top',
  theme:'custom',accent:'#568fff',background:'#061929',artwork:false,breath:true,
  density:3,enter:'fade',exit:'fade',layout:'left',reveal:'rise',transparent:true}
const start=performance.now()
let lines=[],reads=0
const read=async()=>{
  reads++
  return {kind:'comment',phase:'open',title:'合成',question:false,visual,
    lines:lines.map(p=>({...p,age:Math.round(performance.now()-start)}))}
}
const paints=[]
const stop=projectText(read,draw=>{
  paints.push(draw)
  if(draw){
    const ctx={canvas:{width:1280,height:720},font:'',textAlign:'',textBaseline:'',
      lineWidth:0,lineJoin:'',strokeStyle:'',fillStyle:'',
      measureText:t=>({width:String(t).length*20}),strokeText(){},fillText(){}}
    draw(ctx)
  }
})
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
async function until(check,label){
  const end=Date.now()+3000
  while(!check()){
    if(Date.now()>end)throw Error('timeout: '+label)
    await sleep(20)
  }
}
await until(()=>reads>=2,'first polls')
assert.equal(paints.length,0)
lines=[{id:7,text:'把这片海寄给明天',slot:0}]
await until(()=>paints.length===1,'new line paint')
const shown=reads
// Several further polls with the same public content must not re-register.
await until(()=>reads>=shown+4,'unchanged polls')
assert.equal(paints.length,1)
lines=[]
await until(()=>paints.length===2,'clear on empty')
assert.equal(paints.at(-1),null)
lines=[{id:8,text:'第二条',slot:1}]
await until(()=>paints.length===3,'new content after clear')
assert.equal(typeof paints.at(-1),'function')
stop()
await sleep(30)
const settled=paints.length
await sleep(220)
assert.equal(paints.length,settled)
assert.equal(typeof stop.retire,'function')
console.log('PASS · unchanged projection polling keeps one registration; new, cleared and retired content update')
