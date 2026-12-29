import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import fs from 'node:fs'
const name='checklist-filter-test-'+process.pid+'.html',file=new URL('../'+name,import.meta.url)
fs.writeFileSync(file,`<!doctype html><html><body><div id="root"></div><script type="module">
import React from 'react';import {createRoot} from 'react-dom/client';import {ChecklistSheet} from '/src/components/ChecklistSheet.tsx';import {NoteEditor} from '/src/components/NoteEditor.tsx';import '/src/index.css';
window.changes=[];
const content='- [ ] [urgency:80] Alpha physics study\\n- [ ] Beta errands\\n- [ ] [urgency:20] Gamma physics review';
createRoot(document.getElementById('root')).render(React.createElement(ChecklistSheet,{open:true,title:'Tasks',page:'todo',onPageChange:()=>{},onClose:()=>{}},React.createElement('div',{'data-checklist-page':'combined',className:'files-tab-panel'}),React.createElement('div',{'data-checklist-page':'todo','data-checklist-active':'true',className:'files-tab-panel'},React.createElement(NoteEditor,{compactChecklist:true,value:content,onChange:(...args)=>window.changes.push(args),onDelete:()=>{},onShare:()=>{},onPin:()=>{},pinned:false})),React.createElement('div',{'data-checklist-page':'work',className:'files-tab-panel'})));
</script></body></html>`,{flag:'wx'})
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true})
try{
 const page=await browser.newPage({viewport:{width:390,height:844}})
 await page.goto('http://127.0.0.1:5181/'+name)
 await page.locator('.apple-note-document li[data-checked]').first().waitFor()
 const scheduled=await page.evaluate(async()=>{const {matchesChecklistFilters}=await import('/src/lib/checklistFilters.ts');const filters={hideUnrated:false,query:'',hiddenItemIds:['expired']};return {completed:matchesChecklistFilters('Finished task',60,filters,true,'expired'),pending:matchesChecklistFilters('Past task',60,filters,false,'expired'),explicit:matchesChecklistFilters('Finished task',60,{...filters,hideChecked:true},true,'expired')}})
 assert.equal(scheduled.completed,true,'Completing a past scheduled task must not hide it')
 assert.equal(scheduled.pending,false,'Unrelated past-item filtering remains unchanged')
 assert.equal(scheduled.explicit,false,'Explicit hide-checked filters still work')

 await page.waitForTimeout(250)
 const baseline=await page.evaluate(()=>({html:document.querySelector('.apple-note-document').textContent,changes:window.changes.length}))
 const visible=()=>page.locator('.apple-note-document li[data-checked]:visible').count()
 assert.equal(await visible(),3)
 await page.getByRole('button',{name:'Hide tasks without urgency',exact:true}).click()
 assert.equal(await visible(),2)
 await page.getByRole('button',{name:'Search tasks',exact:true}).click()
 const search=page.getByRole('searchbox',{name:'Search task keywords'})
 await search.fill('GAMMA')
 assert.equal(await visible(),1)
 assert.equal(await page.locator('.checklist-search-match:visible').count(),1)
 await search.press('Escape')
 assert.equal(await visible(),2)
 await page.getByRole('button',{name:'Hide tasks without urgency',exact:true}).click()
 assert.equal(await visible(),3)
 assert.equal(await page.evaluate(()=>window.changes.length),baseline.changes,'Filtering must not save or delete tasks')
 assert.equal(await page.evaluate(()=>document.querySelector('.apple-note-document').textContent),baseline.html)
 await page.keyboard.press('Control+f')
 assert(await search.isVisible());assert(await search.evaluate(n=>document.activeElement===n))
 const bounds=await page.locator('.checklist-sheet-actions').boundingBox();assert(bounds.x>=0&&bounds.x+bounds.width<=390,'Header buttons fit mobile viewport')
 await page.screenshot({path:'/tmp/flow-checklist-filters.png'})
 console.log('Checklist filters: urgency toggle, case-insensitive search, highlight, Escape, keyboard shortcut, mobile header fit and unchanged document passed.')
}finally{await browser.close();fs.unlinkSync(file)}
