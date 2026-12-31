import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {createNexus} from './nexus.js'

const token='a'.repeat(48)
const fixture={version:1,terms:['marker'],tracks:[{artists:'Test',title:'Song',reason:'sample',keys:['yandex:5544'],action:'block'}],review:[]}
const send=obj=>new Response(JSON.stringify(obj))
function folder(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'nx-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  return dir
}
test('update swaps in place, ignores corrupt data and survives offline restart',async t=>{
  const dir=folder(t)
  let data=fixture, calls=0
  const n=createNexus({dir,fetchImpl:async(url,opts)=>{
    calls++
    assert.ok(url.endsWith('/main/catalog.json'))
    assert.equal(opts.headers,undefined)
    return send(data)
  }})
  const guard=n.guard
  const track={key:'yandex:5544'}
  assert.equal(guard(track,{strict:false}).action,'unknown')
  await Promise.all([n.refresh(),n.refresh()])
  assert.equal(calls,1)
  assert.equal(guard(track).action,'block')
  for(data of [{},null,{...fixture,terms:[]},{...fixture,tracks:[...fixture.tracks,...fixture.tracks]}]){
    assert.equal((await n.refresh()).error,true)
    assert.equal(guard(track).action,'block')
  }
  const offline=createNexus({dir,fetchImpl:async()=>{throw Error()}})
  assert.equal((await offline.refresh()).source,'cache')
  assert.equal(offline.guard(track).action,'block')
  fs.writeFileSync(path.join(dir,'nexus-catalog.json'),'{')
  assert.equal(createNexus({dir}).status().source,'bundled')
})
test('only approved keys propagate, revoke survives restart, token stays at hub',async t=>{
  const center=createNexus({dir:folder(t),token})
  const dir=folder(t),key='vk:-20_30'
  let outage=true
  const opts={dir,hub:'https://hub.example',token,fetchImpl:async(url,options)=>{
    if(!options.headers) return send(fixture)
    assert.equal(url,'https://hub.example/nexus/sync')
    assert.equal(options.redirect,'error')
    assert.ok(center.authorized(options.headers.authorization))
    if(outage) return new Response('',{status:503})
    const data=JSON.parse(options.body)
    assert.deepEqual(Object.keys(data),['keys'])
    return send({version:1,approved:center.accept(data.keys)})
  }}
  const client=createNexus(opts)
  client.report(key);client.report(key);client.report('vk:1_2_secret')
  assert.equal((await client.refresh()).pending,1)
  outage=false
  const again=createNexus(opts)
  assert.equal((await again.refresh()).pending,0)
  assert.equal(center.status().pending,1)
  assert.equal(again.guard({key},{strict:false}).action,'unknown')
  assert.ok(center.decide(key,'approved'))
  await again.refresh()
  assert.equal(createNexus(opts).guard({key}).action,'block')
  assert.ok(center.decide(key,'rejected'))
  await again.refresh()
  assert.equal(again.guard({key},{strict:false}).action,'unknown')
  assert.ok(!center.authorized('Bearer wrong'))
  assert.throws(()=>center.accept(['invalid']))
})
test('no secret or insecure endpoint disables exchange, not local protection',async t=>{
  const n=createNexus({dir:folder(t),hub:'http://example.test',token,fetchImpl:async url=>{
    assert.ok(url.startsWith('https://raw.githubusercontent.com/'))
    return send(fixture)
  }})
  n.report('yandex:1')
  const s=await n.refresh()
  assert.ok(s.exchangeError)
  assert.equal(s.pending,1)
  assert.equal(s.source,'github')
  assert.ok(!createNexus({dir:folder(t)}).authorized('Bearer '))
})
