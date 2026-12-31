import {readFileSync} from 'node:fs'
const norm = value => {
  const s=String(value ?? '')
  // These characters are already NFKC and contain no format controls.
  if(/^[\x00-\x7fА-Яа-яЁё]*$/.test(s))
    return s.toLowerCase().replace(/ё/g,'е').replace(/[^a-z0-9а-я]+/g,' ').trim()
  return s.normalize('NFKC').replace(/\p{Cf}/gu,'').toLowerCase().replace(/ё/g,'е').replace(/[^\p{L}\p{N}]+/gu,' ').trim()
}
const firstWord = s => {
  const end=s.indexOf(' ')
  return end<0 ? s : s.slice(0,end)
}
// Basic Latin and Russian letters have no removable grave/acute accents.
const fromNorm = s => /^[a-z0-9 а-я]*$/.test(s) ? s : s.normalize('NFD').replace(/[\u0300-\u0301]/gu,'').normalize('NFC')
const version = /^(?:official|remaster(?:ed)?|live|radio|clean|explicit|feat|ft|with|audio|video|lyrics?|edit|version|remix|sped|slowed|hd|4k|клип|ремикс|кавер|версия|текст|[0-9]{4})(?: |$)/
const mix = /^(?:nightcore|bass boosted|speed up|phonk remix|8d audio|daycore|hardstyle remix|techno remix|drill remix|trap remix|house remix|tik ?tok (?:edit|remix|version)|reverb|pitch shifted|extended mix|club mix|instrumental|karaoke|cover|ускоренная версия|замедленная версия|ускорено|замедлено|ускоренный ремикс|замедленный ремикс|бас буст|найткор|фонк ремикс|караоке|минус)(?: |$)/
export function createGuard(db = JSON.parse(readFileSync(new URL('./catalog.json',import.meta.url),'utf8'))) {
  if(db?.version!==1 || !Array.isArray(db.tracks) || !Array.isArray(db.terms)) throw Error('Invalid catalog')
  // A match must start with the artist's first word in either field.
  const buckets=new Map()
  function add(artists,title){
    const a=fromNorm(artists), word=firstWord(a)
    if(!buckets.has(word)) buckets.set(word,[])
    buckets.get(word).push([a,fromNorm(title)])
  }
  const ids = new Map()
  for(const row of db.tracks){
    const artists=norm(row.artists), title=norm(row.title)
    if(!['block','allow'].includes(row.action) || !norm(row.reason) || !title || !artists || !Array.isArray(row.keys) || !row.keys.length) throw Error('Invalid record')
    if(row.action==='block') add(artists,title)
    for(const id of row.keys){
      if(typeof id!=='string'|| !id.trim() || id.trim()!==id || ids.has(id)) throw Error('Invalid or duplicate key')
      ids.set(id,{action:row.action,reason:row.reason})
    }
  }
  const reviews = db.review ?? []
  if(!Array.isArray(reviews)) throw Error('Invalid review list')
  for(const row of reviews){
    const artists=norm(row.artists), title=norm(row.title)
    if(!artists||!title||!row.source) throw Error('Invalid review')
    add(artists,title)
  }
  const terms=db.terms.map(s=>{
    const term=typeof s==='string' && norm(s)
    if(!term) throw Error('Invalid term')
    return ' '+term+' '
  })
  function hasTerm(field){
    if(!field) return false
    const text=' '+field+' '
    for(const term of terms) if(text.includes(term)) return true
    return false
  }
  return (track, {lyrics='',strict=true}={})=>{
    if(!track?.key) return {action:'review',reason:'missing-key'}
    if(ids.has(track.key)) return {...ids.get(track.key)}
    const normalizedTitle=norm(track.title), normalizedArtist=norm(track.artists)
    if(hasTerm(normalizedTitle)||hasTerm(normalizedArtist)||hasTerm(norm(lyrics)))
      return {action:'block',reason:'term'}
    const artist=fromNorm(normalizedArtist), title=fromNorm(normalizedTitle)
    // Retain the original in case the label is part of the song name.
    const prefix=title.match(mix)
    const stripped=prefix && title.slice(prefix[0].length)
    const byArtist=buckets.get(firstWord(artist))
    const byTitle=buckets.get(firstWord(title))
    const byMix=prefix && buckets.get(firstWord(stripped))
    if(!byArtist && !byTitle && !byMix)
      return {action:strict?'review':'unknown',reason:'unverified'}
    const titles=prefix ? [title,stripped] : [title]
    for(const candidates of new Set([byArtist,byTitle,byMix])){
      if(!candidates) continue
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
    }
    return {action:strict?'review':'unknown',reason:'unverified'}
  }
}
