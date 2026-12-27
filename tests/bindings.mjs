import assert from 'node:assert/strict'
import {pendingMedia,suggestions,peers,applyBindings} from '../web/scene/bindings.js'

const clip=(id,name,kind='video',outMs=2100)=>({
 id,name,kind,start:0,assetId:null,need:{purpose:'底图'},inMs:100,outMs,length:outMs-100,
 fadeIn:10,fadeOut:40,loop:'none',hold:false,gain:88
})
const scene=(id,clips)=>({type:'scene',id,name:'同名场',tracks:[{id:'track-'+id,clips}]})
const asset=(id,name,kind='video',ms=2100)=>({id,name,kind,ms,version:1})
const source=clip('one',' 港口.MP4 '),target=clip('two','港口'),locked=clip('manual','港口')
const data={nodes:[
 scene('start',[source]),
 {type:'branch',id:'fork',arms:[
  {id:'east',nodes:[scene('east1',[target,clip('short','日出'),clip('long','港口','video',3000)])]},
  {id:'west',nodes:[scene('west1',[locked,clip('image','港口.PNG','image',0),clip('unknown','潮水')])]}
 ]}],
 assets:[asset('main','港口'),asset('alt','港口.webm','video',2000),asset('dawn','日出','video',2050),
         asset('still','港口','image',0),asset('other','潮汐')]
}
const original=structuredClone(data)
const rows=pendingMedia(data),m=suggestions(rows,data.assets)
assert.equal(rows.find(r=>r.clip===target).num,'02')
assert.equal(rows.find(r=>r.clip===locked).num,'03')
assert.deepEqual(m.get('one'),{reason:'duplicate',asset:null})
assert.deepEqual(m.get('short'),{reason:'short',asset:null}) // longer than length, shorter than out
assert.equal(m.get('image').asset.id,'still')
assert.equal(m.has('unknown'),false)
assert.equal(suggestions(rows,[data.assets[0]]).get('one').asset.id,'main')
const selected=new Map([['one','main'],['manual','other']])
assert.deepEqual(peers(rows,source,data.assets[0],selected),['two'])
for(const pair of [['stale','main'],['short','dawn'],['image','main'],['two','removed']]){
 assert.throws(()=>applyBindings(data,new Map([...selected,pair]),()=>{}))
 assert.deepEqual(data,original)
}
assert.throws(()=>applyBindings(data,selected,(_,c)=>{if(c.id==='manual')throw Error('invalid')}))
assert.deepEqual(data,original)
const changes=applyBindings(data,selected,(_,c)=>assert.ok(!('need' in c)))
assert.deepEqual(changes.map(c=>[c.id,c.scene,c.after.assetId]),[['one','start','main'],['manual','west1','other']])
assert.equal(pendingMedia(data).length,rows.length-2)
assert.deepEqual(target,clip('two','港口'))
assert.equal(source.fadeOut,40)
assert.equal(locked.assetId,'other')
console.log('OK: nested references, duplicate, short source, image, manual override, partial selection, atomic rejection')
