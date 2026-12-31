import {createGuard} from '../index.js'

const exact = new Set('nigger niggers nigga niggas niggaz faggot faggots ниггер ниггеры нигга пидор пидоры пидорас пидорасы'.split(' '))
export const validID = id => typeof id==='string' && /^[A-Za-z0-9_-]{11}$/.test(id)
export const watch = id => 'https://www.youtube.com/watch?v='+id
const clean = v => typeof v==='string' ? v.replace(/[\p{Cc}\p{Cf}]/gu,' ').trim().slice(0,240) : ''
const tokens = v => v.normalize('NFKC').toLowerCase().split(/[^\p{L}\p{N}]+/u)
const masked = /(?:^|[^\p{L}\p{N}])(?:n[1iі!*]g[g*][ae*](?:r|z|s)?|ni\*\*[ae]s?|п[иi1*]д[оo0*]р(?:ас|ы)?)(?![\p{L}\p{N}])/iu

export function analyze(db) {
  const guard=createGuard(db)
  const terms=new Set(db.terms)
  // Reuse the version matcher for unknown uploaders, only for quarantine.
  const titleGuard=createGuard({version:1,terms:[],tracks:[],review:db.review.map(r=>({...r,artists:'HunterProbe'}))})
  return ({title,artists})=>{
    if(tokens(title).some(t=>exact.has(t)&&terms.has(t))) return 'title'
    if(masked.test(title)) return 'mask'
    const verdict=guard({title,artists,key:'hunter:probe'},{strict:false})
    if(verdict.action!=='unknown') return verdict.reason
    if(titleGuard({key:'hunter:probe',artists:'HunterProbe',title},{strict:false}).action==='review') return 'title-only'
    return null
  }
}

export function merge(db,queue,found) {
  const classify=analyze(db)
  const known=new Set(db.tracks.flatMap(r=>r.keys))
  const pending=new Map(), rejected=new Set(queue.rejected)
  let added=0, queued=0
  function block(row,manual){
    if(!validID(row.id)||!clean(row.title)||!clean(row.artists)) throw Error('Invalid decision')
    const key='youtube:'+row.id
    db.tracks.push({artists:clean(row.artists),title:clean(row.title),keys:[key],action:'block',
      reason:manual?'HUNTER · подтверждено модератором':'HUNTER · словарное совпадение в названии загрузки',source:watch(row.id)})
    known.add(key)
    added++
  }
  for(const row of queue.pending){
    if(!validID(row.id)||pending.has(row.id)) throw Error('Invalid quarantine')
    if(known.has('youtube:'+row.id)||rejected.has(row.id)) continue
    if(row.decision==='reject') rejected.add(row.id)
    else if(row.decision==='block') block(row,true)
    else if(row.decision==='pending') pending.set(row.id,row)
    else throw Error('Unknown decision')
  }
  for(const item of found){
    const {id}=item
    if(!validID(id)||known.has('youtube:'+id)||pending.has(id)||rejected.has(id)) continue
    const row={id,title:clean(item.title),artists:clean(item.artists),source:watch(id)}
    if(!row.title||!row.artists) continue
    const reason=classify(row)
    if(!reason) continue
    if(reason==='title'&&item.confirmed===true&&added<20) block(row,false)
    else {
      pending.set(id,{...row,reason,decision:'pending'})
      queued++
    }
  }
  queue.pending=[...pending.values()]
  queue.rejected=[...rejected]
  createGuard(db)
  if(db.tracks.length>15000 || Buffer.byteLength(JSON.stringify(db,null,2)+'\n')>4*1024*1024)
    throw Error('Nexus catalog limit reached')
  return {added,queued}
}
