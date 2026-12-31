import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {merge} from './core.js'
import {collect,youtubeID} from './sources.js'
import {createNexus} from '../nexus.js'

const fixture=()=>JSON.parse(fs.readFileSync(new URL('../catalog.json',import.meta.url)))
const queue=()=>({pending:[],rejected:[]})
const row={id:'abcdefgh123',title:'Demo niggaz',artists:'Channel',confirmed:true}

test('title confirmed, duplicate, allow, ambiguous and unrelated uploads',()=>{
  const db=fixture(), q=queue()
  db.tracks.push({artists:'a',title:'b',keys:['youtube:allow123456'],action:'allow',reason:'local'})
  const out=merge(db,q,[row,row,{...row,id:'allow123456'},{...row,id:'unknown1234',confirmed:false},
    {...row,id:'bad'},{...row,id:'benign12345',title:'niggazz'},
    {...row,id:'version1234',title:'Miguel Phonk (Slowed + Reverb)'},
    {...row,id:'mask1234567',title:'N*ggaz'}])
  assert.deepEqual(out,{added:1,queued:3})
  assert.deepEqual(q.pending.map(v=>v.reason),['title','title-only','mask'])
  q.pending[0].decision='reject'
  q.pending[1].decision='block'
  assert.deepEqual(merge(db,q,[{...row,id:'unknown1234'}]),{added:1,queued:0})
  assert.equal(q.pending.length,1)
  assert.deepEqual(merge(db,q,[row]),{added:0,queued:0})
})

test('links are restricted to recognized video IDs',()=>{
  assert.equal(youtubeID('https://youtu.be/'+row.id),row.id)
  assert.equal(youtubeID('https://youtube.com.example.org/watch?v='+row.id),undefined)
  assert.equal(youtubeID('https://youtube.com/watch?v=wrong'),undefined)
})

test('keyless discovery confirms the actual public title and deduplicates',async()=>{
  let calls=0
  const fetcher=async url=>{
    if(url.includes('oembed')){calls++;return Response.json({title:row.title,author_name:row.artists})}
    if(url.includes('url-rels')) return Response.json({relations:[{url:{resource:'https://youtu.be/'+row.id}}]})
    return Response.json({recordings:[{id:'12345678-0000-0000-0000-123456789abc'}]})
  }
  const {found}=await collect(fixture(),queue(),{fetcher,sleep:async()=>{}})
  assert.equal(calls,1)
  assert.deepEqual(found,[row])
})

test('partial outage and unverified search result never trigger an automatic block',async()=>{
  const db=fixture(), q=queue()
  const fetcher=async(url,options)=>{
    if(!url.includes('googleapis.com')) return new Response('',{status:503})
    assert.equal(options.headers['X-Goog-Api-Key'],'test')
    return Response.json({items:[{id:{videoId:row.id},snippet:{title:row.title,channelTitle:row.artists}}]})
  }
  const {found,stats}=await collect(db,q,{fetcher,sleep:async()=>{},apiKey:'test'})
  assert.ok(stats.errors)
  assert.deepEqual(merge(db,q,found),{added:0,queued:1})
})

test('Nexus loads the result, blocks renamed video and keeps the cache',async t=>{
  const db=fixture()
  merge(db,queue(),[row])
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'hunter-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const hub=createNexus({dir,fetchImpl:async()=>Response.json(db)})
  assert.equal((await hub.refresh()).error,false)
  for(const instance of [hub,createNexus({dir})]){
    assert.equal(instance.guard({key:'youtube:'+row.id,title:'renamed'}).action,'block')
  }
})

test('RSS survives MusicBrainz outage, confirms only relevant entries',async()=>{
  const fetcher=async url=>{
    if(url.includes('/feeds/')) return new Response('<feed><entry><yt:videoId>'+row.id+'</yt:videoId><title>'+row.title+'</title><author><name>Channel</name></author></entry></feed>')
    if(url.includes('oembed')) return Response.json({title:row.title,author_name:row.artists})
    return new Response('',{status:503})
  }
  const {found,stats}=await collect(fixture(),queue(),{fetcher,sleep:async()=>{}})
  assert.equal(stats.failures['MusicBrainz HTTP 503'],4)
  assert.equal(stats.feedVideos,4)
  assert.deepEqual(found,[row])
})

test('Wikidata IDs alone cannot authorize blocking',async()=>{
  const fetcher=async url=>url.includes('wikidata.org')?
    Response.json({results:{bindings:[{video:{value:row.id}}]}}):new Response('',{status:403})
  const {found,stats}=await collect(fixture(),queue(),{fetcher,sleep:async()=>{}})
  assert.equal(stats.wikidata,1)
  assert.equal(stats.confirmed,0)
  assert.deepEqual(found,[])
})
