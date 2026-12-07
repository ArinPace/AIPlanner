import {chromium} from 'playwright-core'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const file=`compact-time-${process.pid}.html`
fs.writeFileSync(file,`<div id="root"></div><script type="module">import React from 'react';import{createRoot}from'react-dom/client';import{CompactEventTime}from'/src/components/CompactEventTime.tsx';import{ReminderLabel}from'/src/components/ReminderLabel.tsx';import'/src/index.css';const start=new Date(2026,11,7,16,55),end=new Date(2026,11,7,17,15);createRoot(document.getElementById('root')).render(React.createElement(React.Fragment,null,React.createElement('div',{className:'day-clock-card is-inline-time',style:{height:24,width:270}},React.createElement('button',{className:'day-clock-card-main'},React.createElement('strong',null,'Weinstein pickup and return'),React.createElement(CompactEventTime,{start,end,title:'Weinstein pickup and return'}))),React.createElement('button',{className:'day-clock-reminder',style:{position:'relative',width:300}},React.createElement(ReminderLabel,{time:'5pm',title:'Statistics homework due'}))));</script>`)
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true})
try{
 const page=await browser.newPage({viewport:{width:800,height:600}});await page.goto((process.env.PLANNER_TEST_URL||'http://127.0.0.1:5181')+'/'+file)
 const card=page.locator('.day-clock-card'),time=card.locator('small')
 for(const [width,mode] of [[270,'range'],[150,'start'],[85,'hidden'],[270,'range']]){
 await card.evaluate((el,width)=>el.style.width=width+'px',width)
 await page.waitForFunction(mode=>document.querySelector('small')?.dataset.timeMode===mode,mode)
 assert.equal(await time.isVisible(),mode!=='hidden')
 if(mode==='start')assert.equal(await time.innerText(),'4:55pm')
 const fits=await card.locator('strong').evaluate(el=>{const ctx=document.createElement('canvas').getContext('2d');ctx.font=getComputedStyle(el).font;return el.clientWidth>=ctx.measureText('Weinstein…').width});assert(fits,'At least one complete title word has room')
 }
 const reminder=page.locator('.day-clock-reminder')
 for(const [width,mode] of [[300,'visible'],[110,'hidden'],[300,'visible']]){
 await reminder.evaluate((el,width)=>el.style.width=width+'px',width)
 await page.waitForFunction(mode=>document.querySelector('[data-reminder-time]')?.dataset.reminderTime===mode,mode)
 assert((await reminder.innerText()).includes('Statistics'))
 if(mode==='hidden')assert(!(await reminder.innerText()).includes('5pm'),'Reminder gives its time space to the title')
 }
 console.log('PASS: range → start time → no time as cards narrow; full title word preserved and range restored when widened')
}finally{await browser.close();fs.unlinkSync(file)}
