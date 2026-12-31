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
