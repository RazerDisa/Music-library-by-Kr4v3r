import {readFileSync} from 'node:fs'
const norm = s => String(s ?? '').normalize('NFKC').toLowerCase().replace(/ё/g,'е').replace(/[^\p{L}\p{N}]+/gu,' ').trim()
const name = t => JSON.stringify([norm(t.artists),norm(t.title)])
export function createGuard(db = JSON.parse(readFileSync(new URL('./catalog.json',import.meta.url),'utf8'))) {
  if(db?.version!==1 || !Array.isArray(db.tracks) || !Array.isArray(db.terms)) throw Error('Invalid catalog')
  const ids = new Map(), names = new Set()
  for(const row of db.tracks){
    if(!['block','allow'].includes(row.action) || !norm(row.reason) || !norm(row.title) || !norm(row.artists) || !Array.isArray(row.keys) || !row.keys.length) throw Error('Invalid record')
    for(const id of row.keys){
      if(typeof id!=='string'|| !id.trim() || id.trim()!==id || ids.has(id)) throw Error('Invalid or duplicate key')
      ids.set(id,{action:row.action,reason:row.reason})
    }
    if(row.action==='block') names.add(name(row))
  }
  const terms=db.terms.map(s=>{
    if(typeof s!=='string'||!norm(s)) throw Error('Invalid term')
    return ' '+norm(s)+' '
  })
  return (track, {lyrics='',strict=true}={})=>{
    if(!track?.key) return {action:'review',reason:'missing-key'}
    if(ids.has(track.key)) return {...ids.get(track.key)}
    if(names.has(name(track))) return {action:'review',reason:'similar-recording'}
    for(const field of [track.title,track.artists,lyrics]){
      const text=' '+norm(field)+' '
      if(terms.some(term=>text.includes(term))) return {action:'block',reason:'term'}
    }
    return {action:strict?'review':'unknown',reason:'unverified'}
  }
}
