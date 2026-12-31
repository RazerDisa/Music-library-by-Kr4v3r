// Frozen reference from 6f0bbf1. Keep independent of the production matcher.
import {readFileSync} from 'node:fs'
const norm = s => String(s ?? '').normalize('NFKC').replace(/\p{Cf}/gu,'').toLowerCase().replace(/ё/g,'е').replace(/[^\p{L}\p{N}]+/gu,' ').trim()
const canonical = s => norm(s).normalize('NFD').replace(/[\u0300-\u0301]/gu,'').normalize('NFC')
const version = /^(?:official|remaster(?:ed)?|live|radio|clean|explicit|feat|ft|with|audio|video|lyrics?|edit|version|remix|sped|slowed|hd|4k|клип|ремикс|кавер|версия|текст|[0-9]{4})(?: |$)/
const mix = /^(?:nightcore|bass boosted|speed up|phonk remix|8d audio|daycore|hardstyle remix|techno remix|drill remix|trap remix|house remix|tik ?tok (?:edit|remix|version)|reverb|pitch shifted|extended mix|club mix|instrumental|karaoke|cover|ускоренная версия|замедленная версия|ускорено|замедлено|ускоренный ремикс|замедленный ремикс|бас буст|найткор|фонк ремикс|караоке|минус)(?: |$)/
function createGuardReference(db = JSON.parse(readFileSync(new URL('../catalog.json',import.meta.url),'utf8'))) {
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

import test from 'node:test'
import assert from 'node:assert/strict'
import {createGuard} from '../index.js'

const db=JSON.parse(readFileSync(new URL('../catalog.json',import.meta.url)))
const pairs=[...db.review,...db.tracks.filter(r=>r.action==='block')]
const reference=createGuardReference(db)
const indexed=createGuard(db)
const labels=[
  'official','remaster','remastered','live','radio','clean','explicit','feat','ft','with',
  'audio','video','lyric','lyrics','edit','version','remix','sped','slowed','hd','4k',
  'клип','ремикс','кавер','версия','текст','2011',
  'nightcore','bass boosted','speed up','phonk remix','8d audio','daycore','hardstyle remix',
  'techno remix','drill remix','trap remix','house remix','tiktok edit','tiktok remix',
  'tiktok version','tik tok edit','tik tok remix','tik tok version','reverb','pitch shifted',
  'extended mix','club mix','instrumental','karaoke','cover','ускоренная версия',
  'замедленная версия','ускорено','замедлено','ускоренный ремикс','замедленный ремикс',
  'бас буст','найткор','фонк ремикс','караоке','минус'
]
let comparisons=0
function compare(artists,title,key='vk:123_456',lyrics=''){
  const track={artists,title,key}
  for(const strict of [true,false]){
    const options={strict,lyrics}
    const expected=reference(track,options)
    const actual=indexed(track,options)
    if(actual.action!==expected.action || actual.reason!==expected.reason)
      assert.fail(JSON.stringify({track,options,expected,actual}))
    assert.deepEqual(actual,expected)
    comparisons++
  }
}

test('every catalog pair, version spelling, prefix and credit',t=>{
  for(const {artists:a,title:s} of pairs){
    compare(a,s)
    for(const label of labels){
      compare(a,s+' ('+label+')')
      compare(a,s+' '+label)
      compare(a,s+'-'+label)
    }
    compare('Uploader',a+' — '+s)
    compare('Uploader','[Nightcore] '+a+' — '+s)
    compare(a,'[Nightcore] '+s)
    for(const join of ['feat.','x','and','ft','featuring','official','topic','vevo'])
      compare(a+' '+join+' Guest',s)
    compare('Чужой исполнитель',s)
  }
  t.diagnostic(pairs.length+' pairs, '+labels.length+' labels, '+comparisons+' comparisons')
})

test('20,000 deterministic random tracks, both strict modes',()=>{
  let seed=0x5eed
  function pick(list){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0
    return list[Math.floor(seed/4294967296*list.length)]
  }
  const words=['Ёж','белый','кофе','Live','nightcore','K','紅','ø','🎧','сло́во','Artist','VEVO','Drake','Ä','Ⅳ','1','x','Beyoncé']
  const phrase=()=>[pick(words),pick(words),pick(words)].join(pick([' ','/','-',' — ','']))
  for(let i=0;i<20000;i++){
    if(i%2===0){ compare(phrase(),phrase()); continue }
    const {artists:a,title:s}=pick(pairs)
    compare(pick([a,phrase(),a+' feat. '+phrase(),a+' x '+phrase()]),
      pick(['','[Nightcore] ','','Bass Boosted '])+pick(['',a+' — ',''])+s+pick(['',' '+phrase(),' ('+pick(labels)+')','-Remix']))
  }
})

test('normalization, identical bucket keys, term and ID precedence',t=>{
  const odd=['','!!!','ё','Е','ё','е́','Á','А́','Ｂｅｙｏｎｃé','Ｈｅａｔｅｄ','ﬃ','K','\u200d','🔥','々','İ','Σς','가','\ud800',null,undefined]
  for(const a of odd) for(const s of odd) compare(a,s)
  for(const {artists:a,title:s} of pairs){
    compare(a,a+' — '+s)
    compare(a.normalize('NFD'),s.normalize('NFD'))
    compare(a.toUpperCase(),s.toUpperCase())
  }
  for(const term of db.terms){
    compare(term,'title')
    compare('artist',term)
    compare('artist','title','test',term)
  }
  for(const row of db.tracks) for(const key of row.keys) compare('x',db.terms[0],key)
  compare('x','y','')
  const allow={artists:'Band',title:'Title',keys:['safe'],action:'allow',reason:'approved'}
  const approved={...db,tracks:[...db.tracks,allow]}
  for(const strict of [false,true]){
    const track={key:'safe',title:db.terms[0]}
    assert.deepEqual(createGuard(approved)(track,{strict}),createGuardReference(approved)(track,{strict}))
    comparisons++
  }
  t.diagnostic(comparisons+' total comparisons')
})
