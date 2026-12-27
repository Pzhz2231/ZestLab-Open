export const lineList=text=>String(text||'').split(/[\r\n]+/).map(s=>s.trim()).filter(Boolean)
export function eligible(scene){
 return (scene?.nodes||[]).filter(n=>n.action==='wait'&&!n.interaction&&n.relation?.target==='next'&&(!n.relation.effect||n.relation.effect==='next'))
}
export function currentWait(run,id){
 return run?.phase==='running'&&!run.pending&&!run.entering&&run.step===run.scene&&
  eligible(run.scene).some(n=>n.id===id)&&run.gates.some(g=>g.n.id===id&&g.state==='waiting')
}
export function parseCue(text){
 const m=String(text).match(/^\s*([^：:，。；？！,!?\r\n]{1,24})[：:]\s*(.+)$/u)
 if(!m||/^\d+$/.test(m[1])||m[2].startsWith('//'))return {speaker:'',line:text}
 return {speaker:m[1].trim(),line:m[2].trim()}
}
export function actorNames(scenes,plan){
 return [...new Set(scenes.flatMap(s=>lineList(plan.rows[s.id]?.text??s.note).map(s=>parseCue(s).speaker).filter(Boolean)))].slice(0,100)
}
export function personalPrompt(lines,position,who){
 const list=lines.map(parseCue)
 const mine=list.findIndex((cue,i)=>i>=position&&cue.speaker===who)
 if(mine<0)return {at:'本场台词完成',line:'等待下一场',next:''}
 const future=list.find((cue,i)=>i>mine&&cue.speaker===who)
 return {at:mine===position?'轮到你':('还有 '+(mine-position)+' 句'),line:list[mine].line,next:future?.line||''}
}
