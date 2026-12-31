import {blobID} from './inbox.js'
import {validID,watch} from './core.js'
import {createHash} from 'node:crypto'

const repo='https://github.com/RazerDisa/Music-library-by-Kr4v3r'
const reasons={'title-only':'Совпало только название','similar-recording':'Похожая версия',term:'Словарь в метаданных',mask:'Возможная маскировка',title:'Слово в заголовке'}
const plain=s=>String(s).replace(/[\p{Cc}\p{Cf}]/gu,' ').replace(/[^\p{L}\p{N} ]/gu,c=>'&#'+c.codePointAt(0)+';')

function action(sha,id,decision){
  const value=JSON.stringify({sha,decisions:[{id,decision}]})
  const tag=createHash('sha256').update(value).digest('hex').slice(0,16)
  return repo+'/new/main?filename=hunter/batch-'+tag+'.json&value='+encodeURIComponent(value)
}
export function mobile(raw){
  const sha=blobID(raw)
  const rows=JSON.parse(raw).pending.filter(r=>r.decision==='pending'&&validID(r.id))
  const lines=['# HUNTER · Карантин ('+rows.length+')','',
    'Нажми на название, чтобы открыть YouTube. Для решения войди в GitHub через браузер. Проверь заполненный файл и подтверди **Commit changes** в ветке **main**. Если файл пуст, не сохраняй его.',
    '', '«Отклонить» снимает подозрение, но не отменяет другие правила. После каждого решения дождись [завершения HUNTER]('+repo+'/actions/workflows/hunter.yml) и обнови страницу.','']
  if(!rows.length) lines.push('Карантин пуст.','')
  for(const row of rows){
    lines.push('### [▶ '+plain(row.title)+']('+watch(row.id)+')','',
      plain(row.artists)+' · '+(Object.hasOwn(reasons,row.reason)?reasons[row.reason]:'Проверить запись'),'',
      '[🔴 Заблокировать]('+action(sha,row.id,'block')+')　 [🟢 Отклонить]('+action(sha,row.id,'reject')+')','','---','')
  }
  return lines.join('\n')
}
