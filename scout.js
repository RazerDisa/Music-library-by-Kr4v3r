import fs from 'node:fs'
import path from 'node:path'
import {createGuard} from './index.js'

const valid = /^(?:youtube:[\w-]{11}|yandex:\d{1,20}|vk:-?\d{1,20}_\d{1,20})$/
const label = value => String(value ?? '').replace(/[\p{Cc}\p{Cf}]/gu,' ').trim().slice(0,160)
const snapshot = r => ({key:r.key, title:label(r.title), artists:label(r.artists), field:r.field, at:r.at})
const validRow = r => typeof r?.key==='string' && valid.test(r.key) &&
  ['lyrics','metadata'].includes(r.field) && Number.isSafeInteger(r.at) && r.at>0

/** Один журнал на процесс. Файл содержит только поля snapshot и события снятия запрета. */
export function createScout({file, guard=createGuard(), log=console, onBlock=()=>{}}) {
  const rows=new Map()
  let writes=0, warning='', damaged=false
  fs.mkdirSync(path.dirname(file),{recursive:true})
  if(fs.existsSync(file)) {
    for(const line of fs.readFileSync(file,'utf8').split('\n')) {
      if(!line) continue
      writes++
      try {
        const r=JSON.parse(line)
        if(r?.remove===true && typeof r.key==='string' && valid.test(r.key)) rows.delete(r.key)
        else if(validRow(r)) rows.set(r.key,snapshot(r))
        else damaged=true
      } catch { damaged=true }
    }
  }
  if(damaged) log.warn?.('Scout: обнаружены повреждённые строки журнала')
  function persist(event) {
    try {
      // Снимок после ошибки записи или при накоплении удалённых записей.
      if(!damaged && (warning || writes>rows.size*2+500)) {
        const tmp=file+'.tmp'
        fs.writeFileSync(tmp,Array.from(rows.values(),r=>JSON.stringify(r)).join('\n')+'\n',{mode:0o600})
        fs.renameSync(tmp,file)
        writes=rows.size
      } else {
        fs.appendFileSync(file,'\n'+JSON.stringify(event)+'\n',{mode:0o600})
        writes++
      }
      if(!damaged) warning=''
    } catch {
      warning='Не удалось сохранить изменения. Проверьте доступ к диску.'
      log.error?.('Scout: '+warning)
    }
  }
  function inspect(track, lyrics='', learn=false) {
    const verdict=guard(track,{strict:false,lyrics})
    if(verdict.action==='allow') return 'allow'
    const key=track?.key
    if(rows.has(key)) return 'block'
    if(learn && verdict.reason==='term' && typeof key==='string' && valid.test(key) &&
       key.startsWith(track.source+':') && (!lyrics || track.source==='yandex')) {
      const row=snapshot({key,title:track.title,artists:track.artists,field:lyrics?'lyrics':'metadata',at:Date.now()})
      rows.set(key,row)
      persist(row)
      try { onBlock(key) } catch { log.error?.('Scout: не удалось обновить очередь') }
    }
    return verdict.action
  }
  function list(query='',offset=0) {
    const q=String(query).toLowerCase().trim().slice(0,160)
    const result=Array.from(rows.values()).reverse().filter(r=>!q ||
      [r.key,r.artists,r.title].some(s=>s.toLowerCase().includes(q)))
    const start=Math.max(0,Math.trunc(Number(offset))||0)
    return {total:rows.size,found:result.length,items:result.slice(start,start+50).map(snapshot),
      warning:[warning,damaged?'Есть повреждённые строки журнала. Проверьте резервную копию.':''].filter(Boolean).join(' ')}
  }
  function forget(key,at) {
    if(!rows.has(key) || rows.get(key).at!==at) return false
    rows.delete(key)
    persist({key,remove:true})
    return true
  }
  return {inspect,list,forget}
}
