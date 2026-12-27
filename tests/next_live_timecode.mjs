import assert from 'node:assert/strict'
import {parseCode,renderCode,mtcReceiver,decodeLTC,ltcReceiver,syncTracker} from '../web/run/smpte.js'
import {personalPrompt,actorNames} from '../web/production/crew-model.js'
function word(n,fps){
 const bits=Array(80).fill(0)
 let val=n
 for(let base=0;base<4;base++){
  const radix=[fps,60,60,24][base],field=val%radix
  val=Math.floor(val/radix)
  for(let i=0;i<4;i++){
   bits[16*base+i]=(field%10)>>i&1
   bits[16*base+8+i]=Math.floor(field/10)>>i&1
  }
 }
 bits.splice(64,16,...Array.from('0011111111111101',Number))
 bits[fps===25?59:27]=bits.filter(b=>b===0).length%2
 return bits
}
for(const rate of [24,25,30]){
 const value=parseCode('12:34:56:17',rate)
 assert.equal(value,((12*60+34)*60+56)*rate+17)
 assert.equal(renderCode(value,rate),'12:34:56:17')
 for(const text of ['24:00:00:00','12:61:00:00','12:55:60:00','12:34:56:'+rate,'x00:00:00:01'])assert.equal(parseCode(text,rate),null)
 const bits=word(value,rate)
 assert.equal(decodeLTC(bits,rate),value)
 bits[10]=1
 assert.equal(decodeLTC(bits,rate),null)
 const mtc=[]
 const quarter=mtcReceiver(rate,n=>mtc.push(n))
 const rateNibble=({24:0,25:2,30:6})[rate]
 for(const c of [1,1,8,3,2,2,12,rateNibble].map((part,i)=>part+(i<<4)))quarter([0xf1,c])
 assert.deepEqual(mtc,[value+2])
 for(const c of [0,16,32,49,64,80,96,116])quarter([0xf1,c])
 assert.equal(mtc.length,1)
 for(const hz of [44100,48000,96000]){
  let level=-.42,t=0,total=0
  const ltc=[],samples=[]
  const receive=ltcReceiver(hz,rate,f=>ltc.push(f))
  for(let n=value;n<value+47;n++)for(const bit of word(n,rate)){
   for(let k=0;k<=bit;k++){
    level*=-1
    total+=hz/(rate*80*(1+bit))
    while(t<Math.round(total)){samples.push(level);t++}
   }
  }
  for(let i=0;i<samples.length;i+=128)receive(samples.slice(i,i+128))
  assert.ok(ltc.length>=44)
  assert.equal(ltc.at(-1),value+45)
  assert.ok(ltc.every((n,i)=>n===ltc[0]+i))
  console.log('LTC',rate,hz,ltc.length,'forward frames')
 }
}
const cadence=syncTracker(25,1)
for(let i=0;i<6;i++)cadence.update(i,i*40)
assert.ok(cadence.locked(202))
assert.equal(cadence.locked(451),false)
assert.equal(cadence.update(40,480).locked,false)
assert.equal(cadence.update(41,480).locked,false)
const lines=['甲：序幕','乙：第二行','甲：尾声']
assert.equal(personalPrompt(lines,1,'甲').line,'尾声')
assert.deepEqual(actorNames([{note:lines.join('\n')}],{rows:{}}),['甲','乙'])
console.log('PASS clock range, non-drop validation, MTC ordering, lock loss, actor isolation')
