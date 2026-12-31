import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {createScout} from './scout.js'
import {createGuard} from './index.js'

function setup(t) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'scout-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  return {file:path.join(dir,'events.jsonl'),guard:createGuard({version:1,terms:['тест'],tracks:[]}),log:{warn(){},error(){}}}
}
const tr={source:'yandex',key:'yandex:123',title:'Песня',artists:'Автор',login:'private-user',url:'private-url'}
test('learn once, reload, search and forget without leaking private fields',t=>{
  const opts=setup(t)
  const hits=[]
  const a=createScout({...opts,onBlock:key=>hits.push(key)})
  a.inspect(tr,'тест',false)
  assert.equal(a.list().total,0)
  for(let i=0;i<2;i++) assert.equal(a.inspect(tr,'тест secret',true),'block')
  assert.deepEqual(hits,[tr.key])
  assert.doesNotMatch(fs.readFileSync(opts.file,'utf8'),/secret|тест|private/)
  const b=createScout(opts)
  assert.equal(b.inspect(tr),'block')
  const [row]=b.list('АВТОР').items
  assert.equal(row.field,'lyrics')
  assert.equal(b.forget(row.key,row.at-1),false)
  assert.equal(b.forget(row.key,row.at),true)
  assert.equal(createScout(opts).inspect(tr),'unknown')
})
test('metadata, valid source IDs only, no duplicate record for built-in bans',t=>{
  const opts=setup(t)
  const a=createScout(opts)
  for(const key of ['vk:-9_1','youtube:12345678901','yandex:123','vk:1_1_secret','yandex:bad']){
    a.inspect({...tr,title:'тест',source:key.split(':')[0],key},'',true)
  }
  a.inspect({...tr,title:'тест',key:'vk:1_3'},'',true)
  assert.equal(a.list().total,3)
  const built=createScout({file:opts.file})
  built.inspect({source:'youtube',key:'youtube:gG_dA32oH44'},'',true)
  assert.equal(built.list().total,3)
})
test('malformed lines cannot erase valid blocks',t=>{
  const opts=setup(t)
  fs.writeFileSync(opts.file,'{')
  createScout(opts).inspect(tr,'тест',true)
  const restored=createScout(opts)
  assert.ok(restored.list().warning)
  assert.equal(restored.inspect(tr),'block')
})
test('disk error retains live protection and shows warning',t=>{
  const opts=setup(t)
  const a=createScout(opts)
  fs.mkdirSync(opts.file)
  assert.equal(a.inspect(tr,'тест',true),'block')
  assert.equal(a.inspect(tr),'block')
  assert.ok(a.list().warning)
})
test('pagination',t=>{
  const a=createScout(setup(t))
  for(let i=1;i<=53;i++) a.inspect({...tr,key:'yandex:'+i},'тест',true)
  assert.equal(a.list().items.length,50)
  assert.equal(a.list('',50).items.length,3)
})
