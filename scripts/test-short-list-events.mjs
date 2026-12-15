import {chromium} from 'playwright-core'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const name='short-list-events-'+process.pid+'.html',file=new URL('../'+name,import.meta.url)
fs.writeFileSync(file,`<div id="root"></div><script type="module">
import React from 'react';import {createRoot} from 'react-dom/client';import {WeekColumnsView} from '/src/components/WeekColumnsView.tsx';import {TimeGridView} from '/src/components/TimeGridView.tsx';import '/src/index.css';
const root=createRoot(document.getElementById('root')),day=new Date('2026-12-14T00:00:00-05:00');
const event=(id,title,minute,seconds)=>{let start=new Date(+day+(8*60+minute)*60000),end=new Date(+start+seconds*1000);return {event:{id,title,description:'',start:start.toISOString(),end:end.toISOString(),allDay:false,tagIds:[],recurrence:{frequency:'none',interval:1,until:null}},start,end}};
const occurrences=[event('five','Five-minute pickup with a very long title to truncate',0,300),event('one','One-minute walk',5,60),event('over','Just over five minutes',20,301),event('long','Longer appointment',30,1800)];window.selected=[];
window.renderTest=(mode,zoom=1,timeline=false)=>{const props={cursor:day,occurrences,busyOccurrences:occurrences,tags:[],zoom,active:false,onEventClick:event=>window.selected.push(event.id),onFreeTimeClick:()=>{},onDayOpen:()=>{},showFreeTime:false,onSlotClick:()=>{}};root.render(React.createElement('div',{'data-test-mode':mode,'data-test-zoom':zoom,'data-test-timeline':String(timeline),style:{'--visual-zoom':zoom}},mode==='week'?React.createElement(WeekColumnsView,{...props,timeScale:timeline}):React.createElement(TimeGridView,{...props,view:'day',agendaRange:{start:day,end:new Date(+day+86400000)},showTimeMarkers:timeline,scaleToDuration:false})));};
</script>`)
const browser=await chromium.launch({headless:true,executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'})
try{
 const page=await browser.newPage({viewport:{width:1200,height:900}});page.setDefaultTimeout(10000);await page.goto((process.env.PLANNER_TEST_ORIGIN||'http://127.0.0.1:5174')+'/'+name);await page.waitForFunction(()=>window.renderTest)
 for(const mode of ['week','day'])for(const zoom of [.6,1,1.5]){
  await page.evaluate(({mode,zoom})=>window.renderTest(mode,zoom),{mode,zoom})
  await page.waitForFunction(({mode,zoom})=>document.querySelector('[data-test-mode]')?.getAttribute('data-test-mode')===mode&&document.querySelector('[data-test-mode]')?.getAttribute('data-test-zoom')===String(zoom),{mode,zoom})
  const slice=page.locator('.is-list-slice').filter({hasText:'Five-minute pickup'}).first();await slice.waitFor()
  const info=await slice.evaluate(element=>{const title=element.querySelector('strong,.event-title');return {height:element.getBoundingClientRect().height,time:element.querySelector('small,.mobile-week-time')?.textContent||'',titleHeight:title?.getBoundingClientRect().height,children:[...element.children].map(child=>({cls:child.className,height:child.getBoundingClientRect().height,min:getComputedStyle(child).minHeight,padding:getComputedStyle(child).padding})),min:getComputedStyle(element).minHeight,padding:getComputedStyle(element).padding}})
  assert.equal(info.time,'',mode+' must hide its time');assert(info.height<=26*zoom+2,mode+' slice too tall: '+JSON.stringify(info));assert(info.height>=12,mode+' slice too small')
  if(mode==='week'){const layout=await slice.evaluate(el=>{const row=el.closest('.week-column-list-item');return {card:el.getBoundingClientRect().height,row:row.getBoundingClientRect().height,gap:row.nextElementSibling.getBoundingClientRect().top-el.getBoundingClientRect().bottom}});assert(Math.abs(layout.row-layout.card)<1,'Slice wrapper must shrink: '+JSON.stringify(layout));assert(Math.abs(layout.gap-6)<1,'Slices retain the normal six-pixel list gap: '+JSON.stringify(layout))}
  const long=page.locator(mode==='week'?'.day-clock-card':'.agenda-grid-row').filter({hasText:'Just over five minutes'}).first();assert(!(await long.getAttribute('class')).includes('is-list-slice'))
  await page.locator(mode==='week'?'.day-clock-card-main':'.mobile-week-event').filter({hasText:'One-minute walk'}).first().click();assert.equal(await page.evaluate(()=>window.selected.at(-1)),'one')
 }
 await page.evaluate(()=>window.renderTest('week',1,true));await page.waitForFunction(()=>document.querySelector('[data-test-timeline]')?.getAttribute('data-test-timeline')==='true');await page.locator('.day-clock-card-main').filter({hasText:'One-minute walk'}).first().waitFor();assert.equal(await page.locator('.is-list-slice').count(),0,'Timeline mode retains its time-based rendering')
 console.log('PASS: day/week single-line slices at three zooms, exact five-minute boundary, event opening and unchanged timeline layout')
}finally{await browser.close();fs.unlinkSync(file)}
