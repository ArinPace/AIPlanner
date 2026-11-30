import {chromium} from 'playwright-core'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const name='timeline-folder-test-'+process.pid+'.html',file=new URL('../'+name,import.meta.url)
fs.writeFileSync(file,`<div id="root" style="width:340px"></div><script type="module">
import React from 'react';import {createRoot} from 'react-dom/client';import {DayTimeline} from '/src/components/DayTimeline.tsx';import '/src/index.css';
const day=new Date(2026,10,29),make=(id,start,end,folder=false)=>({event:{id,title:id,recurrence:{frequency:'none',interval:1,until:null},eventKind:folder?'folder':undefined},start:new Date(2026,10,29,start),end:new Date(2026,10,29,end)}),parent=make('parent',10,14,true),nested=make('nested',10,13,true),a=make('a',10,12),b=make('b',10,12),c=make('c',12,13);
createRoot(document.getElementById('root')).render(React.createElement(DayTimeline,{day,now:day,zoom:1,rows:[parent],childrenFor:item=>item.event.id==='parent'?[nested,a,b]:[c],hidden:()=>false,renderCard:(item,o)=>React.createElement('button',{'aria-label':item.event.id,'aria-expanded':o.folder?o.open:undefined,onClick:o.toggle},item.event.id),reminderStyle:()=>({}),onSelect:()=>{},onSlot:()=>{}}));
</script>`)
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true})
try{
 const page=await browser.newPage({viewport:{width:390,height:844},timezoneId:'America/New_York'});page.on('pageerror',e=>console.log(e.message));page.setDefaultTimeout(8000);await page.goto((process.env.PLANNER_TEST_URL||'http://127.0.0.1:5181')+'/'+name)
 const parent=page.getByRole('button',{name:'parent',exact:true});await parent.waitFor();assert.equal(await parent.getAttribute('aria-expanded'),'false');assert.equal(await page.locator('[data-timeline-event=a]').count(),0)
 await parent.click();assert.equal(await page.getByRole('button',{name:'nested',exact:true}).getAttribute('aria-expanded'),'false')
 const geometry=await page.locator('[data-timeline-event=parent]').evaluate(el=>{const scroll=el.querySelector('.day-clock-folder-contents'),child=el.querySelector('[data-timeline-event=a]');return {parent:el.clientWidth,viewport:scroll.clientWidth,content:scroll.scrollWidth,child:child.getBoundingClientRect().width,start:child.getAttribute('data-minute-start'),top:child.style.top}})
 assert(geometry.content>geometry.viewport,'Overlapping children scroll horizontally');assert(geometry.child>=170,'Cards keep the standard readable width');assert(geometry.child<=geometry.parent,'Child width is capped by parent folder width');assert.equal(geometry.start,'600');assert.equal(geometry.top,'0px')
 await page.locator('[data-timeline-event=parent] > .day-clock-folder-contents').evaluate(el=>{el.scrollLeft=150});assert((await page.locator('[data-timeline-event=parent] > .day-clock-folder-contents').evaluate(el=>el.scrollLeft))>0)
 await parent.click();assert.equal(await page.locator('[data-timeline-event=a]').count(),0);console.log('PASS: folders default closed; children retain readable widths, time alignment and horizontal scrolling')
}finally{await browser.close();fs.unlinkSync(file)}
