import {chromium} from 'playwright-core'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const name='event-editor-rules-'+process.pid+'.html',file=new URL('../'+name,import.meta.url)
fs.writeFileSync(file,`<html data-theme="dark"><div id="root"></div><script type="module">
import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import {EventModal} from '/src/components/EventModal.tsx';import '/src/index.css';
function Harness(){const [draft,setDraft]=useState({title:'Test event',description:'',date:'2026-11-29',endDate:'2026-11-29',startTime:'10:00',endTime:'10:30',allDay:false,tagIds:[],recurrence:{frequency:'custom',interval:2,weekdays:[2],until:null}});return React.createElement(EventModal,{mode:'create',draft,tags:[],nested:location.search.includes('nested'),onChange:setDraft,onClose:()=>{},onSave:()=>window.saves=(window.saves||0)+1})}createRoot(document.getElementById('root')).render(React.createElement(Harness));</script>`)
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true})
try{
 for(const width of [390,1280]){
 const page=await browser.newPage({viewport:{width,height:844},timezoneId:'America/New_York'});await page.goto((process.env.PLANNER_TEST_URL||'http://127.0.0.1:5181')+'/'+name)
 const box=page.locator('.repeat-box');await box.waitFor();const colors=await box.evaluate(el=>({bg:getComputedStyle(el).backgroundColor,text:getComputedStyle(el).color}));assert(!colors.bg.includes('248, 249, 250'));assert.notEqual(colors.bg,colors.text)
 await page.getByLabel('End time',{exact:true}).fill('10:04');await page.locator('button[type=submit]').click();await page.getByText('Events must last at least 5 minutes.',{exact:true}).waitFor();assert.equal(await page.evaluate(()=>window.saves||0),0)
 await page.getByLabel('Event type',{exact:true}).selectOption('folder');assert.equal(await page.getByRole('button',{name:'+ Add folder',exact:true}).count(),0)
 await page.getByLabel('End time',{exact:true}).fill('10:19');await page.locator('button[type=submit]').click();await page.getByText('Folders must last at least 20 minutes.',{exact:true}).waitFor()
 await page.getByLabel('End time',{exact:true}).fill('10:20');await page.locator('button[type=submit]').click();assert.equal(await page.evaluate(()=>window.saves),1)
 await page.goto((process.env.PLANNER_TEST_URL||'http://127.0.0.1:5181')+'/'+name+'?nested');await page.getByLabel('Event type',{exact:true}).waitFor();await page.waitForFunction(()=>document.querySelector('option[value=folder]')?.disabled,{},{timeout:5000}).catch(async e=>{console.log(await page.evaluate(()=>({url:location.href,option:document.querySelector('option[value=folder]')?.outerHTML})));throw e});await page.close()
 }
 console.log('PASS: dark-mode repeat controls, 5/20-minute validation and nested-folder restrictions at phone/laptop widths')
}finally{await browser.close();fs.unlinkSync(file)}
