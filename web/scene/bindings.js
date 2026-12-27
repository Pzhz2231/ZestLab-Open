// Resolve references by stable IDs. Names only suggest a choice.
import {index} from '../score.js'

const stem=s=>s.normalize('NFC').trim().replace(/\.(mp4|webm|mp3|m4a|aac|flac|wav|jpe?g|webp|png)$/i,'').trim().toLowerCase()
export function pendingMedia(data){
 const tree=index(data),rows=[]
 for(const scene of tree.scenes)for(const track of scene.tracks||[])for(const clip of track.clips){
  if(clip.assetId===null&&clip.need)rows.push({scene,track,clip,num:tree.num(scene.id)})
 }
 return rows
}
export function fits(clip,asset){
 return asset?.kind===clip.kind&&(clip.kind==='image'||clip.outMs<=asset.ms)
}
export function suggestions(rows,assets){
 const groups=new Map(),result=new Map()
 const key=a=>a.kind+'/'+stem(a.name)
 for(const a of assets){
  const k=key(a)
  if(!groups.has(k))groups.set(k,[])
  groups.get(k).push(a)
 }
 for(const {clip} of rows){
  const candidates=groups.get(key(clip))||[]
  // Even if only one file covers the cut, two names still require a person.
  if(!stem(clip.name)||!candidates.length)continue
  const reason=candidates.length>1?'duplicate':fits(clip,candidates[0])?'match':'short'
  result.set(clip.id,{reason,asset:reason==='match'?candidates[0]:null})
 }
 return result
}
// A manual choice can be shared only by explicit request. Preserve overrides.
export function peers(rows,source,asset,chosen){
 const name=stem(source.name)
 if(!name||!fits(source,asset))return []
 return rows.filter(({clip})=>clip.id!==source.id&&!chosen.has(clip.id)&&
  stem(clip.name)===name&&fits(clip,asset)).map(({clip})=>clip.id)
}
export function applyBindings(draft,choices,validate){
 const rows=new Map(pendingMedia(draft).map(r=>[r.clip.id,r]))
 const assets=new Map(draft.assets.map(a=>[a.id,a]))
 const updates=[]
 for(const [id,assetId] of choices){
  const row=rows.get(id),asset=assets.get(assetId)
  if(!row||!fits(row.clip,asset))throw Error('片段或素材已变化，请重新核对')
  const next={...row.clip,assetId}
  delete next.need
  validate(row.track,next,asset)
  updates.push({row,assetId})
 }
 for(const {row,assetId} of updates){
  row.clip.assetId=assetId
  delete row.clip.need
 }
 return updates.map(({row:{clip,scene},assetId})=>({id:clip.id,name:clip.name,type:'clip',
  scene:scene.id,op:'bind',after:{kind:clip.kind,assetId}}))
}
