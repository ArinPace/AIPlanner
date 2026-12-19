import {chromium} from 'playwright-core'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const fixture='file-sidebar-edit-'+process.pid+'.html'
fs.writeFileSync(fixture,`<div id="root"></div><script type="module">import React from 'react';import {createRoot} from 'react-dom/client';import {FilesView} from '/src/components/FilesView.tsx';import * as api from '/src/lib/api.ts';import '/src/index.css';import '/src/theme.css';document.documentElement.dataset.theme='dark';api.setToken('sidebar-edit');createRoot(document.getElementById('root')).render(React.createElement('div',{className:'app-shell'},React.createElement(FilesView,{active:true,username:'sidebar-edit',sidebar:true,setSidebar:()=>{},onUnsavedChange:()=>{}})));</script>`)
const stamp='2026-10-01T00:00:00Z',state={folders:[{id:'folder-a',parentId:null,name:'Folder A',color:'#123456',labels:[],updatedAt:stamp},{id:'folder-b',parentId:null,name:'Folder B',color:'#123456',labels:[],updatedAt:stamp}],files:[{id:'alpha',folderId:null,name:'Alpha',format:'note',content:'Keep Alpha content',updatedAt:stamp},{id:'beta',folderId:null,name:'Beta',format:'note',content:'Keep Beta content',updatedAt:stamp}],documents:[]}
state.files.push({id:'plain',folderId:null,name:'Gamma.txt',content:'Keep plain text',updatedAt:stamp})
let revision=1;const bodies=[],patches=[]
const browser=await chromium.launch({headless:true,executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'})
try{
 const page=await browser.newPage({viewport:{width:1200,height:900}});page.setDefaultTimeout(10000);page.on('pageerror',e=>console.log(e.message))
 await page.route('**/api/**',route=>{const req=route.request(),url=new URL(req.url());if(url.pathname==='/api/files/trash'){const ids=req.postDataJSON().ids;state.folders=state.folders.filter(item=>!ids.includes(item.id));revision++;return route.fulfill({json:{ok:true}})}if(url.pathname==='/api/files/bin')return route.fulfill({json:{items:[]}});if(url.pathname==='/api/files/metadata')return route.fulfill({json:{...state,revision,files:state.files.map(({content,...item})=>item)}});if(url.pathname==='/api/files/by-id'){const id=url.searchParams.get('id');bodies.push(id);return route.fulfill({json:{revision,item:state.files.find(item=>item.id===id)}})}if(url.pathname==='/api/files'&&req.method()==='PATCH'){const patch=req.postDataJSON();patches.push(patch);for(const section of ['folders','files','documents'])for(const item of patch.upserts?.[section]||[]){const index=state[section].findIndex(old=>old.id===item.id),old=state[section][index];state[section][index]={...old,...item,...(item.contentLoaded===false?{content:old.content}:{})};delete state[section][index].contentLoaded}return route.fulfill({json:{ok:true,revision:++revision}})}throw Error('Unexpected API '+url.pathname)})
 await page.goto((process.env.PLANNER_TEST_ORIGIN||'http://127.0.0.1:5176')+'/'+fixture)
 await page.getByRole('textbox',{name:'Note title',exact:true}).waitFor()
 assert.equal(await page.getByRole('button',{name:'Edit Beta',exact:true}).count(),0)
 assert.equal(await page.getByRole('button',{name:'Open file Beta',exact:true}).locator('svg').count(),0,'Default notes have no icon')
 assert.equal(await page.locator('.files-sidebar-heading').evaluate(el=>getComputedStyle(el).justifyContent),'flex-start')
 await page.getByRole('button',{name:'Open file Beta',exact:true}).click()
 await page.waitForFunction(()=>document.querySelector('[aria-label="Note title"]')?.value==='Beta')
 await page.getByRole('textbox',{name:'Note title',exact:true}).fill('Beta renamed')
 await page.getByRole('button',{name:'Open file Beta renamed',exact:true}).waitFor()
 await page.waitForTimeout(1600)
 assert.equal(state.files[1].name,'Beta renamed');assert.equal(state.files[1].content,'Keep Beta content')
 await page.getByRole('button',{name:'Edit Folder A',exact:true}).click()
 const dialog=page.getByRole('dialog',{name:'Edit name and color'});await dialog.waitFor();assert(await dialog.locator('.tag-color-palette .color-dot').count()>40)
 const saveColors=await dialog.getByRole('button',{name:'Save',exact:true}).evaluate(el=>({color:getComputedStyle(el).color,background:getComputedStyle(el).backgroundColor}))
 assert.equal(saveColors.color,'rgb(255, 255, 255)');assert.notEqual(saveColors.color,saveColors.background)
 await dialog.getByLabel('Custom item color').fill('#9c27b0');await dialog.getByRole('button',{name:'Save',exact:true}).click();await dialog.waitFor({state:'hidden'})
 assert.equal(state.folders[0].color,'#9c27b0');assert.equal(await page.locator('.files-sidebar .folder-disclosure').count(),0)
 const bodiesBeforeDrag=[...bodies]
 async function drag(sourceName,targetName,{cancel=false}={}){const source=page.getByRole('button',{name:sourceName,exact:true}),r=await source.boundingBox();await page.mouse.move(r.x+r.width/2,r.y+r.height/2);await page.mouse.down();await page.mouse.move(r.x+r.width/2+4,r.y+r.height/2+1);await page.locator('.files-drag-ghost').waitFor({timeout:300});assert.equal(await page.getByText('Move to top level',{exact:true}).count(),0);if(sourceName.startsWith('Folder'))assert(await page.locator('.files-drag-ghost svg').count()>0,'Folder icon travels with its row');const target=await (targetName==='root'?page.locator('.files-sidebar-search'):page.getByRole('button',{name:targetName,exact:true})).boundingBox();await page.mouse.move(target.x+target.width/2,target.y+target.height/2,{steps:8});assert(await page.locator('[data-file-drag-row]').evaluateAll(rows=>rows.some(row=>row.style.transform.includes('translateY('))),'Surrounding rows shift during drag');if(cancel)await page.keyboard.press('Escape');await page.mouse.up();await page.locator('.files-drag-ghost').waitFor({state:'hidden'})}
 const alpha=page.getByRole('button',{name:'Open file Alpha',exact:true}),beta=page.getByRole('button',{name:'Open file Beta renamed',exact:true})
 const aBox=await alpha.boundingBox(),bBox=await beta.boundingBox()
 await page.mouse.move(bBox.x+60,bBox.y+bBox.height/2);await page.mouse.down();await page.mouse.move(aBox.x+60,aBox.y+aBox.height/2,{steps:6})
 await page.locator('.files-drag-ghost').waitFor({timeout:300})
 await page.waitForTimeout(140)
 assert.equal(await beta.locator('..').evaluate(el=>getComputedStyle(el).opacity),'0','Original row is fully hidden while floating')
 const shifted=await alpha.boundingBox();assert(shifted.y>aBox.y+10,'The neighboring row makes real space')
 await page.mouse.up();await page.locator('.files-drag-ghost').waitFor({state:'hidden'})
 assert.deepEqual(await page.locator('.folder-navigation > .sidebar-file-row').evaluateAll(rows=>rows.map(row=>row.dataset.fileDragRow)),['beta','alpha','plain'],'Drop retains the reordered rows')
 assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem('ai-planner-files-order:sidebar-edit')).ids),['beta','alpha','plain'],'Order is remembered for this account in this browser')
 await drag('Open file Beta renamed','Folder A');await page.waitForFunction(()=>document.querySelector('[data-files-folder="folder-a"] .folder-nav')?.getAttribute('aria-expanded')==='true');assert.equal(state.files[1].folderId,'folder-a');assert.equal(state.files[1].content,'Keep Beta content')
 await drag('Folder A','Folder B');await page.waitForFunction(()=>document.querySelector('[data-files-folder="folder-b"] .folder-nav')?.getAttribute('aria-expanded')==='true');assert.equal(state.folders[0].parentId,'folder-b');assert.equal(state.files[1].folderId,'folder-a')
 const count=patches.length;await drag('Folder B','Folder A');await page.getByRole('alert').filter({hasText:/outside the selected folders|cannot be moved inside itself/}).waitFor();assert.equal(patches.length,count,'Reject folder cycles before writing')
 await drag('Open file Alpha','Folder B',{cancel:true});assert.equal(patches.length,count,'Escape cancels without writes')
 assert.deepEqual(bodies,bodiesBeforeDrag,'Drag operations never bulk-load note bodies')
 await page.getByRole('button',{name:'Open file Beta renamed'}).click();await page.waitForFunction(()=>document.querySelector('[aria-label="Note title"]')?.value==='Beta renamed')
 await page.getByRole('button',{name:'Select items',exact:true}).click();await page.getByRole('checkbox',{name:'Select Folder A',exact:true}).check();await page.getByRole('checkbox',{name:'Select Beta renamed',exact:true}).check()
 await drag('Folder A','root');await page.waitForTimeout(1400)
 assert.equal(state.folders[0].parentId,null);assert.equal(state.files[1].folderId,'folder-a','Selected descendants stay inside their moved folder');assert.equal(state.files[1].content,'Keep Beta content')

 await page.getByRole('button',{name:'Edit Gamma.txt',exact:true}).click();await dialog.getByRole('textbox',{name:'Item name'}).fill('Gamma renamed');await dialog.getByRole('button',{name:'Save',exact:true}).click();await dialog.waitFor({state:'hidden'});assert.equal(state.files[2].name,'Gamma renamed.txt');assert.equal(state.files[2].content,'Keep plain text');assert(!bodies.includes('plain'))
 await page.getByRole('button',{name:'Edit Folder B',exact:true}).click()
 page.once('dialog',dialog=>dialog.accept())
 await dialog.getByRole('button',{name:'Move to Bin',exact:true}).click()
 await dialog.waitFor({state:'hidden'})
 assert(!state.folders.some(folder=>folder.id==='folder-b'),'Edit popup moves its folder to the Bin')
 console.log('PASS shared tag palette, metadata-only rename/recolor, persistent icon color, immediate mouse lift, displaced rows, remembered ordering, nested folder move, cycle protection and cancellation')
}finally{await browser.close();fs.unlinkSync(fixture)}
