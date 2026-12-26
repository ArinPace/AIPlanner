import {chromium} from 'playwright-core'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const file='checklist-pages-'+process.pid+'.html'
fs.writeFileSync(file,`<div id="root"></div><script type="module">
import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import {ChecklistSheet} from '/src/components/ChecklistSheet.tsx';import {FilesView} from '/src/components/FilesView.tsx';import {CombinedChecklist} from '/src/components/CombinedChecklist.tsx';import {useChecklistPages} from '/src/lib/useChecklistPages.ts';import * as api from '/src/lib/api.ts';import '/src/index.css';api.setToken('custom-page-test');window.api=api;
function App(){const custom=useChecklistPages(),[page,setPage]=useState('todo');window.currentPage=page;const pages=['combined','todo','work',...custom.map(note=>note.id)];return React.createElement(ChecklistSheet,{open:true,title:'Tasks',page,onPageChange:setPage,onClose:()=>{},customPages:custom,pageColors:{todo:'#d50000',work:'#1a73e8'}},...pages.map(id=>React.createElement('div',{key:id,className:'files-tab-panel','data-checklist-page':id,'data-checklist-active':page===id,inert:page!==id,'aria-hidden':page!==id},id==='combined'?React.createElement(CombinedChecklist,{active:page===id,events:[]}):React.createElement(FilesView,{standaloneTodo:true,preloadChecklist:true,checklistNoteId:['todo','work'].includes(id)?undefined:id,workMode:id==='work',active:page===id,todoRequest:1,username:'test',sidebar:false,setSidebar:()=>{},onUnsavedChange:()=>{}}))));}createRoot(document.getElementById('root')).render(React.createElement(App));
</script>`)
const browser=await chromium.launch({headless:true,executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'})
try{
 const page=await browser.newPage({viewport:{width:1200,height:900}});page.setDefaultTimeout(10000);page.on('pageerror',error=>console.log('PAGE ERROR',error.message))
 let revision=1,created=0;const mutations=[]
 let notes=['todo','work'].map(id=>({id,name:id==='todo'?'To do':'Work',systemRole:id,format:'note',folderId:null,content:'- [ ] '+id+' original task',updatedAt:'2026-12-24T10:00:00Z'}))
 await page.route('**/api/**',async route=>{const request=route.request(),url=new URL(request.url())
  if(url.pathname==='/api/files/metadata')return route.fulfill({json:{revision,folders:[],documents:[],files:notes.map(({content,richText,richTextSource,...note})=>note)}})
  if(url.pathname==='/api/files/system-note')return route.fulfill({json:{revision,folders:[],documents:[],files:notes.filter(note=>note.systemRole===url.searchParams.get('role'))}})
  if(url.pathname==='/api/files/by-id')return route.fulfill({json:{revision,item:notes.find(note=>note.id===url.searchParams.get('id'))}})
  if(url.pathname==='/api/files'&&request.method()==='PATCH'){const patch=request.postDataJSON();for(const note of patch.upserts.files)Object.assign(notes.find(old=>old.id===note.id),note);return route.fulfill({json:{ok:true,revision:++revision}})}
  if(url.pathname==='/api/checklist-pages'){const input=request.postDataJSON();mutations.push(input);let id=input.id
   if(input.action==='create'){id='11111111-1111-4111-8111-'+String(++created).padStart(12,'0');notes.push({id,name:input.name,format:'note',folderId:null,tags:['planner:checklist-page','tag:'+id],color:'#12ab34',content:'',updatedAt:new Date().toISOString()})}
   if(input.action==='rename')Object.assign(notes.find(note=>note.id===id),{name:input.name,updatedAt:new Date().toISOString()})
   if(input.action==='delete')notes=notes.filter(note=>note.id!==id)
   return route.fulfill({json:{ok:true,id,revision:++revision,removedEvents:0}})
  }
  throw Error('Unexpected route '+request.method()+' '+url.pathname)
 })
 await page.goto((process.env.PLANNER_TEST_ORIGIN||'http://127.0.0.1:5176')+'/'+file)
 await page.getByRole('button',{name:'Toggle task notes sidebar'}).click()
 assert.equal(await page.getByRole('button',{name:/Edit page /}).count(),0,'Default pages have no edit icon')
 assert.equal(await page.locator('#checklist-notes-sidebar .checklist-page-open').filter({hasText:'Tasks'}).locator('.checklist-tag-icon').evaluate(node=>getComputedStyle(node).backgroundColor),'rgb(213, 0, 0)')
 assert.equal(await page.locator('#checklist-notes-sidebar .checklist-page-open').filter({hasText:'Combined'}).locator('.checklist-tag-icon').count(),0)
 await page.getByRole('button',{name:'Add checklist page',exact:true}).click();await page.getByRole('textbox',{name:'Page name'}).fill('Errands');await page.getByRole('button',{name:'Save',exact:true}).click()
 await page.getByRole('heading',{name:'Errands',exact:true}).waitFor();const id=notes.find(note=>note.name==='Errands').id
 assert.equal(await page.getByRole('button',{name:/Edit page /}).count(),0,'Tag pages have no redundant edit controls')
 assert.equal(await page.locator('#checklist-notes-sidebar .checklist-page-open').filter({hasText:'Errands'}).locator('.checklist-tag-icon').evaluate(node=>getComputedStyle(node).backgroundColor),'rgb(18, 171, 52)')
 await page.getByRole('button',{name:'Add item',exact:true}).click()
 const active=page.locator('[data-checklist-active="true"]');const urgency=active.getByRole('spinbutton',{name:'Urgency for checklist item'}).first();await urgency.fill('50');await urgency.press('Enter');await page.keyboard.type('Buy coffee filters');await page.keyboard.press('Enter')
 await page.waitForFunction(()=>window.api.peekChecklistCache()?.files.some(note=>note.content.includes('Buy coffee filters')))
 await page.evaluate(async id=>window.api.changeChecklistPage({action:'rename',id,name:'Shopping',revision:window.api.peekChecklistCache().revision}),id);await page.getByRole('heading',{name:'Shopping',exact:true}).waitFor()
 assert(notes.find(note=>note.id===id).content.includes('Buy coffee filters'),'Rename preserves tasks')
 assert(notes.find(note=>note.id===id).tags.includes('tag:'+id),'Saving tasks preserves the calendar tag binding')
 await page.locator('#checklist-notes-sidebar .checklist-page-open').filter({hasText:'Combined'}).click();await page.getByRole('checkbox',{name:'Complete Buy coffee filters'}).waitFor()
 await page.locator('#checklist-notes-sidebar .checklist-page-open').filter({hasText:'Work'}).click();await page.keyboard.press('ArrowRight');await page.waitForFunction(id=>window.currentPage===id,id)
 await page.evaluate(async id=>window.api.changeChecklistPage({action:'delete',id,revision:window.api.peekChecklistCache().revision}),id);await page.locator('#checklist-notes-sidebar .checklist-page-open').filter({hasText:'Tasks'}).click();await page.waitForFunction(()=>window.currentPage==='todo')
 assert(!notes.some(note=>note.id===id));assert.equal(notes.length,2);assert(notes.every(note=>note.content.includes('original task')));assert.deepEqual(mutations.map(input=>input.action),['create','rename','delete'])
 for(const width of [1200,390]){await page.setViewportSize({width,height:900});const toggle=await page.getByRole('button',{name:'Toggle task notes sidebar'}).boundingBox(),plus=await page.getByRole('button',{name:'Add checklist page',exact:true}).boundingBox();assert(Math.abs((toggle.y+toggle.height/2)-(plus.y+plus.height/2))<2,'Sidebar plus aligns with toggle');assert.equal(await page.getByRole('button',{name:/Edit page /}).count(),0)}
 console.log('PASS: page creation, tag-managed rename/delete, no redundant edit icons, toolbar plus alignment on desktop and phone, task editing, Combined and protected defaults')
}finally{await browser.close();fs.unlinkSync(file)}
