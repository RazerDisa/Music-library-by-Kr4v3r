import {mobile} from './mobile.js'
import {inbox,blobID} from './inbox.js'
import fs from 'node:fs'
import {merge} from './core.js'
import {collect} from './sources.js'

const read=path=>JSON.parse(fs.readFileSync(path,'utf8'))
const write=(path,data)=>fs.writeFileSync(path,JSON.stringify(data,null,2)+'\n')
const catalog=read('catalog.json')
const queue=read('hunter/quarantine.json')
const batches=inbox(queue,fs.readFileSync('hunter/quarantine.json'))
const apiKey=process.env.YOUTUBE_API_KEY||''
const {found,stats}=await collect(catalog,queue,{apiKey})
const result=merge(catalog,queue,found)
const report='HUNTER · YouTube API '+(apiKey?'on':'off')+' · '+JSON.stringify({...stats,...result,pending:queue.pending.length})
console.log(report)
if(process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,report+'\n')
if(stats.errors) console.warn('::warning::Some metadata requests failed')
if(!stats.searches&&!result.added&&queue.rejected.length===read('hunter/quarantine.json').rejected.length)
  throw Error('All discovery providers unavailable')
if(!process.argv.includes('--dry-run')){
  write('catalog.json',catalog)
  write('hunter/quarantine.json',queue)
  const raw=fs.readFileSync('hunter/quarantine.json','utf8')
  write('hunter/mobile.json',{sha:blobID(raw),pending:queue.pending})
  fs.writeFileSync('hunter/MOBILE.md',mobile(raw))
  for(const file of batches) fs.unlinkSync(file)
}
