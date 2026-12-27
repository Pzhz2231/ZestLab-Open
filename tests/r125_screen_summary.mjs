import assert from 'node:assert/strict'
import {receiptStatus,screenSummary} from '../web/run/screen-receipts.js'

const screen={route:'program',generation:2,silentMs:0,ack:20,after:19,age:20,ackAt:1000}
const status=(changes={}, elapsed=0, issue='')=>receiptStatus({...screen,...changes},1000,elapsed,issue)
assert.equal(status(),'received')
assert.equal(status({ack:19}),'waiting')
assert.equal(status({ack:18}),'waiting')
assert.equal(status({silentMs:1150}),'check')
assert.equal(status({age:1150}),'check')
assert.equal(status({ackAt:0,age:null}),'check')
assert.equal(status({},1150),'check')
assert.equal(status({silentMs:3000}),'offline')
assert.equal(status({route:null}),'unassigned')
assert.equal(screenSummary(['received','unassigned'],'').caption,'1/1 屏已回执')
assert.equal(screenSummary(['unassigned'],'').caption,'屏幕未分配')
assert.equal(screenSummary(['received','received'],'').health,'on')
assert.match(screenSummary(['received','waiting'],'').caption,/等待首帧/)
assert.match(screenSummary(['received','check'],'').caption,/待核对/)
assert.deepEqual(screenSummary(['received','received','check'],''),{caption:'1/3 屏待核对',health:'lost'})
assert.equal(screenSummary(['received','offline'],'').caption,'屏幕离线')
assert.equal(screenSummary(['offline'],'fault').caption,'输出待核对')
console.log('Read-only component state cases passed')
