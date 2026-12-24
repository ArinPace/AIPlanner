import {chromium} from 'playwright-core'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const name='checklist-preload-'+process.pid+'.html'
fs.writeFileSync(name,`<div id="root"></div><script type="module">
import React from 'react';import {createRoot} from 'react-dom/client';import {CompletionToast} from '/src/components/CompletionToast.tsx';import {FilesView} from '/src/components/FilesView.tsx';import {CombinedChecklist} from '/src/components/CombinedChecklist.tsx';import * as api from '/src/lib/api.ts';import '/src/index.css';api.setToken('checklist-test');window.api=api;const root=createRoot(document.getElementById('root'));window.renderTest=(tab='calendar')=>root.render(React.createElement(React.Fragment,null,React.createElement(CompletionToast),...['todo','work'].map(role=>React.createElement('div',{key:role,hidden:tab!==role},React.createElement(FilesView,{standaloneTodo:true,preloadChecklist:true,workMode:role==='work',active:tab===role,todoRequest:1,username:'test',sidebar:false,setSidebar:()=>{},onUnsavedChange:()=>{}}))),React.createElement('div',{hidden:tab!=='combined'},React.createElement(CombinedChecklist,{active:tab==='combined',events:[]}))));window.renderTest();
</script>`)
const browser=await chromium.launch({headless:true,executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'})
try{
 const page=await browser.newPage();page.setDefaultTimeout(10000);page.on('pageerror',e=>console.log('PAGE ERROR',e.stack));const calls=[],patches=[];let revision=7,completionChangedFiles=false
 const notes=[{id:'todo',name:'To do',systemRole:'todo',content:'- [ ] [urgency:50] [item:00000000-0000-4000-8000-000000000001] Task from Tasks'}, {id:'work',name:'Work',systemRole:'work',content:'- [ ] [urgency:80] [item:00000000-0000-4000-8000-000000000002] Assignment from Work'}, {id:'private',name:'Unopened private note',content:'MUST NOT DOWNLOAD'}].map(n=>({...n,...(n.systemRole?{richTextSource:n.content,richText:JSON.stringify({type:'doc',content:[{type:'taskList',content:[{type:'taskItem',attrs:{checked:false,entryDraft:false,urgency:n.systemRole==='todo'?50:80,checklistId:n.systemRole==='todo'?'00000000-0000-4000-8000-000000000001':'00000000-0000-4000-8000-000000000002'},content:[{type:'paragraph',content:[{type:'text',text:n.systemRole==='todo'?'Task from Tasks':'Assignment from Work'}]}]}]},{type:'paragraph'}]})}:{}),format:'note',folderId:null,updatedAt:'2026-12-15T10:00:00Z'}))
 await page.route('**/api/files**',async route=>{
  const req=route.request(),url=new URL(req.url());calls.push(req.method()+' '+url.pathname+url.search)
  if(url.pathname==='/api/files/metadata')return route.fulfill({json:{revision,folders:[],documents:[],files:notes.map(({content,richText,richTextSource,...n})=>n)}})
  if(url.pathname==='/api/files/by-id'){const item=notes.find(n=>n.id===url.searchParams.get('id'));assert(item?.systemRole,'Only a checklist may be reread on save');return route.fulfill({json:{revision,item}})}
  if(url.pathname==='/api/files/system-note')return route.fulfill({json:{revision,folders:[],documents:[],files:notes.filter(n=>n.systemRole===url.searchParams.get('role'))}})
  if(url.pathname==='/api/files'&&req.method()==='PATCH'){
   const patch=req.postDataJSON();patches.push(patch);assert(!patch.removeIds?.length,'A partial checklist save must never remove other files')
   for(const item of patch.upserts?.files||[]){assert(['todo','work'].includes(item.id));Object.assign(notes.find(n=>n.id===item.id),item)}
   return route.fulfill({json:{ok:true,revision:++revision,completionChangedFiles,completionSummary:patch.syncChecks?'1 checklist item synced. 1 linked calendar block synced.':undefined}})
  }
  throw Error('Unexpected file-body request: '+req.method()+' '+url.pathname)
 })
 await page.clock.install()
 await page.goto((process.env.PLANNER_TEST_ORIGIN||'http://127.0.0.1:5174')+'/'+name)
 await page.waitForFunction(()=>window.api?.peekChecklistCache()?.files.filter(n=>n.contentLoaded!==false).length===2)
 assert.equal(calls.length,3,'Startup makes one metadata request and two canonical-note requests')
 assert.equal(await page.evaluate(()=>window.api.peekChecklistCache().files.find(n=>n.id==='private').content),'')
 for(const tab of ['combined','todo','work','combined','todo','work']){
  await page.evaluate(tab=>window.renderTest(tab),tab)
  if(tab==='combined')await page.getByRole('checkbox',{name:/Complete Task from Tasks/}).waitFor()
  else await page.getByRole('textbox',{name:'Note content',exact:true}).filter({visible:true}).waitFor().catch(async e=>{console.log(await page.locator('body').innerText());throw e})
 }
 await page.evaluate(()=>window.dispatchEvent(new Event('focus')))
 await page.clock.fastForward(180000)
 assert.equal(calls.length,3,'Tab changes, focus and three idle minutes must not reload notes')
 await page.evaluate(()=>window.renderTest('combined'))
 await page.getByRole('checkbox',{name:/Complete Task from Tasks/}).check()
 await page.waitForFunction(()=>window.api.peekChecklistCache().revision===8)
 assert.equal(patches.length,1);assert.equal(patches[0].syncChecks,true)
 assert.equal(calls.length,5,'Completion reads only its current note, then writes it')
 assert(notes.find(n=>n.id==='todo').content.includes('[x]'))
 await page.getByRole('status').filter({hasText:'1 checklist item synced.'}).waitFor()
 const toast=page.locator('.completion-toast');assert(await toast.isVisible());const box=await toast.boundingBox();assert(box.x>page.viewportSize().width/2,'Confirmation appears in the right corner')
 await page.getByRole('button',{name:'Dismiss completion confirmation'}).click();assert.equal(await toast.count(),0)
 assert.equal(notes.find(n=>n.id==='private').content,'MUST NOT DOWNLOAD')
 completionChangedFiles=true
 await page.getByRole('checkbox',{name:/Complete Assignment from Work/}).check()
 await page.waitForFunction(()=>window.api.peekChecklistCache()?.revision===9)
 assert.equal(calls.filter(c=>c.startsWith('GET ')).length,8,'Completion reconciliation reloads only metadata and the two canonical notes once')
 assert.equal(patches.at(-1).syncChecks,true)
 assert(!calls.some(c=>c.includes('/batch')||c.includes('manifest=1')))
 completionChangedFiles=false
 const priority=page.getByRole('spinbutton',{name:'Urgency for Task from Tasks'})
 await priority.fill('72');await priority.press('Enter')
 const title=page.getByRole('textbox',{name:'Edit Task from Tasks',exact:true})
 await title.fill('Edited through Combined')
 assert.equal(patches.length,2,'Typing must not save or resort the row')
 await title.press('Enter')
 await page.waitForFunction(()=>window.api.peekChecklistCache()?.revision===10)
 assert.equal(patches.length,3)
 assert.equal(patches.at(-1).syncChecks,undefined,'Text edits do not trigger completion synchronization')
 assert(notes.find(n=>n.id==='todo').content.includes('[urgency:72]'))
 assert(notes.find(n=>n.id==='todo').content.includes('Edited through Combined'))
 assert(notes.find(n=>n.id==='todo').content.includes('[item:00000000-0000-4000-8000-000000000001]'))
 await page.getByRole('checkbox',{name:/Complete Edited through Combined/}).uncheck()
 await page.waitForFunction(()=>window.api.peekChecklistCache()?.revision===11)
 assert.equal(patches.at(-1).syncChecks,true);assert(notes.find(n=>n.id==='todo').content.includes('- [ ] [urgency:72]'))
 await page.locator('.completion-toast').waitFor()
 await page.evaluate(()=>window.api.setToken('different-account'))
 assert.equal(await page.evaluate(()=>window.api.peekChecklistCache()),null,'Account changes clear the checklist cache')
 console.log('PASS: one startup load for Tasks/Work, cached Combined, no other note bodies, no tab/focus/timer reloads, isolated checkbox save, account isolation')
}finally{await browser.close();fs.unlinkSync(name)}
