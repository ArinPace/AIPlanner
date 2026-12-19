import {chromium} from 'playwright-core'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const name='file-navigation-'+process.pid+'.html'
fs.writeFileSync(name,`<div id="root"></div><script type="module">import React from 'react';import {createRoot} from 'react-dom/client';import {FilesView} from '/src/components/FilesView.tsx';import * as api from '/src/lib/api.ts';import '/src/index.css';api.setToken('file-navigation-test');createRoot(document.getElementById('root')).render(React.createElement('div',{className:'app-shell'},React.createElement(FilesView,{username:'navigation-test',active:true,sidebar:true,setSidebar:()=>{},onUnsavedChange:()=>{}})));</script>`)
const stamp='2026-10-01T00:00:00Z',folders=[['science',null,'Science'],['empty',null,'Empty'],['parent',null,'Parent'],['child','parent','Child']].map(([id,parentId,name])=>({id,parentId,name,color:'#123456',labels:[],updatedAt:stamp}))
const notes=[['root-a',null,'Alpha root'],['root-z',null,'Zulu root with a title much too long to fit in a narrow sidebar'],['alpha','science','Alpha note'],['beta','science','Beta note'],['nested','child','Nested note']].map(([id,folderId,name])=>({id,folderId,name,format:'note',content:'Body for '+id,updatedAt:stamp}))
const browser=await chromium.launch({headless:true,executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'})
try{
 const page=await browser.newPage({viewport:{width:1200,height:900}});page.setDefaultTimeout(10000)
 const bodies=[],metadata=[],patches=[];page.on('pageerror',error=>console.log(error.message))
 await page.route('**/api/**',route=>{const url=new URL(route.request().url());if(url.pathname==='/api/files'&&route.request().method()==='PATCH'){patches.push(route.request().postDataJSON());return route.fulfill({json:{ok:true,revision:1}})}if(url.pathname==='/api/files/metadata'){metadata.push(url.pathname);return route.fulfill({json:{revision:1,folders,files:notes.map(({content,...note})=>note),documents:[]}})}if(url.pathname==='/api/files/by-id'){const id=url.searchParams.get('id');bodies.push(id);return route.fulfill({json:{revision:1,item:notes.find(note=>note.id===id)}})}throw Error('Unexpected request: '+url.pathname)})
 await page.goto((process.env.PLANNER_TEST_ORIGIN||'http://127.0.0.1:5176')+'/'+name)
 await page.getByRole('textbox',{name:'Note title',exact:true}).waitFor();assert.equal(await page.getByRole('textbox',{name:'Note title',exact:true}).inputValue(),'Alpha root');assert.deepEqual(bodies,['root-a'],'Startup only opens one note body')
 assert.equal(await page.locator('.files-content:visible').count(),0,'Never show the folder-card menu')
 const long=page.getByRole('button',{name:'Open file '+notes[1].name}).locator('span');assert.equal(await long.evaluate(el=>getComputedStyle(el).textOverflow),'ellipsis');assert(await long.evaluate(el=>el.scrollWidth>el.clientWidth))
 await page.getByRole('button',{name:'Science',exact:true}).click();await page.waitForFunction(()=>document.querySelector('[aria-label="Note title"]')?.value==='Alpha note');assert.equal(await page.getByRole('button',{name:'Science',exact:true}).getAttribute('aria-expanded'),'true')
 await page.getByRole('button',{name:'Sort: A–Z. Switch to recently added',exact:true}).click();assert.deepEqual(bodies,['root-a','alpha'],'Sorting does not download note contents')
 const roots=await page.locator('.folder-navigation > .sidebar-file-row button').allTextContents();assert(roots[0].startsWith('Zulu'))
 await page.getByRole('button',{name:'Science',exact:true}).click();await page.getByRole('button',{name:'Science',exact:true}).click();await page.waitForFunction(()=>document.querySelector('[aria-label="Note title"]')?.value==='Beta note')
 await page.getByRole('button',{name:'Empty',exact:true}).click();await page.getByText('Choose a file',{exact:true}).waitFor();assert.equal(await page.locator('.files-content:visible').count(),0)
 await page.getByRole('button',{name:'Parent',exact:true}).click();await page.waitForFunction(()=>document.querySelector('[aria-label="Note title"]')?.value==='Nested note');assert.equal(await page.getByRole('button',{name:'Child',exact:true}).getAttribute('aria-expanded'),'true')
 await page.getByRole('searchbox',{name:'Search files and folders'}).fill('Zulu');assert.equal(await page.locator('.sidebar-file-row').count(),1);assert.equal(bodies.length,4,'Search only filters metadata')
 await page.getByRole('searchbox',{name:'Search files and folders'}).fill('')
 assert.equal(await page.getByRole('button',{name:'Note history',exact:true}).count(),0,'Regular notes have no history action')
 const beforeReopen=[...bodies]
 await page.getByRole('button',{name:'Open file Alpha root',exact:true}).click()
 await page.waitForFunction(()=>document.querySelector('[aria-label="Note title"]')?.value==='Alpha root')
 await page.getByRole('button',{name:'Open file Nested note',exact:true}).click()
 await page.waitForFunction(()=>document.querySelector('[aria-label="Note title"]')?.value==='Nested note')
 assert.deepEqual(bodies,beforeReopen,'Reopening unchanged notes uses their already loaded contents')
 await page.getByRole('button',{name:'Add item in sidebar',exact:true}).click()
 await page.getByRole('menuitem',{name:'New note',exact:true}).click()
 await page.getByRole('button',{name:'Open file New Note',exact:true}).waitFor({timeout:500})
 assert.equal(patches.length,0,'New note appears before debounce or server save')
 await page.waitForTimeout(1500)
 assert.equal(patches.length,1,'Visible draft still autosaves')
 console.log('PASS immediate unsaved sidebar entry, cached note reopening, regular-note history removed, first-note startup, folder navigation and metadata-only search')
}finally{await browser.close();fs.unlinkSync(name)}
