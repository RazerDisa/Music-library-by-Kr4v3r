import {readFileSync} from 'node:fs'
const norm = s => String(s ?? '').normalize('NFKC').replace(/\p{Cf}/gu,'').toLowerCase().replace(/ё/g,'е').replace(/[^\p{L}\p{N}]+/gu,' ').trim()
const canonical = s => norm(s).normalize('NFD').replace(/[\u0300-\u0301]/gu,'').normalize('NFC')
const version = /^(?:official|remaster(?:ed)?|live|radio|clean|explicit|feat|ft|with|audio|video|lyrics?|edit|version|remix|sped|slowed|hd|4k|клип|ремикс|кавер|версия|текст|[0-9]{4})(?: |$)/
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
  const reviews = db.review ?? []
  if(!Array.isArray(reviews)) throw Error('Invalid review list')
  const candidates = reviews.map(row=>{
    if(!norm(row.artists)||!norm(row.title)||!row.source) throw Error('Invalid review')
    return [canonical(row.artists),canonical(row.title)]
  })
  const terms=db.terms.map(s=>{
    if(typeof s!=='string'||!norm(s)) throw Error('Invalid term')
    return ' '+norm(s)+' '
  })
  return (track, {lyrics='',strict=true}={})=>{
    if(!track?.key) return {action:'review',reason:'missing-key'}
    if(ids.has(track.key)) return {...ids.get(track.key)}
    for(const field of [track.title,track.artists,lyrics]){
      const text=' '+norm(field)+' '
      if(terms.some(term=>text.includes(term))) return {action:'block',reason:'term'}
    }
    const artist=canonical(track.artists), title=canonical(track.title)
    const matches=candidates.some(([a,t])=>{
      const prefixed=title.startsWith(a+' ')
      const song=prefixed ? title.slice(a.length+1) : title
      const sameArtist=artist===a || (artist.startsWith(a+' ') &&
        /^(?:feat|ft|featuring|official|topic|vevo|and|x)(?: |$)/.test(artist.slice(a.length+1)))
      return (sameArtist || prefixed) &&
        (song===t || (song.startsWith(t+' ') && version.test(song.slice(t.length+1))))
    })
    if(matches || names.has(name(track))) return {action:'review',reason:'similar-recording'}
    return {action:strict?'review':'unknown',reason:'unverified'}
  }
}
