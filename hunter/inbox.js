import {createHash} from 'node:crypto'
import fs from 'node:fs'

// Compare with the Git blob ID returned by the Contents API, including UTF-8 bytes.
export function blobID(raw){
  return createHash('sha1').update('blob '+Buffer.byteLength(raw)+'\0').update(raw).digest('hex')
}

export function applyBatch(queue,sha,batch){
  if(batch?.sha!==sha || !Array.isArray(batch.decisions) || !batch.decisions.length || batch.decisions.length>20) return false
  const pending=new Map(queue.pending.filter(r=>r.decision==='pending').map(r=>[r.id,r]))
  const changes=new Map()
  for(const entry of batch.decisions){
    if(!pending.has(entry?.id)||changes.has(entry.id)||!['block','reject'].includes(entry.decision)) return false
    changes.set(entry.id,entry.decision)
  }
  for(const [id,value] of changes) pending.get(id).decision=value
  return true
}

export function inbox(queue,raw){
  const files=[]
  for(const name of fs.readdirSync('hunter').sort()){
    if(!/^batch-[a-f0-9]{16}\.json$/.test(name)) continue
    const path='hunter/'+name
    const stat=fs.lstatSync(path)
    if(!stat.isFile()||stat.size>4096) continue
    let ok=false
    try{ok=applyBatch(queue,blobID(raw),JSON.parse(fs.readFileSync(path,'utf8')))}catch{}
    if(!ok) console.warn('::warning::Stale or invalid batch skipped: '+path)
    else console.log('Accepted '+path)
    files.push(path)
  }
  return files
}
