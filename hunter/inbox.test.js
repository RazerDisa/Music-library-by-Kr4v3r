import test from 'node:test'
import assert from 'node:assert/strict'
import {applyBatch,blobID} from './inbox.js'
import {merge} from './core.js'
import fs from 'node:fs'

test('mobile selections are atomic and bound to the exact quarantine',()=>{
  const queue={pending:['abcdefgh123','abcdefgh456'].map(id=>({id,title:'Песня',artists:'Test',decision:'pending'})),rejected:[]}
  const sha=blobID(JSON.stringify(queue))
  const batch={sha,decisions:queue.pending.map(({id},i)=>({id,decision:i?'reject':'block'}))}
  assert.equal(applyBatch(queue,'stale',batch),false)
  for(const extra of [batch.decisions[0],null,{id:'abcdefgh456',decision:'allow'},{id:'missing',decision:'block'}]){
    assert.equal(applyBatch(queue,sha,{sha,decisions:[batch.decisions[0],extra]}),false)
    assert.equal(queue.pending[0].decision,'pending')
  }
  assert.ok(applyBatch(queue,sha,batch))
  assert.equal(applyBatch(queue,sha,batch),false)
  const db=JSON.parse(fs.readFileSync(new URL('../catalog.json',import.meta.url)))
  assert.equal(merge(db,queue,[]).added,1)
  assert.deepEqual(db.tracks.at(-1).keys,['youtube:abcdefgh123'])
  assert.deepEqual(queue.rejected,['abcdefgh456'])
  assert.equal(queue.pending.length,0)
})
