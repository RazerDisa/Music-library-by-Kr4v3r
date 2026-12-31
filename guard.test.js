import test from 'node:test'
import assert from 'node:assert/strict'
import {createGuard} from './index.js'
const row={artists:'Лес',title:'Полёт',keys:['a:1','b:2'],action:'block',reason:'test'}
const db={version:1,tracks:[row,{...row,keys:['a:3'],action:'allow'}],terms:['красный флаг']}
const check=createGuard(db)
test('catalog',()=>createGuard())
for(const [key,action] of [['a:1','block'],['b:2','block'],['a:3','allow'],['new','review']])
  test(key,()=>assert.equal(check({...row,key,title:'ПОЛЕТ!'}).action,action))
test('different artist',()=>assert.equal(check({...row,key:'other',artists:'Море'},{strict:false}).action,'unknown'))
test('lyrics',()=>assert.equal(check({key:'new'},{lyrics:'Красный, флаг!'}).action,'block'))
test('word boundary',()=>assert.equal(check({key:'new'},{lyrics:'красный флагман'}).action,'review'))
test('duplicate',()=>assert.throws(()=>createGuard({...db,tracks:[row,row]})))
const live=createGuard()
test('exact ID even if renamed',()=>assert.equal(live({key:'youtube:gG_dA32oH44'}).action,'block'))
test('RU and EN',()=>{
  for(const lyrics of ['НИГГЕР!', 'FaGGoT','ни\u200bггер']) assert.equal(live({key:'yandex:1'},{lyrics}).action,'block')
})
test('variant requires review',()=>assert.equal(live({key:'vk:1',artists:'Dire Straits',title:'Money for Nothing (Radio Edit)'},{strict:false}).action,'review'))
test('different band',()=>assert.equal(live({key:'vk:2',artists:'Other',title:'Fall'},{strict:false}).action,'unknown'))
import {readFileSync} from 'node:fs'
const catalog=JSON.parse(readFileSync(new URL('./catalog.json',import.meta.url)))
test('every blocked upload has matching source and survives renaming',()=>{
  for(const row of catalog.tracks.filter(r=>r.action==='block')){
    const url=new URL(row.source)
    for(const key of row.keys){
      assert.match(key,/^youtube:[\w-]{11}$/)
      assert.equal(key,'youtube:'+url.searchParams.get('v'))
      assert.equal(live({key,title:'new',artists:'new'}).action,'block')
    }
  }
})
const probe=(artists,title)=>live({key:'vk:4_9',artists,title},{strict:false}).action
test('all review rows are reachable and have sources',()=>{
  for(const row of catalog.review){
    assert.equal(new URL(row.source).protocol,'https:')
    assert.equal(probe(row.artists,row.title),'review',row.title)
  }
})
test('metadata variants and false positives',()=>{
  assert.equal(probe('Beyonce','Heated (Clean Edit)'),'review')
  assert.equal(probe('Другой канал','Ленинград — Выборы (Клип)'),'review')
  assert.equal(probe('Eminem Tribute Band','Fall'),'unknown')
  assert.equal(probe('Eminem','Fall Livewire'),'unknown')
  assert.equal(probe('Eminem','Rap God (Official Video)'),'review')
})
test('approved ID wins over version check',()=>{
  const clean={artists:'Eminem',title:'Fall',keys:['test:1'],reason:'clean',action:'allow'}
  const guard=createGuard({...catalog,tracks:[...catalog.tracks,clean]})
  assert.equal(guard({...clean,key:'test:1'}).action,'allow')
})
