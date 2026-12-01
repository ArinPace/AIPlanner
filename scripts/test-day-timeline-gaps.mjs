import {chromium} from 'playwright-core'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const name='timeline-gaps-'+process.pid+'.html',file=new URL('../'+name,import.meta.url)
fs.writeFileSync(file,`<div id="root"></div><script type="module">
import React from 'react';import {createRoot} from 'react-dom/client';import {DayTimeline} from '/src/components/DayTimeline.tsx';import '/src/index.css';
const day=new Date(2026,10,29),row=(id,h,end)=>({event:{id,title:id,recurrence:{frequency:'none',interval:1,until:null}},start:new Date(2026,10,29,h),end:new Date(2026,10,29,end)}),busy=row('busy',10,11),done=row('done',11,12),next=row('next',13,14),reminder=row('reminder',10,10);busy.start.setHours(9,55);done.event.completedStarts=[done.start.toISOString()];reminder.event.reminder=true;const later=row('later reminder',13,13);later.start.setMinutes(30);later.end=new Date(+later.start);later.event.reminder=true;
createRoot(document.getElementById('root')).render(React.createElement('div',{className:'time-view-scroll',style:{height:600,overflow:'auto',display:'block'}},React.createElement(DayTimeline,{day,now:day,zoom:1,rows:[busy,done,next,reminder,later],childrenFor:()=>[],hidden:item=>location.search.includes('hide')&&item.freeTime,renderCard:item=>React.createElement('div',{className:'day-clock-card'+(item.freeTime?' is-free-slot':'')},React.createElement('button',{className:'day-clock-card-main'},React.createElement('strong',null,item.event.title))),reminderStyle:()=>({}),onSelect:()=>{},onSlot:()=>{}})));
</script>`)
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true})
try{
 for(const width of [390,1280]){
 const page=await browser.newPage({viewport:{width,height:844},timezoneId:'America/New_York'});await page.goto((process.env.PLANNER_TEST_URL||'http://127.0.0.1:5181')+'/'+name);await page.locator('[data-timeline-event=busy]').waitFor()
 assert.equal(await page.locator('.day-clock-events .is-free-slot').count(),3,'Gaps include completed work and are auto-generated even without synthetic input rows')
 const busy=await page.locator('[data-timeline-event=busy]').evaluate(el=>({top:parseFloat(el.style.top),height:parseFloat(el.style.height),start:el.dataset.minuteStart,end:el.dataset.minuteEnd}));assert.equal(busy.top,952,'Event starts at its true 9:55 position');assert.equal(busy.top+busy.height,1056);assert.equal(busy.start,'595');assert.equal(busy.end,'660');const clearance=await page.locator('[data-timeline-event=busy]').evaluate(el=>{const card=el.querySelector('.day-clock-card'),heading=el.querySelector('.day-clock-card-main');return {top:card.getBoundingClientRect().top-el.getBoundingClientRect().top,height:card.getBoundingClientRect().height,padding:parseFloat(getComputedStyle(card).paddingTop),heading:heading.getBoundingClientRect().top-el.getBoundingClientRect().top}});assert.equal(clearance.top,0,'Event background is not shifted');assert.equal(clearance.height,busy.height);assert(clearance.padding>=20&&clearance.heading>=20,'Only the heading clears the reminder');assert.equal(await page.locator('[data-timeline-event=next] .day-clock-card').evaluate(el=>parseFloat(getComputedStyle(el).paddingTop)),0,'Heading stays above a reminder when it already fits')
 await page.locator('.time-view-scroll').evaluate(el=>el.scrollTop=12*96)
 const label=await page.locator('.day-clock-item.is-available[data-minute-start="660"] .day-clock-card-main').boundingBox();assert(label.y>=0&&label.y<600,'Free-time label stays visible while scrolling through a long gap')
 await page.goto((process.env.PLANNER_TEST_URL||'http://127.0.0.1:5181')+'/'+name+'?hide');await page.locator('[data-timeline-event=busy]').waitFor();assert.equal(await page.locator('.day-clock-events .is-free-slot').count(),0,'Free-time tag still controls visibility');await page.close()
 }
 console.log('PASS: auto-filled free gaps, completed-time availability, sticky labels, free-time toggle and reminder/header separation on phone/laptop')
}finally{await browser.close();fs.unlinkSync(file)}
