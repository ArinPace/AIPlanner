import {chromium} from 'playwright-core'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const browser=await chromium.launch({headless:true,executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'})
const tagId='11111111-1111-4111-8111-111111111111'
const fixture=fs.readFileSync('ios/AIPlanner/UITestFixture.js','utf8').replaceAll("'school'",JSON.stringify(tagId))
try{
 for(const desktop of [true,false]){
  const page=await browser.newPage({viewport:desktop?{width:1280,height:900}:{width:390,height:844}})
  await page.addInitScript({content:'globalThis.__plannerFixtureSignedIn=true;'+fixture})
  await page.addInitScript(({desktop,tagId})=>{
   window.plannerNativeDesktop=desktop
   window.webkit={messageHandlers:{plannerNative:{postMessage:async()=>({})}}}
   document.addEventListener('DOMContentLoaded',()=>{if(desktop){document.documentElement.dataset.macApp='true';document.documentElement.dataset.macUnifiedToolbar='true'}else document.documentElement.dataset.iphoneApp='true'})
   const note={id:'22222222-2222-4222-8222-222222222222',name:'Classes',format:'note',folderId:null,updatedAt:new Date().toISOString(),tags:['planner:checklist-page','tag:'+tagId],content:'- [ ] [urgency:80] Class preparation'}
   const original=window.fetch
   window.fetch=async(input,options)=>{
    const url=new URL(typeof input==='string'?input:input.url,location.href)
    if(url.pathname==='/api/files/metadata')return Response.json({revision:1,files:[note],documents:[],folders:[]})
    if(url.pathname==='/api/files/by-id')return Response.json({revision:1,item:note})
    if(url.pathname==='/api/checklist-pages/sync-tags')return Response.json({changed:false,filesRevision:1,calendarRevision:1})
    return original(input,options)
   }
  },{desktop,tagId})
  await page.goto(process.env.PLANNER_TEST_URL||'http://127.0.0.1:5181')
  if(desktop){
   await page.getByRole('button',{name:'Edit Classes',exact:true}).click()
   assert.equal(await page.getByRole('textbox',{name:'Tag name',exact:true}).inputValue(),'Classes')
   await page.getByRole('button',{name:'Cancel',exact:true}).click()
   await page.getByRole('button',{name:'Open Classes list',exact:true}).click()
   await page.locator('.checklist-sheet.is-fullscreen[open]').waitFor()
   await page.locator('[data-checklist-page="22222222-2222-4222-8222-222222222222"][data-checklist-active=true]').waitFor()
   const sheet=await page.locator('.checklist-sheet').boundingBox(),main=await page.locator('.calendar-main').boundingBox()
   for(const dimension of ['x','y','width','height'])assert(Math.abs(sheet[dimension]-main[dimension])<1,'Tag list fills calendar '+dimension)
   assert.equal(await page.locator('.tag-form').count(),0,'Laptop tag name opens its list instead of editing')
   assert((await page.locator('.tag-section-head h2').textContent()).startsWith('Lists'),'Laptop section is named Lists')
   assert.equal(await page.getByRole('button',{name:'To-do',exact:true}).count(),0,'Laptop has no separate To-do button')
   assert.equal(await page.getByRole('button',{name:'Toggle task notes sidebar',exact:true}).count(),0,'Laptop has no duplicate task sidebar')
   const close=await page.getByRole('button',{name:'Close list',exact:true}).boundingBox()
   assert(close.x>=sheet.x&&close.x<sheet.x+45,'Close button sits at the left of the open list')
   await page.getByRole('button',{name:'Close list',exact:true}).click()
   await page.waitForFunction(()=>!document.querySelector('.checklist-sheet')?.open)
   await page.getByRole('button',{name:'Open Combined list',exact:true}).click()
   await page.locator('.checklist-sheet.is-fullscreen[open] [data-checklist-page=combined][data-checklist-active=true]').waitFor()

  }else{
   await page.locator('.menu-btn').click()
   assert((await page.locator('.tag-section-head h2').textContent()).startsWith('Tags'),'Phone section keeps its tag controls')
   assert.equal(await page.getByRole('button',{name:'Open Combined list',exact:true}).count(),0,'Phone does not get laptop list navigation')
   await page.getByRole('button',{name:'Edit Classes tag',exact:true}).click()
   assert.equal(await page.getByRole('textbox',{name:'Tag name',exact:true}).inputValue(),'Classes','Phone name still edits tag')
   assert.equal(await page.locator('.checklist-sheet[open]').count(),0,'Phone does not open a task list')
   await page.getByRole('button',{name:'Cancel',exact:true}).click()
   await page.getByRole('button',{name:'Delete Classes',exact:true}).click()
   await page.locator('.tag-delete-popover[open]').waitFor()
   assert(await page.locator('.tag-delete-popover').isVisible(),'Phone keeps its tag delete action')
  }
  await page.close()
 }
 console.log('PASS: laptop tags open their expanded list; phone tags edit and retain delete')
}finally{await browser.close()}
