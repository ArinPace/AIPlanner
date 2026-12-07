import {chromium} from 'playwright-core'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const name=`folder-zoom-${process.pid}.html`,file=new URL('../'+name,import.meta.url)
fs.writeFileSync(file,`<div id="root"></div><script type="module">
import React from 'react';import {createRoot} from 'react-dom/client';import {DayTimeline} from '/src/components/DayTimeline.tsx';import {setStickyCalendarTitles} from '/src/lib/stickyCalendarTitles.ts';import '/src/index.css';
const root=createRoot(document.getElementById('root')),day=new Date(2026,11,7),row=(id,h,m,end)=>({event:{id,title:id,tagIds:[],recurrence:{frequency:'none'},eventKind:id==='folder'&&!window.plainEvent?'folder':'event',reminder:id!=='folder'},start:new Date(2026,11,7,h,m),end:new Date(2026,11,7,end,m)});
window.render=(zoom,sticky)=>{setStickyCalendarTitles(sticky);root.render(React.createElement('div',{className:'time-view-scroll',style:{height:600,width:220,overflow:'auto',display:'block'}},React.createElement(DayTimeline,{folderAxis:'below',day,now:day,zoom,rows:window.shortFolder?(()=>{const folder=row('folder',17,0,17);folder.end=new Date(2026,11,7,17,window.folderMinutes||10);const neighbor=row('neighbor',14,0,17);neighbor.event.reminder=false;return [neighbor,folder,row('reminder',17,0,17)]})():[row('folder',16,20,18),row('reminder',17,0,17),row('later',18,0,18)],childrenFor:()=>[],hidden:()=>false,renderCard:(item,options)=>React.createElement('div',{className:'day-clock-card'},React.createElement('button',{className:'day-clock-disclosure',onClick:options.toggle},'>'),React.createElement('button',{className:'day-clock-card-main'},React.createElement('strong',null,'C&C Unit 3 essay — prompt, evidence, outline and revision'),React.createElement('small',null,'4:20pm–6:20pm'))),reminderStyle:()=>({}),onSelect:()=>{},onSlot:()=>{}})))};window.render(1,false);
</script>`)
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true})
try{
 const page=await browser.newPage({viewport:{width:900,height:800}})
 await page.goto(`${process.env.PLANNER_TEST_URL||'http://127.0.0.1:5181'}/${name}`)
 await page.locator('[data-timeline-event=folder]').waitFor({state:'attached'})
 for(const sticky of [false,true])for(const zoom of [1,.6,.4,2,.4,1]){
 await page.evaluate(({zoom,sticky})=>window.render(zoom,sticky),{zoom,sticky});await page.waitForTimeout(80)
 await page.locator('.time-view-scroll').evaluate(el=>{const card=el.querySelector('[data-timeline-event=folder]');el.scrollTop+=card.getBoundingClientRect().top-el.getBoundingClientRect().top-100})
 await page.waitForTimeout(80)
 const bounds=await page.locator('[data-timeline-event=folder]').evaluate(el=>{const slot=el.querySelector('.day-clock-card-slot').getBoundingClientRect(),title=el.querySelector('.day-clock-card-main').getBoundingClientRect();return {inset:title.top-slot.top,bottom:title.bottom-slot.top,height:slot.height}})
 assert(bounds.inset<=40*96*zoom/60+13,`Title stays at the start of the folder (zoom ${zoom}, sticky ${sticky}): ${JSON.stringify(bounds)}`)
 assert(bounds.bottom<=bounds.height+1,'Title must fit within the folder')
 const above=await page.locator('[data-timeline-event=folder]').first().evaluate(el=>{const card=el.querySelector('.day-clock-card');if(card.dataset.reminderTitleFit!=='true')return true;const title=card.querySelector('strong').getBoundingClientRect(),slot=el.querySelector('.day-clock-card-slot'),first=Math.min(...JSON.parse(slot.dataset.headingReminders).map(marker=>marker.offset));return title.bottom-el.getBoundingClientRect().top<=first-10})
 assert(above,'A shortened title stays above the first reminder instead of moving below it')

 }
 for(const minutes of [10,30,60])for(const zoom of [.4,.6,1,2]){
 await page.evaluate(({zoom,minutes})=>{window.shortFolder=true;window.folderMinutes=minutes;window.render(zoom,false)},{zoom,minutes});await page.waitForTimeout(80)
 const folder=page.locator('[data-timeline-event=folder]').first();await folder.scrollIntoViewIfNeeded()
 const card=await folder.boundingBox(),marker=await page.locator('.day-clock-reminder').boundingBox()
 if(minutes===10&&zoom===.4)assert(card.width<110&&marker.width<110,'Split when there is no vertical room for the heading')
 if(minutes===60&&zoom===2)assert(card.width>150&&marker.width>150,'Keep full width when the title can clear the reminder')
 if(card.width<110)assert(card.x+card.width<=marker.x+1||marker.x+marker.width<=card.x+1,'A shared reminder cannot cover the folder controls')
 const neighbor=page.locator('[data-timeline-event=neighbor]').first();assert((await neighbor.boundingBox()).width>150,'A nearby reminder must not narrow the preceding event')
 const widthBefore=card.width
 await folder.locator('.day-clock-disclosure').click();await page.waitForTimeout(100);assert(Math.abs((await folder.boundingBox()).width-widthBefore)<1,'Opening a folder does not change its split');assert((await neighbor.boundingBox()).width>150,'Opening a folder does not narrow its neighbor');assert((await folder.getAttribute('class')).includes('is-open'),'Folder is still accessible')
 const arrow=await folder.locator('.day-clock-disclosure').boundingBox();assert(arrow&&arrow.height>=12&&arrow.y>=card.y-1&&arrow.y<card.y+card.height,'Folder arrow stays visible and anchored at the card top while expanded')
 await folder.locator('.day-clock-disclosure').click()
 }
 for(const [zoom,minutes,split] of [[.4,10,true],[2,60,false]]){
 await page.evaluate(({zoom,minutes})=>{window.plainEvent=true;window.shortFolder=true;window.folderMinutes=minutes;window.render(zoom,false)},{zoom,minutes});await page.waitForTimeout(100)
 const width=(await page.locator('[data-timeline-event=folder]').first().boundingBox()).width
 assert(split?width<110:width>150,'Ordinary events use the same measured collision rule')
 }
 console.log('PASS: folder titles stay inside cards at 40–200% zoom with static/sticky titles and reminder lines')
}finally{await browser.close();fs.unlinkSync(file)}
