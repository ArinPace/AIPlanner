import {chromium} from 'playwright-core'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const name='lazy-files-'+process.pid+'.html',file=new URL('../'+name,import.meta.url)
fs.writeFileSync(file,`<div id="root"></div><script type="module">import React from 'react';import {createRoot} from 'react-dom/client';import {FilesView} from '/src/components/FilesView.tsx';import {loadFiles,loadOpenedFile,saveFiles,setToken} from '/src/lib/api.ts';setToken('lazy-test');window.api={loadFiles,loadOpenedFile,saveFiles};window.renderFiles=()=>createRoot(document.getElementById('root')).render(React.createElement(FilesView,{active:true,username:'test',sidebar:false,setSidebar:()=>{},onUnsavedChange:()=>{}}));</script>`)
const browser=await chromium.launch({headless:true,executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'})
try{
 const page=await browser.newPage(),calls=[],patches=[]
 const notes=[{id:'a',name:'Alpha',format:'note',content:'- [ ] Task',folderId:null,updatedAt:'2026-12-14T20:00:00Z'},{id:'b',name:'Beta',format:'note',content:'Private unopened body',folderId:null,updatedAt:'2026-12-14T20:00:00Z'}]
 await page.route('**/api/files**',async route=>{const url=new URL(route.request().url());calls.push(url.pathname);if(url.pathname==='/api/files/metadata')return route.fulfill({json:{revision:7,partial:true,folders:[],files:notes.map(({content,...label})=>label),documents:[{id:'00000000-0000-4000-8000-000000000001',name:'Syllabus.pdf',folderId:null,kind:'pdf',size:1234,updatedAt:'2026-12-14T20:00:00Z'}]}});if(url.pathname==='/api/files/by-id')return route.fulfill({json:{revision:7,item:notes.find(note=>note.id===url.searchParams.get('id'))}});if(route.request().method()==='PATCH'){patches.push(route.request().postDataJSON());return route.fulfill({json:{ok:true,revision:8}})};throw Error('Unexpected eager request '+url.pathname)})
 await page.goto((process.env.PLANNER_TEST_ORIGIN||'http://127.0.0.1:5174')+'/'+name);await page.waitForFunction(()=>window.api)
 const state=await page.evaluate(()=>window.api.loadFiles())
 assert.equal(state.files.length,2);assert(state.files.every(file=>file.content===''&&file.contentLoaded===false));assert.deepEqual(calls,['/api/files/metadata'])
 const opened=await page.evaluate(()=>window.api.loadOpenedFile('a'));assert.equal(opened.item.content,'- [ ] Task');assert.deepEqual(calls,['/api/files/metadata','/api/files/by-id'])
 await page.evaluate(async()=>{const state=await window.api.loadFiles({maxAge:30000});const next={...state,files:state.files.map(file=>file.id==='a'?{...file,content:'- [x] Task'}:file)};await window.api.saveFiles(next)})
 assert.deepEqual(calls,['/api/files/metadata','/api/files/by-id','/api/files']);assert(!calls.includes('/api/files/batch'))
 await page.reload();await page.waitForFunction(()=>window.renderFiles);calls.length=0;await page.evaluate(()=>window.renderFiles());await page.locator('.text-file-row').filter({hasText:'Alpha'}).waitFor();assert.deepEqual(calls,['/api/files/metadata']);await page.locator('.text-file-row').filter({hasText:'Alpha'}).click();await page.getByRole('textbox',{name:'Note content',exact:true}).waitFor();assert.equal(await page.getByRole('textbox',{name:'Note content',exact:true}).locator('p').first().innerText(),'Task');assert.deepEqual(calls,['/api/files/metadata','/api/files/by-id']);
 const saved=page.waitForResponse(response=>new URL(response.url()).pathname==='/api/files'&&response.request().method()==='PATCH');await page.locator('input[type=checkbox]').first().check();await saved;assert.equal(patches.at(-1).syncChecks,true);assert(!calls.includes('/api/files/batch'));
 console.log('PASS: labels-only browsing, one-file opening, and saving without loading unopened bodies')
}finally{await browser.close();fs.unlinkSync(file)}
