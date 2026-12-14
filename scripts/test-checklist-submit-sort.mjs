import {chromium} from 'playwright-core'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const name='checklist-submit-'+process.pid+'.html',file=new URL('../'+name,import.meta.url)
fs.writeFileSync(file,`<div id="root"></div><script type="module">
import React from 'react';import {createRoot} from 'react-dom/client';import {NoteEditor} from '/src/components/NoteEditor.tsx';import '/src/index.css';
localStorage.setItem('planner-checklist-sort','urgency');window.changes=[];
createRoot(document.getElementById('root')).render(React.createElement('dialog',{open:true},React.createElement('section',{className:'files-tab-panel','data-checklist-active':'true'},React.createElement('button',{className:'checklist-add-item',onClick:()=>window.dispatchEvent(new Event('planner-add-checklist-item'))},'Add task'),React.createElement(NoteEditor,{value:'- [ ] [urgency:80] Alpha high\\n- [ ] [urgency:20] Beta low',compactChecklist:true,onChange:(md)=>window.changes.push(md),onPin:()=>{},onShare:()=>{},onDelete:()=>{}}))));
</script>`)
const browser=await chromium.launch({headless:true,executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'})
try{
 const page=await browser.newPage();page.on('pageerror',e=>console.log('PAGE ERROR',e.message));page.setDefaultTimeout(10000);await page.goto((process.env.PLANNER_TEST_ORIGIN||'http://127.0.0.1:5174')+'/'+name)
 const rows=page.locator('li[data-checked]');await rows.first().waitFor()
 const titles=()=>rows.evaluateAll(nodes=>nodes.map(n=>n.querySelector('p')?.textContent.trim()||''))
 await rows.first().locator('div[contenteditable],p').last().click();await rows.first().locator('input[type=checkbox]').click()
 assert.deepEqual(await titles(),['Beta low','Alpha high'],'Checkbox sorts while title editor retains focus')
 await rows.last().locator('input[type=checkbox]').click();assert.deepEqual(await titles(),['Alpha high','Beta low'])
 await page.getByRole('button',{name:'Add task',exact:true}).click();const urgency=rows.first().locator('input.task-urgency');await urgency.fill('40');await urgency.press('Enter');await page.keyboard.type('New draft')
 assert.deepEqual(await titles(),['New draft','Alpha high','Beta low'],'Typing a new task does not move it')
 await page.locator('body').click({position:{x:5,y:5}});await page.waitForTimeout(20);assert.deepEqual(await titles(),['New draft','Alpha high','Beta low'],'Blur does not submit a new task')
 await rows.nth(1).locator('input[type=checkbox]').click();assert.deepEqual(await titles(),['New draft','Beta low','Alpha high'],'Existing completion sorts without submitting the draft')
 await rows.last().locator('input[type=checkbox]').click();await rows.first().locator('p').click()
 await page.keyboard.press('Enter');assert.deepEqual(await titles(),['Alpha high','New draft','Beta low'],'Title Enter commits and sorts without another blank row')
 console.log('PASS: immediate checkbox sorting and urgency Enter → title → Enter submission')
}finally{await browser.close();fs.unlinkSync(file)}
