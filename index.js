import {readFileSync} from 'node:fs'
const norm = s => String(s ?? '').normalize('NFKC').replace(/\p{Cf}/gu,'').toLowerCase().replace(/ё/g,'е').replace(/[^\p{L}\p{N}]+/gu,' ').trim()
const canonical = s => norm(s).normalize('NFD').replace(/[\u0300-\u0301]/gu,'').normalize('NFC')
const version = /^(?:official|remaster(?:ed)?|live|radio|clean|explicit|feat|ft|with|audio|video|lyrics?|edit|version|remix|sped|slowed|hd|4k|клип|ремикс|кавер|версия|текст|[0-9]{4})(?: |$)/
const mix = /^(?:nightcore|bass boosted|speed up|phonk remix|8d audio|daycore|hardstyle remix|techno remix|drill remix|trap remix|house remix|tik ?tok (?:edit|remix|version)|reverb|pitch shifted|extended mix|club mix|instrumental|karaoke|cover|ускоренная версия|замедленная версия|ускорено|замедлено|ускоренный ремикс|замедленный ремикс|бас буст|найткор|фонк ремикс|караоке|минус)(?: |$)/
export function createGuard(db = JSON.parse(readFileSync(new URL('./catalog.json',import.meta.url),'utf8'))) {
  if(db?.version!==1 || !Array.isArray(db.tracks) || !Array.isArray(db.terms)) throw Error('Invalid catalog')
  const ids = new Map()
  for(const row of db.tracks){
    if(!['block','allow'].includes(row.action) || !norm(row.reason) || !norm(row.title) || !norm(row.artists) || !Array.isArray(row.keys) || !row.keys.length) throw Error('Invalid record')
    for(const id of row.keys){
      if(typeof id!=='string'|| !id.trim() || id.trim()!==id || ids.has(id)) throw Error('Invalid or duplicate key')
      ids.set(id,{action:row.action,reason:row.reason})
    }
  }
  const reviews = db.review ?? []
  if(!Array.isArray(reviews)) throw Error('Invalid review list')
  const candidates = reviews.map(row=>{
    if(!norm(row.artists)||!norm(row.title)||!row.source) throw Error('Invalid review')
    return [canonical(row.artists),canonical(row.title)]
  })
  for(const row of db.tracks) if(row.action==='block')
    candidates.push([canonical(row.artists),canonical(row.title)])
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
    // Retain the original in case the label is part of the song name.
    const prefix=title.match(mix)
    const titles=prefix ? [title,title.slice(prefix[0].length)] : [title]
    const matches=candidates.some(([a,t])=>{
      const sameArtist=artist===a || (artist.startsWith(a+' ') &&
        /^(?:feat|ft|featuring|official|topic|vevo|and|x)(?: |$)/.test(artist.slice(a.length+1)))
      return titles.some(value=>{
        const prefixed=value.startsWith(a+' ')
        if(!sameArtist && !prefixed) return false
        const song=prefixed ? value.slice(a.length+1) : value
        if(song===t) return true
        if(!song.startsWith(t+' ')) return false
        const suffix=song.slice(t.length+1)
        return version.test(suffix) || mix.test(suffix)
      })
    })
    if(matches) return {action:'review',reason:'similar-recording'}
    return {action:strict?'review':'unknown',reason:'unverified'}
  }
}
