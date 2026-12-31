import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {mobile} from './mobile.js'
import {applyBatch,blobID} from './inbox.js'

test('every mobile decision targets the specified record and exact revision',()=>{
  const raw=fs.readFileSync(new URL('./quarantine.json',import.meta.url),'utf8')
  const rows=JSON.parse(raw).pending.filter(r=>r.decision==='pending')
  const links=[...mobile(raw).matchAll(/\]\((https:\/\/github\.com\/[^)]+\/new\/main\?[^)]+)\)/g)]
  assert.equal(links.length,2*rows.length)
  for(const [i,[,href]] of links.entries()){
    const url=new URL(href)
    assert.match(url.searchParams.get('filename'),/^hunter\/batch-[a-f0-9]{16}\.json$/)
    const batch=JSON.parse(url.searchParams.get('value'))
    assert.deepEqual(batch.decisions,[{id:rows[Math.floor(i/2)].id,decision:i%2?'reject':'block'}])
    assert.equal(applyBatch(JSON.parse(raw),blobID(raw),batch),true)
    assert.equal(applyBatch(JSON.parse(raw),blobID(raw+' '),batch),false)
  }
})
test('untrusted titles cannot insert links or HTML into the list',()=>{
  const raw=JSON.stringify({pending:[{id:'abcdefgh123',title:'](https://evil.example)\n<script>',artists:'@someone',decision:'pending'}]})
  assert.doesNotMatch(mobile(raw),/evil\.example|<script>|@someone/)
  assert.match(mobile('{"pending":[]}'),/Карантин пуст/)
})
