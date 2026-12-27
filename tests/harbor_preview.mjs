// Run the Harbor page's inline controls with the real planner and a small
// in-memory document. The optional audience card must follow the same result.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {test} from 'node:test'
import {runInNewContext} from 'node:vm'
import {prepare,signals} from '../web/run/graph.js'
import {traceRoute} from '../web/run/draft-route.js'

const read=path=>readFileSync(new URL(path,import.meta.url),'utf8')
const score=JSON.parse(read('../examples/harbor.json'))
const template=read('../tools/preview.template.html').split('<script>')[1].split('</script>')[0]
 .replace('/* HARBOR_DOC */','project').replace('/* AUDIENCE_PAGE */','card')

function page(){
 const nodes=new Map()
 function element(){
  return {children:[],dataset:{},style:{},
   setAttribute(key,value){this[key]=value},
   replaceChildren(){this.children=[]},
   append(...items){this.children.push(...items)},
   querySelector(key){return q('#ticket '+key)}
  }
 }
 function q(key){
  if(!nodes.has(key))nodes.set(key,element())
  return nodes.get(key)
 }
 const buttons=['A','B'].map(choice=>({...element(),dataset:{choice}}))
 const document={querySelector:q,querySelectorAll:()=>buttons,createElement:element}
 const card={title:'归港',welcome:'等候',farewell:'谢幕',font:'sans'}
 const project=structuredClone(score)
 const env={document,project,card,prepare,traceRoute,signals}
 runInNewContext(template,env)
 return {q,buttons,project,env}
}

test('Harbor aborts clear the preceding route, selection, light and farewell',async()=>{
 const {q,buttons:[a,b],project}=page()
 for(const [change,expected,partial] of [
  [nodes=>{nodes[1].arms[1].condition='灯光 == C'},/没有匹配路径/,true],
  [nodes=>{nodes[1].arms[0].condition='灯光 == B'},/多个匹配结果/,true],
  [nodes=>{nodes[1].arms[1].condition='灯光 == B || A'},/请填写本地条件/,false],
  [nodes=>{nodes[2].id=nodes[0].id},/重复的对象标识/,false],
  [nodes=>{nodes[0].nodes=[]},/没有找到可用的投票节点|请填写开场变量/,false]
 ]){
  await a.onclick()
  assert.equal(q('.stage').dataset.vote,'A')
  assert.equal(q('#ticket p').textContent,'谢幕')
  change(project.content.score.nodes)
  await b.onclick()
  assert.equal(q('#state').textContent,'预演中止')
  assert.match(q('#note').textContent,expected)
  assert.equal(q('.stage').dataset.vote,'')
  assert.equal(q('#ticket p').textContent,'等候')
  assert.equal(a['aria-pressed'],'false')
  assert.equal(b['aria-pressed'],'false')
  assert.equal(q('#route').children.length,partial?1:0)
  assert.equal(q('#rows').children.some(row=>row.children[1].textContent==='演出结束'),false)
  project.content=structuredClone(score.content)
 }
 await b.onclick()
 assert.match(q('#state').textContent,/预演完成/)
 assert.equal(q('.stage').dataset.vote,'B')
 await q('#again').onclick()
 assert.equal(q('#state').textContent,'已停在投票节点')
})

test('a late rejection cannot replace a newer Harbor vote',async()=>{
 const {q,buttons:[a,b],env}=page()
 let reject
 env.traceRoute=()=>new Promise((_,fail)=>{reject=fail})
 const stale=a.onclick()
 env.traceRoute=traceRoute
 await b.onclick()
 reject(Error('stale'))
 await stale
 assert.match(q('#state').textContent,/预演完成/)
 assert.equal(q('.stage').dataset.vote,'B')
})
