export const online=d=>d.silentMs<3000

export function receiptStatus(d,serverNow,elapsed,issue){
 if(!online(d))return 'offline'
 if(!d.route)return 'unassigned'
 if(!(d.ack>d.after))return 'waiting'
 const fresh=d.silentMs<1150&&d.age!=null&&d.age<1150&&
  serverNow-(d.ackAt||0)<1150&&elapsed<1150&&!issue
 return fresh?'received':'check'
}

export function screenSummary(statuses,issue){
 if(issue)return {caption:'输出待核对',health:'lost'}
 if(statuses.includes('offline'))return {caption:'屏幕离线',health:'lost'}
 const assigned=statuses.filter(status=>status!=='unassigned').length
 const received=statuses.filter(status=>status==='received').length
 if(!assigned)return {caption:statuses.length?'屏幕未分配':'屏幕 · 0',health:''}
 const checks=statuses.filter(status=>status==='check').length
 if(checks)return {caption:checks+'/'+assigned+' 屏待核对',health:'lost'}
 const waiting=statuses.filter(status=>status==='waiting').length
 if(waiting)return {caption:waiting+'/'+assigned+' 屏等待首帧',health:''}
 return {caption:received+'/'+assigned+' 屏已回执',health:'on'}
}
