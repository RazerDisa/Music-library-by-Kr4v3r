import fs from 'node:fs'
import path from 'node:path'
import {createGuard} from './index.js'

const catalogURL='https://raw.githubusercontent.com/RazerDisa/Music-library-by-Kr4v3r/main/catalog.json'
const interval=30*60*1000
const isKey=k=>typeof k==='string' && /^(?:youtube:[\w-]{11}|yandex:\d{1,20}|vk:-?\d{1,20}_\d{1,20})$/.test(k)
function save(file,data) {
  fs.writeFileSync(file+'.tmp',JSON.stringify(data),{mode:0o600})
  fs.renameSync(file+'.tmp',file)
}
async function request(fetchImpl,url,options={}) {
  const response=await fetchImpl(url,{...options,redirect:'error',signal:AbortSignal.timeout(15000)})
  if(!response.ok || !response.body) throw Error('HTTP '+response.status)
  const chunks=[]
  let bytes=0
  for await(const part of response.body) {
    bytes+=part.length
    if(bytes>4*1024*1024) throw Error('Response too large')
    chunks.push(part)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}
function prepare(db) {
  if(!Array.isArray(db.review)||!db.tracks?.length||!db.terms?.length||
    db.tracks.length>15000||db.terms.length>2000||db.review.length>5000||
    db.tracks.some(r=>!r.keys.every(isKey)||!['artists','title','reason'].every(f=>typeof r[f]==='string'))||
    !db.tracks.some(r=>r.action==='block')) throw Error('Invalid rules')
  return {check:createGuard(db),keys:db.tracks.reduce((n,r)=>n+(r.action==='block'?r.keys.length:0),0),terms:db.terms.length}
}
export function createNexus({dir,fetchImpl=globalThis.fetch,hub='',token='',now=Date.now,onChange=()=>{}}) {
  fs.mkdirSync(dir,{recursive:true})
  const cache=path.join(dir,'nexus-catalog.json')
  const file=path.join(dir,'nexus-moderation.json')
  let rules=prepare(JSON.parse(fs.readFileSync(new URL('./catalog.json',import.meta.url),'utf8')))
  let source='bundled',checked=0,error=false,exchangeError=false,timer,running
  if(fs.existsSync(cache)) {
    try {
      const data=JSON.parse(fs.readFileSync(cache,'utf8'))
      rules=prepare(data.catalog)
      checked=Number(data.checked)||0
      source='cache'
    } catch {error=true}
  }
  const enabled=typeof token==='string' && /^[A-Za-z0-9._~-]{32,256}$/.test(token)
  const remote=Boolean(hub)
  let state={entries:[],outbox:[],received:[]}
  let damaged=false
  if(fs.existsSync(file)) {
    try {
      const data=JSON.parse(fs.readFileSync(file,'utf8'))
      if(!data.entries.every(r=>isKey(r.key)&&['pending','approved','rejected'].includes(r.status))||
        !data.outbox.every(isKey)||!data.received.every(isKey)) throw Error()
      state=data
    } catch {damaged=true}
  }
  let blocked, pending
  function rebuild() {
    blocked=new Set(remote?state.received:state.entries.filter(r=>r.status==='approved').map(r=>r.key))
    pending=remote?state.outbox.length:state.entries.filter(r=>r.status==='pending').length
  }
  rebuild()
  function commit(next) {
    if(damaged) throw Error('Moderation unavailable')
    save(file,next)
    state=next
    rebuild()
  }
  function guard(track,options) {
    const verdict=rules.check(track,options)
    return verdict.action!=='allow' && blocked.has(track?.key)?{action:'block',reason:'nexus'}:verdict
  }
  function accept(keys) {
    if(remote||damaged||!Array.isArray(keys)||keys.length>100||!keys.every(isKey)) throw Error('Invalid batch')
    const seen=new Set(state.entries.map(r=>r.key))
    const add=[...new Set(keys)].filter(k=>!seen.has(k)).map(key=>({key,status:'pending',at:now()}))
    if(add.length) {
      if(state.entries.length+add.length>20000) throw Error('Moderation full')
      commit({...state,entries:state.entries.concat(add)})
    }
    return [...blocked]
  }
  let writeError=false
  function report(key) {
    if(!isKey(key)) return
    try {
      if(!remote) accept([key])
      else if(!state.outbox.includes(key)) commit({...state,outbox:[...state.outbox,key]})
    } catch { writeError=true }
  }
  function decide(key,status) {
    if(remote||!['approved','rejected','pending'].includes(status)||!state.entries.some(r=>r.key===key)) return false
    commit({...state,entries:state.entries.map(r=>r.key===key?{...r,status}:r)})
    onChange()
    return true
  }
  function list(query='',offset=0) {
    const q=String(query).toLowerCase().trim().slice(0,100)
    const start=Math.max(0,Number(offset)||0)
    const rows=state.entries.filter(r=>r.key.toLowerCase().includes(q)).reverse()
    return {...status(),found:rows.length,items:rows.slice(start,start+50)}
  }
  function status() {
    return {source,checked,error,keys:rules.keys,terms:rules.terms,approved:blocked.size,remote,
      pending,
      damaged,writeError,exchangeError:exchangeError||(remote&&!enabled),connected:enabled}
  }
  async function update() {
    const catalog=await request(fetchImpl,catalogURL)
    const candidate=prepare(catalog)
    const at=now()
    save(cache,{catalog,checked:at})
    rules=candidate
    source='github'
    checked=at
    error=false
    onChange()
  }
  async function exchange() {
    if(!remote) return
    const base=new URL(hub)
    if(!enabled||base.protocol!=='https:'||base.username||base.password||base.pathname!=='/'||base.search||base.hash) throw Error('Invalid configuration')
    const batch=state.outbox.slice(0,100)
    const response=await request(fetchImpl,base.origin+'/nexus/sync',{method:'POST',
      headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify({keys:batch})})
    if(response.version!==1||!Array.isArray(response.approved)||!response.approved.every(isKey)) throw Error('Invalid response')
    commit({...state,received:response.approved,outbox:state.outbox.slice(batch.length)})
    exchangeError=false
    onChange()
  }
  function refresh() {
    if(!running) running=Promise.all([update().catch(()=>{error=true}),exchange().catch(()=>{exchangeError=true})])
      .then(status).finally(()=>{running=null})
    return running
  }
  function start() {
    if(timer) return
    void refresh()
    timer=setInterval(refresh,interval)
    timer.unref()
  }
  return {guard,report,decide,list,status,accept,refresh,start,stop(){clearInterval(timer);timer=null},
    authorized:header=>!remote&&enabled&&header==='Bearer '+token}
}
