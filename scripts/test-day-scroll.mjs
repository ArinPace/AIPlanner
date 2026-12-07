import {chromium} from 'playwright-core'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const name='day-scroll-'+process.pid+'.html',file=new URL('../'+name,import.meta.url)
fs.writeFileSync(file,`<div id="root" style="height:600px;display:flex;flex-direction:column"></div><script type="module">
import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import {TimeGridView} from '/src/components/TimeGridView.tsx';import {addDays,startOfDay} from '/src/lib/dates.ts';import '/src/index.css';
const day=startOfDay(new Date());function Harness(){const [range,setRange]=useState({start:addDays(day,-3),end:addDays(day,3)}),[,header]=useState('');return React.createElement(TimeGridView,{cursor:day,view:'day',zoom:1,showTimeMarkers:true,agendaRange:range,onAgendaExtend:direction=>{window.extensions=(window.extensions||0)+1;setTimeout(()=>setRange(current=>({start:direction<0?addDays(current.start,-1):current.start,end:direction>0?addDays(current.end,1):current.end})),100)},onVisibleDateChange:date=>header(date.toISOString()),onWeekNavigate:()=>window.weeks=(window.weeks||0)+1,occurrences:[],busyOccurrences:[],tags:[],onSlotClick:()=>{},onEventClick:()=>{},onEventDone:async()=>''})}createRoot(document.getElementById('root')).render(React.createElement(Harness));</script>`)
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true})
try{
 for(const width of [390,1280]){
 const page=await browser.newPage({viewport:{width,height:844},timezoneId:'America/New_York'});await page.goto((process.env.PLANNER_TEST_URL||'http://127.0.0.1:5181')+'/'+name)
 const scroller=page.locator('.time-view-scroll');await scroller.waitFor();assert.equal(await scroller.getAttribute('data-calendar-mode'),'day');assert.equal(await page.locator('.time-view').count(),0,'Hidden duplicate grid is not rendered')
 const initial=await scroller.evaluate(el=>el.scrollTop);await scroller.dispatchEvent('wheel',{deltaX:-150,deltaY:2});await page.waitForTimeout(60);assert.equal(await page.evaluate(()=>window.weeks||0),0);assert(Math.abs(await scroller.evaluate(el=>el.scrollTop)-initial)<1)
 // Simulate momentum arriving while an older-days request is pending.
 await scroller.evaluate(el=>el.scrollTop=300);await scroller.evaluate(el=>el.dispatchEvent(new TouchEvent('touchstart',{touches:[new Touch({identifier:1,target:el,clientX:150,clientY:300})],bubbles:true})));await scroller.evaluate(el=>el.scrollTop=100);await page.waitForFunction(()=>window.extensions===1)
 const first=await page.locator('[data-calendar-day]').first().getAttribute('data-calendar-day')
 await scroller.evaluate(el=>el.scrollTop=160)
 const before=await page.locator('[data-calendar-day="'+first+'"]').evaluate(el=>el.getBoundingClientRect().top)
 await page.waitForFunction(()=>document.querySelectorAll('[data-calendar-day]').length===8)
 const after=await page.locator('[data-calendar-day="'+first+'"]').evaluate(el=>el.getBoundingClientRect().top);assert(Math.abs(after-before)<2,'Prepending preserves the current momentum position, not an old saved offset')
 const settled=await scroller.evaluate(el=>el.scrollTop);await page.waitForTimeout(150);assert(Math.abs(await scroller.evaluate(el=>el.scrollTop)-settled)<2,'Header updates do not snap the scroll position')
 // A hard swipe must not cross several already-loaded dates.
 await scroller.dispatchEvent('gesturestart')
 await scroller.evaluate(el=>{const days=el.querySelectorAll('[data-calendar-day]');el.scrollTop+=days[3].getBoundingClientRect().top-el.getBoundingClientRect().top+100})
 await page.waitForTimeout(60)
 const visibleIndex=()=>scroller.evaluate(el=>[...el.querySelectorAll('[data-calendar-day]')].findIndex(day=>day.getBoundingClientRect().bottom>el.getBoundingClientRect().top+1))
 const anchor=await visibleIndex()
 await scroller.evaluate(el=>el.dispatchEvent(new TouchEvent('touchstart',{touches:[new Touch({identifier:1,target:el,clientX:150,clientY:300})],bubbles:true})))
 await scroller.evaluate(el=>el.scrollTop=el.scrollHeight)
 await page.waitForTimeout(80)
 assert((await visibleIndex())<=anchor+1,'One hard gesture can enter at most the next day')
 await scroller.evaluate(el=>el.dispatchEvent(new TouchEvent('touchstart',{touches:[new Touch({identifier:1,target:el,clientX:150,clientY:300})],bubbles:true})))
 const reverseAnchor=await visibleIndex()
 await scroller.evaluate(el=>el.scrollTop=0)
 await page.waitForTimeout(80)
 assert((await visibleIndex())>=reverseAnchor-1,'One reverse gesture can enter at most the previous day')
 const clock=page.locator('.day-clock').first();assert.equal(await clock.evaluate(el=>getComputedStyle(el).contentVisibility),'auto','Offscreen clocks skip layout/paint with fixed heights')
 await page.close()
 }
 // Verify the application actually passes day mode and does not navigate weeks.
 const page=await browser.newPage({viewport:{width:390,height:844},timezoneId:'America/New_York'});await page.addInitScript('window.__plannerFixtureSignedIn=true;'+fs.readFileSync(new URL('../ios/AIPlanner/UITestFixture.js',import.meta.url),'utf8').replaceAll('{"week":false,"month":false}','{"week":false,"month":false,"dayTimeMarkers":true}'));await page.goto(process.env.PLANNER_TEST_URL||'http://127.0.0.1:5181');await page.getByRole('button',{name:'Toggle sidebar',exact:true}).click();await page.getByRole('button',{name:'Week',exact:true}).click();await page.locator('.week-columns-header .week-column-header > button').first().click();const node=page.locator('.time-view-scroll');await node.waitFor();assert.equal(await node.getAttribute('data-calendar-mode'),'day');const range=await page.locator('[data-calendar-day]').evaluateAll(nodes=>nodes.map(el=>el.dataset.calendarDay));assert(range.length<=2,'Day mode starts with one date, not a loaded week');await node.dispatchEvent('wheel',{deltaX:-150,deltaY:2});await page.waitForTimeout(100);assert.deepEqual(await page.locator('[data-calendar-day]').evaluateAll(nodes=>nodes.map(el=>el.dataset.calendarDay)),range);await page.close()
 console.log('PASS: day mode cannot swipe weeks, no duplicate grid, smooth prepend during momentum, stable header updates and offscreen rendering on phone/laptop')
}finally{await browser.close();fs.unlinkSync(file)}
