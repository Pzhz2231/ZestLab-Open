import assert from 'node:assert/strict'
import {scene,branch,arm} from '../web/score.js'
import {uuid} from '../web/api.js'
const {votePlan,voteLinks}=await import('../web/studio-focus/arrange.js')
const poll=output=>({type:'control',id:uuid(),action:'director',name:'方向',note:'',
 interaction:{kind:'vote',title:'去哪里',options:['北','南','西'],output}})
const old=scene('同名'),current=scene('同名'),target=scene('共用终场')
const other=poll('方向'),vote=poll('方向')
old.nodes.push(other)
current.nodes.push(vote)
const fork=branch()
fork.mode='variable'
fork.arms=['方向 == A','天气 != B','else'].map((condition,i)=>({...arm('路径'+i),condition,nodes:[scene('同名')]}))
const source={nodes:[old,current,fork,target]}
const saved=structuredClone(source)
const plan=votePlan(source,vote.id)
assert.match(plan.reason,/共用/)
assert(!plan.mapping)
assert(plan.options.every(r=>r.issue==='还需要其他变量'&&!r.target))
const links=voteLinks(source,vote.id)
assert.deepEqual(links.map(x=>x.id),[other.id,...fork.arms.map(a=>a.id),vote.id])
assert.deepEqual(links.map(x=>x.field),['output','condition','condition','condition','output'])
assert.match(links[0].description,/01 · 同名/)
assert.match(links[2].description,/天气 != B.*04 · 同名/)
assert.deepEqual(source,saved)
fork.arms[0].condition='方向 == '
assert.throws(()=>votePlan(source,vote.id))
assert(voteLinks(source,vote.id).some(x=>x.id===fork.arms[0].id))
fork.mode='manual'
assert(voteLinks(source,vote.id).some(x=>x.field==='branchType'&&x.id===fork.id))
source.nodes.splice(2,1)
const jump={type:'control',id:uuid(),action:'jump',name:'选场',relation:{trigger:'condition',test:'方向 == A',effect:'enter',target:target.id}}
current.nodes.push(jump)
const found=voteLinks(source,vote.id).find(x=>x.id===jump.id)
assert.equal(found.field,'test')
assert.match(found.description,/方向 == A.*03 · 共用终场/)
assert.equal(votePlan(source,vote.id).options[0].target.id,target.id)
assert.deepEqual(voteLinks(source,'absent'),[])
console.log('PASS • duplicate names, shared outputs, mixed, invalid and manual arms, conditional target and read-only inspection')
