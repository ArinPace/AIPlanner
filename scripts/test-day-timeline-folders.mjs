import {chromium} from 'playwright-core'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const name='timeline-folder-test-'+process.pid+'.html',file=new URL('../'+name,import.meta.url)
fs.writeFileSync(file,`<div id="root" style="width:min(100%,900px)"></div><script type="module">
import React,{useRef} from 'react';import {createRoot} from 'react-dom/client';import {DayTimeline} from '/src/components/DayTimeline.tsx';import {CalendarDoneButton} from '/src/components/CalendarDoneButton.tsx';import {useWeekSwipe} from '/src/lib/useWeekSwipe.ts';import '/src/index.css';
const day=new Date(2026,10,29),make=(id,start,end,folder=false)=>({event:{id,title:id+' task description to keep readable',recurrence:{frequency:'none',interval:1,until:null},eventKind:folder?'folder':undefined},start:new Date(2026,10,29,start),end:new Date(2026,10,29,end)}),parent=make('parent',10,11,true),nested=make('nested',10,11,true),a=make('a',10,12),b=make('b',10,11),c=make('c',12,13),completed=make('completed',9,14);completed.event.completedStarts=[completed.start.toISOString()];
function Harness(){const ref=useRef(null);useWeekSwipe(ref,true,()=>window.navigations++);return React.createElement('div',{ref},React.createElement(DayTimeline,{day,now:day,zoom:1,rows:[parent,completed],childrenFor:item=>item.event.id==='parent'?[nested,a,b,...Array.from({length:6},(_,i)=>make('extra'+i,10,11))]:[c],hidden:()=>false,renderCard:(item,o)=>React.createElement('div',{className:'day-clock-card'+(item.event.completedStarts?' is-free-slot is-completed-free-time':'')},React.createElement('button',{className:'day-clock-card-main','aria-label':item.event.id,'aria-expanded':o.folder?o.open:undefined,onClick:o.toggle},React.createElement('strong',null,React.createElement('span',{className:'event-original-title'},item.event.title)),React.createElement('small',null,'10am–11am')),!o.folder&&React.createElement(CalendarDoneButton,{item,leaves:[item],onDone:async()=> 'Saved'})),reminderStyle:()=>({}),onSelect:()=>{},onSlot:()=>{}}))};window.navigations=0;createRoot(document.getElementById('root')).render(React.createElement(Harness));
</script>`)
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true})
try{
 for(const width of [390,1280]){
 const page=await browser.newPage({viewport:{width,height:844},timezoneId:'America/New_York'});page.setDefaultTimeout(8000);await page.goto((process.env.PLANNER_TEST_URL||'http://127.0.0.1:5181')+'/'+name)
 const parent=page.getByRole('button',{name:'parent',exact:true});await parent.waitFor();assert.equal(await parent.getAttribute('aria-expanded'),'false');assert.equal(await page.locator('[data-timeline-event=a]').count(),0)
 assert.equal(await page.locator('.day-clock-events [data-timeline-event=completed]').count(),0,'Completed history never paints underneath a timed event');assert.equal(await page.locator('.day-clock-history [data-timeline-event=completed]').count(),1,'Completed task and restore control are retained in history')
 const completedStyle=await page.locator('[data-timeline-event=completed] .day-clock-card').evaluate(el=>({top:getComputedStyle(el).borderTopWidth,bottom:getComputedStyle(el).borderBottomWidth,strike:getComputedStyle(el.querySelector('.event-original-title'),'::after').content}));assert.deepEqual(completedStyle,{top:'0px',bottom:'0px',strike:'none'},'No heavy box or synthetic strike across wrapped titles')
 const fullWidth=await page.locator('[data-timeline-event=parent]').evaluate(el=>Math.abs(el.getBoundingClientRect().width-(el.closest('.day-clock-events').clientWidth-6))<1);assert(fullWidth,'A completed overlapping block does not take a busy-event column')
 await parent.click();assert.equal(await page.getByRole('button',{name:'nested',exact:true}).getAttribute('aria-expanded'),'false')
 const region=page.getByRole('region',{name:/parent.*contents/})
 const geometry=await region.evaluate(scroll=>{const a=scroll.querySelector('[data-timeline-event=a]'),b=scroll.querySelector('[data-timeline-event=b]');return {parent:scroll.parentElement.clientWidth,viewport:scroll.clientWidth,content:scroll.scrollWidth,child:a.getBoundingClientRect().width,a:a.getBoundingClientRect().height,b:b.getBoundingClientRect().height,vertical:scroll.scrollHeight>scroll.clientHeight}})
 assert.equal(geometry.a,64);assert.equal(geometry.b,64);assert(geometry.child<=geometry.parent);assert(geometry.vertical,'Folder has vertical overflow')
 const visibleCheck=await page.locator('[data-timeline-event=a] .calendar-done-button').evaluate(button=>{const r=button.getBoundingClientRect(),s=button.closest('.day-clock-folder-contents').getBoundingClientRect();return r.right<=s.right&&r.left>=s.left});assert(visibleCheck,'Checkmark stays visible before horizontal scrolling')
 if(process.env.PLANNER_SCREENSHOTS)await page.screenshot({path:'/tmp/flow-folder-layout-'+width+'.png'})
 await region.hover();await page.mouse.wheel(width===390?130:0,100);await page.waitForTimeout(250)
 assert.equal(await page.evaluate(()=>window.navigations),0,'Folder scroll does not navigate weeks');assert((await region.evaluate(el=>el.scrollTop))>0,'Real wheel scroll moves folder contents')
 if(width===390){assert(geometry.content>geometry.viewport);assert((await region.evaluate(el=>el.scrollLeft))>0,'Real horizontal wheel scroll works')}
 await region.evaluate(el=>{el.scrollTop=0;el.scrollLeft=el.scrollWidth});
 const contained=await page.locator('[data-timeline-event=a] .calendar-done-button').evaluate(button=>{const card=button.closest('.day-clock-card').getBoundingClientRect(),r=button.getBoundingClientRect();return r.left>=card.left&&r.right<=card.right&&r.top>=card.top&&r.bottom<=card.bottom});assert(contained,'Checkmark is fully inside its card')
 await parent.click();assert.equal(await page.locator('[data-timeline-event=a]').count(),0);await page.close()
 }
 console.log('PASS: phone/laptop folders default closed, use equal-height children, scroll with real wheel input, and contain full checkmarks')
}finally{await browser.close();fs.unlinkSync(file)}
