import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createGuard} from './index.js'

const catalog=JSON.parse(readFileSync(new URL('./catalog.json',import.meta.url)))
const guard=createGuard(catalog)
const check=(artists,title)=>guard({key:'vk:1_2',artists,title},{strict:false}).action

test('mix labels across the review catalog preserve artist identity',()=>{
  for(const {artists,title} of catalog.review){
    for(const label of ['Nightcore','Bass Boosted','Speed Up','Phonk Remix','ускоренная версия','8D Audio']){
      const variant=title+' ('+label+')'
      assert.equal(check(artists,variant),'review',variant)
      assert.equal(check('Другой исполнитель',variant),'unknown',variant)
    }
  }
})
test('prefix, title boundaries and reuploads',()=>{
  assert.equal(check('Канал','[Nightcore] Drake — Wants and Needs'),'review')
  assert.equal(check('Drake','Wants and Needs Nightcoreography'),'unknown')
  assert.equal(check('Drake','Wants and Needs Another Song'),'unknown')
  assert.equal(check('Канал','[Nightcore] Wants and Needs'),'unknown')
  assert.equal(check('SCHOKK','Дессар пидарас (Hardstyle Remix)'),'review')
  const local=createGuard({version:1,terms:[],tracks:[{artists:'Band',title:'Test',keys:['a'],action:'block',reason:'test'}]})
  assert.equal(local({key:'b',artists:'Band',title:'Test (Club Mix)'},{strict:false}).action,'review')
})
