import {setTimeout as delay} from 'node:timers/promises'
import {validID,watch,analyze} from './core.js'
const agent='KR4V3R-Hunter/1.0 (https://github.com/RazerDisa/Music-library-by-Kr4v3r)'
const mb='https://musicbrainz.org/ws/2/recording'
const decode=s=>s.replace(/&(?:amp|quot|#39|gt|lt);/g,v=>({'&amp;':'&','&quot;':'"','&#39;':"'",'&gt;':'>','&lt;':'<'})[v])
export function youtubeID(link){
  try{
    const u=new URL(link)
    const id=u.hostname==='youtu.be'?u.pathname.slice(1):
      /^(?:www\.|m\.|music\.)?youtube\.com$/.test(u.hostname)&&u.pathname==='/watch'?u.searchParams.get('v'):null
    if(validID(id)) return id
  }catch{}
}

export async function collect(db,queue,{apiKey='',fetcher=fetch,sleep=delay,slot=Math.floor(Date.now()/21600000)}={}){
  const found=[],seen=new Set([...db.tracks.flatMap(t=>t.keys),...queue.pending.map(r=>'youtube:'+r.id),...queue.rejected.map(id=>'youtube:'+id)])
  const classify=analyze(db)
  const stats={searches:0,errors:0,confirmed:0}
  async function get(url,headers={}){
    const res=await fetcher(url,{headers:{'User-Agent':agent,...headers},redirect:'error',signal:AbortSignal.timeout(12000)})
    if(!res.ok) throw Error('HTTP '+res.status)
    return res.json()
  }
  let probes=0
  async function inspect(id,hint){
    if(!validID(id)||seen.has('youtube:'+id)||probes>=40) return
    seen.add('youtube:'+id)
    probes++
    // Only the canonical video's current public title can trigger an automatic block.
    try{
      const data=await get('https://www.youtube.com/oembed?format=json&url='+encodeURIComponent(watch(id)))
      if(typeof data.title!=='string'||typeof data.author_name!=='string') throw Error('No metadata')
      found.push({id,title:data.title,artists:data.author_name,confirmed:true})
      stats.confirmed++
    }catch{
      stats.errors++
      if(hint) found.push({id,...hint})
    }
  }
  const term=db.terms[slot%db.terms.length]
  const song=db.review[slot%db.review.length]
  const seed=db.tracks[slot%db.tracks.length]
  const mixes=['nightcore','remix','slowed','bass boosted','sped up','phonk']
  const mix=mixes[slot%mixes.length]
  const quote=v=>'"'+v.replace(/["\\]/g,' ')+'"'
  const since=new Date((slot*6-7*24)*3600000).toISOString().slice(0,10)
  const queries=['recording:'+quote(term),'recording:'+quote(song.title)+' AND artist:'+quote(song.artists),
    'recording:'+quote(seed.title),
    'firstreleasedate:['+since+' TO *] AND recording:('+db.terms.slice(0,38).map(quote).join(' OR ')+')']
  const ids=new Set()
  for(const q of queries){
    try{
      await sleep(1200)
      const data=await get(mb+'?'+new URLSearchParams({query:q,fmt:'json',limit:6,offset:0}))
      if(!Array.isArray(data.recordings)) throw Error('Invalid response')
      stats.searches++
      for(const r of data.recordings) if(/^[a-f0-9-]{36}$/i.test(r.id)) ids.add(r.id)
    }catch{stats.errors++;break}
  }
  for(const rid of ids){
    try{
      await sleep(1200)
      const data=await get(mb+'/'+rid+'?inc=url-rels&fmt=json')
      for(const rel of data.relations??[]) await inspect(youtubeID(rel.url?.resource))
    }catch{stats.errors++;break}
  }
  if(apiKey){
    for(const [q,order] of [[term,'date'],[song.artists+' '+song.title+' '+mix,'relevance'],[seed.title+' '+mix,'relevance'],[mix,'date']]){
      try{
        const params=new URLSearchParams({part:'snippet',type:'video',videoCategoryId:'10',q,order,maxResults:25,safeSearch:'none',fields:'items(id/videoId,snippet/title,snippet/channelTitle)'})
        const data=await get('https://www.googleapis.com/youtube/v3/search?'+params,{'X-Goog-Api-Key':apiKey})
        if(!Array.isArray(data.items)) throw Error('Invalid search')
        stats.searches++
        for(const v of data.items){
          const hint={title:decode(v.snippet.title),artists:decode(v.snippet.channelTitle)}
          if(classify(hint)) await inspect(v.id.videoId,hint)
        }
      }catch{stats.errors++;break}
    }
  }
  return {stats,found}
}
