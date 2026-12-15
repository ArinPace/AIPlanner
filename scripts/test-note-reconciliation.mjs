import {chromium} from 'playwright-core'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const name='note-reconcile-'+process.pid+'.html'
fs.writeFileSync(name,`<div id="root"></div><script type="module">import React from 'react';import {createRoot} from 'react-dom/client';import {FilesView} from '/src/components/FilesView.tsx';import * as api from '/src/lib/api.ts';import '/src/index.css';api.setToken('note-merge-test');window.api=api;createRoot(document.getElementById('root')).render(React.createElement(FilesView,{standaloneTodo:true,preloadChecklist:true,workMode:true,active:true,todoRequest:1,username:'test',sidebar:false,setSidebar:()=>{},onUnsavedChange:()=>{}}));</script>`)
const browser=await chromium.launch({headless:true,executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'})
try{
 const page=await browser.newPage();page.setDefaultTimeout(12000)
 const id='00000000-0000-4000-8000-000000000001',task='00000000-0000-4000-8000-000000000002',extra='00000000-0000-4000-8000-000000000003'
 const line=(text,checked=false)=>`- [${checked?'x':' '}] [urgency:50] [item:${task}] ${text}`
 let revision=7,writes=0,targetReads=0,race=true,reject=false;const snapshots=[],calls=[]
 const original={id,name:'Work',systemRole:'work',format:'note',folderId:null,content:line('Base task'),updatedAt:'2026-12-15T10:00:00Z'}
 let work={...original,richTextSource:original.content,richText:JSON.stringify({type:'doc',content:[{type:'taskList',content:[{type:'taskItem',attrs:{checked:false,entryDraft:false,urgency:50,checklistId:task},content:[{type:'paragraph',content:[{type:'text',text:'Base task'}]}]}]},{type:'paragraph'}]})}
 await page.route('**/api/files**',async route=>{
  const req=route.request(),url=new URL(req.url());calls.push(req.method()+' '+url.pathname)
  if(url.pathname==='/api/files/metadata'){const {content,richText,richTextSource,...label}=work;return route.fulfill({json:{revision,folders:[],files:[label],documents:[]}})}
  if(url.pathname==='/api/files/system-note')return route.fulfill({json:{revision,folders:[],files:url.searchParams.get('role')==='work'?[work]:[],documents:[]}})
  if(url.pathname==='/api/files/by-id'){targetReads++;assert.equal(url.searchParams.get('id'),id);return route.fulfill({json:{revision,item:work}})}
  if(url.pathname==='/api/files'&&req.method()==='PATCH'){
   writes++
   if(race){race=false;work={...work,content:work.content+'\n'+`- [ ] [item:${extra}] Added during save`};revision++;return route.fulfill({status:409,json:{error:'Files changed in another tab.'}})}
   if(reject)return route.fulfill({status:503,json:{error:'Temporary save outage'}})
   const patch=req.postDataJSON();assert.equal(patch.revision,revision);assert(!patch.removeIds?.length);assert.equal(patch.upserts.files.length,1)
   snapshots.push(structuredClone(work));work=patch.upserts.files[0];return route.fulfill({json:{ok:true,revision:++revision}})
  }
  throw Error('Unexpected request '+url.pathname)
 })
 await page.goto((process.env.PLANNER_TEST_ORIGIN||'http://127.0.0.1:5174')+'/'+name)
 const editor=page.getByRole('textbox',{name:'Note content',exact:true});await editor.waitFor()
 work={...work,content:line('Agent edited task'),richText:undefined,richTextSource:undefined};revision++
 await editor.locator('input[type=checkbox]').first().check()
 await page.waitForFunction(()=>window.api.peekChecklistCache()?.revision===10)
 assert(work.content.includes(line('Agent edited task',true)));assert(work.content.includes('Added during save'))
 assert.equal(writes,2);assert.equal(targetReads,2);assert.equal(snapshots.length,1);assert(snapshots[0].content.includes('Agent edited task'))
 assert.equal(await page.getByText('This note changed elsewhere.',{exact:false}).count(),0)
 await editor.getByText('Agent edited task',{exact:true}).waitFor()
 // Both edit the same text: preserve the user's current version and retain
 // the prior server version through the existing write-history path.
 const previous=structuredClone(work);work={...work,content:line('Concurrent agent wording',true)};revision++
 const result=await page.evaluate(async({before,local})=>window.api.saveNoteVersion(before,local),{before:previous,local:{...previous,content:line('User wording',true),richText:undefined,richTextSource:undefined}})
 assert.equal(result.conflicts,1);assert(work.content.includes('User wording'));assert(snapshots.at(-1).content.includes('Concurrent agent wording'))
 // A real outage must not create an endless autosave loop.
 reject=true
 await page.waitForTimeout(100)
 const checkbox=editor.locator('input[type=checkbox]').first();await checkbox.uncheck()
 await page.getByRole('alert').getByText('Temporary save outage',{exact:false}).waitFor()
 const failedWrites=writes;await page.waitForTimeout(2800);assert.equal(writes,failedWrites,'Failed unchanged draft must not retry every debounce')
 assert(!calls.some(c=>c.includes('/batch')||c.includes('/manifest')))
 console.log('PASS: agent/user race reconciles checkbox and wording, one retry preserves new tasks, same-field versions retained, no stale banner or autosave retry loop')
}finally{await browser.close();fs.unlinkSync(name)}
