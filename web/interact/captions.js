// Program and the independent display use the same normalized slot geometry.
// One Q&A post may use a larger band; adjacent comment slots must never shift.
const graphemes=typeof Intl.Segmenter==='function'?new Intl.Segmenter():null
const punctuation=/^[，、。！？：；）》”’.,!?;:\s]/u
function wrap(ctx,text,limit,maxRows){
 if(ctx.measureText(text).width<=limit)return [text]
 const parts=graphemes?[...graphemes.segment(text)].map(x=>x.segment):Array.from(text)
 let first=0
 const rows=[]
 while(first<parts.length&&rows.length<maxRows){
  let lo=first,hi=parts.length
  while(lo<hi){
   const at=Math.ceil((lo+hi)/2)
   if(ctx.measureText(parts.slice(first,at).join('')).width<=limit)lo=at
   else hi=at-1
  }
  if(lo<=first)return
  if(lo<parts.length){
   // Balance this line against the remaining text. Fall back to a full
   // line when the other rows need all of the remaining space.
   const left=maxRows-rows.length
   const full=ctx.measureText(parts.slice(first).join('')).width
   const ideal=Math.round((parts.length-first)/Math.min(left,Math.ceil(full/limit)))+first
   if(ideal<lo&&ctx.measureText(parts.slice(ideal).join('')).width<=(left-1)*limit)lo=ideal
   if(lo>first+1&&punctuation.test(parts[lo]))lo--
  }
  rows.push(parts.slice(first,lo).join(''))
  first=lo
 }
 if(first===parts.length)return rows
}
export function caption(ctx,w,h,p,v,reduce,question=false){
 const scroll=!question&&v.placement==='scroll'&&!reduce
 const edge=v.placement==='scroll'?v.region:v.placement
 const face={serif:'serif',mono:'monospace',sans:'system-ui, sans-serif'}[v.font]||'system-ui, sans-serif'
 const y=h*(question?(edge==='bottom'?.84:edge==='middle'?.5:.16):
  (edge==='bottom'?.925:edge==='middle'?.36:.075)+(edge==='bottom'?-1:1)*p.slot*.102)
 const limit=w*.865
 const height=h*(question?.22:.094)
 const maxSize=Math.max(1,Math.floor(h*(question?.052:.042)))
 let rows,size=maxSize
 for(;size>=1;size--){
  ctx.font='600 '+size+'px '+face
  if(scroll){rows=[p.text];break}
  const count=Math.min(question?5:2,Math.floor(height/(size*1.22)))
  rows=wrap(ctx,p.text,limit,count)
  if(rows)break
 }
 return {rows:rows||[p.text],size:Math.max(1,size),face,y,scroll,width:ctx.measureText(p.text).width}
}
export function edgeColor(hex){
 const [r,g,b]=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16))
 return .2126*r+.7152*g+.0722*b<115?'#f5f7fa':'#12151a'
}

// Shared by the two screen renderers. Never substitute preset percentages
// for a missing tally, even in a locally generated display sample.
export function validStageShares(shares,count){
 return Array.isArray(shares)&&shares.length===count&&count>=2&&count<=12&&
  shares.every(n=>Number.isInteger(n)&&n>=0&&n<=100)&&shares.reduce((sum,n)=>sum+n,0)===100
}
export function publishedStageShares(s){
 return s.kind==='vote'&&s.phase==='published'&&validStageShares(s.stageShares,s.options.length)?s.stageShares:null
}
