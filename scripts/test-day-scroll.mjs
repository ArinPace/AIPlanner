import {chromium} from 'playwright-core'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const name='day-scroll-'+process.pid+'.html',file=new URL('../'+name,import.meta.url)
fs.writeFileSync(file,`<div id="root" style="height:600px;display:flex;flex-direction:column"></div><script type="module">
import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import {TimeGridView} from '/src/components/TimeGridView.tsx';import {addDays,startOfDay} from '/src/lib/dates.ts';import '/src/index.css';
const day=startOfDay(new Date());function Harness(){const [range,setRange]=useState({start:addDays(day,-7),end:addDays(day,7)}),[,header]=useState('');return React.createElement(TimeGridView,{cursor:day,view:'day',zoom:1,showTimeMarkers:new URLSearchParams(location.search).get('clock')!=='false',agendaRange:range,onAgendaExtend:direction=>{window.extensions=(window.extensions||0)+1;setTimeout(()=>setRange(current=>({start:direction<0?addDays(current.start,-7):current.start,end:direction>0?addDays(current.end,7):current.end})),100)},onVisibleDateChange:date=>header(date.toISOString()),onWeekNavigate:()=>window.weeks=(window.weeks||0)+1,occurrences:[],busyOccurrences:[],tags:[],onSlotClick:()=>{},onEventClick:()=>{},onEventDone:async()=>''})}createRoot(document.getElementById('root')).render(React.createElement(Harness));</script>`)
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true})
try{
 for(const width of [390,1280]){
 for(const clock of [true,false]){
 const page=await browser.newPage({viewport:{width,height:844},timezoneId:'America/New_York'});await page.goto((process.env.PLANNER_TEST_URL||'http://127.0.0.1:5181')+'/'+name+'?clock='+clock)
 const scroller=page.locator('.time-view-scroll');await scroller.waitFor();if(!clock)await page.addStyleTag({content:'.mobile-week-day { min-height:1600px; }'});assert.equal(await scroller.getAttribute('data-calendar-mode'),'day');assert.equal(await page.locator('.time-view').count(),0,'Hidden duplicate grid is not rendered')
 const initial=await scroller.evaluate(el=>el.scrollTop);await scroller.dispatchEvent('wheel',{deltaX:-150,deltaY:2});await page.waitForTimeout(60);assert.equal(await page.evaluate(()=>window.weeks||0),0);assert(Math.abs(await scroller.evaluate(el=>el.scrollTop)-initial)<1)
 // Simulate momentum arriving while an older-days request is pending.
 const loadedStart=await scroller.evaluate(el=>el.scrollTop+el.querySelector('[data-calendar-day]').getBoundingClientRect().top-el.getBoundingClientRect().top);
 await scroller.evaluate((el,y)=>el.scrollTop=y,loadedStart+300);await scroller.evaluate(el=>el.dispatchEvent(new TouchEvent('touchstart',{touches:[new Touch({identifier:1,target:el,clientX:150,clientY:300})],bubbles:true})));await scroller.evaluate((el,y)=>el.scrollTop=y,loadedStart+100)
 await page.waitForFunction(()=>window.extensions===1)
 const first=await page.locator('[data-calendar-day]').first().getAttribute('data-calendar-day')
 await scroller.evaluate((el,y)=>el.scrollTop=y,loadedStart+160)
 // Content can settle while older days are being fetched. Do not compensate twice.
 await page.locator('.mobile-week').evaluate(el=>el.style.paddingTop='120px')
 const before=await page.locator('[data-calendar-day="'+first+'"]').evaluate(el=>el.getBoundingClientRect().top)
 await page.waitForFunction(()=>document.querySelectorAll('[data-calendar-day]').length===22)
 const after=await page.locator('[data-calendar-day="'+first+'"]').evaluate(el=>el.getBoundingClientRect().top);assert(Math.abs(after-before)<2,'Prepending preserves the current momentum position, not an old saved offset')
 const settled=await scroller.evaluate(el=>el.scrollTop);await page.waitForTimeout(150);assert(Math.abs(await scroller.evaluate(el=>el.scrollTop)-settled)<2,'Header updates do not snap the scroll position')
 // Native scrolling is continuous: crossing midnight must retain the requested offset.
 const boundary=await scroller.evaluate(el=>{const day=el.querySelectorAll('[data-calendar-day]')[10];return el.scrollTop+day.getBoundingClientRect().top-el.getBoundingClientRect().top})
 await scroller.evaluate((el,y)=>el.scrollTop=y,boundary+40)
 await scroller.evaluate(el=>el.dispatchEvent(new TouchEvent('touchstart',{touches:[new Touch({identifier:1,target:el,clientX:150,clientY:300})],bubbles:true})))
 for(const delta of [20,-20,-60,60]){
 const target=boundary+delta;await scroller.evaluate((el,y)=>el.scrollTop=y,target);await page.waitForTimeout(60)
 assert(Math.abs(await scroller.evaluate(el=>el.scrollTop)-target)<2,'Crossing midnight keeps continuous scroll position without snapping or clamping')
 }
 // Fast multi-day movement keeps its exact offset; there is no per-day stop.
 const fastTarget=await scroller.evaluate(el=>{const day=el.querySelectorAll('[data-calendar-day]')[13];return el.scrollTop+day.getBoundingClientRect().top-el.getBoundingClientRect().top+350})
 await scroller.evaluate((el,y)=>el.scrollTop=y,fastTarget);await page.waitForTimeout(80)
 assert(Math.abs(await scroller.evaluate(el=>el.scrollTop)-fastTarget)<2,'A fast multi-day fling is not clamped at a boundary')
 // Use native wheel input too: loading cannot swallow, clamp or multiply a swipe.
 await scroller.evaluate(el=>el.scrollTop=el.querySelectorAll('[data-calendar-day]')[2].offsetTop+300)
 await page.waitForTimeout(200)
 const bounds=await scroller.boundingBox();await page.mouse.move(bounds.x+bounds.width/2,bounds.y+bounds.height/2)
 for(let swipe=0;swipe<6;swipe++){
  const anchor=await scroller.evaluate(el=>{const top=el.getBoundingClientRect().top;const section=Array.from(el.querySelectorAll('[data-calendar-day]')).find(day=>day.getBoundingClientRect().bottom>top);return {key:section.dataset.calendarDay,top:section.getBoundingClientRect().top}})
  await page.mouse.wheel(0,-700);await page.waitForTimeout(180)
  const moved=await page.locator('[data-calendar-day="'+anchor.key+'"]').evaluate(el=>el.getBoundingClientRect().top)
  assert(Math.abs(moved-anchor.top-700)<3,'Native backward swipe keeps its full distance across buffer loads without snagging or week jumps')
 }
 // Loading must continue during the same gesture after React adds a day.
 const countBefore=await page.locator('[data-calendar-day]').count()
 await scroller.evaluate(el=>el.scrollTop+=Array.from(el.querySelectorAll('[data-calendar-day]')).at(-1).getBoundingClientRect().bottom-el.getBoundingClientRect().top-el.clientHeight-100)
 await page.waitForFunction(count=>document.querySelectorAll('[data-calendar-day]').length>count,countBefore)
 await scroller.evaluate(el=>el.scrollTop+=Array.from(el.querySelectorAll('[data-calendar-day]')).at(-1).getBoundingClientRect().bottom-el.getBoundingClientRect().top-el.clientHeight-100)
 await page.waitForFunction(count=>document.querySelectorAll('[data-calendar-day]').length>count+1,countBefore)
 if(clock){assert(await page.locator('[data-day-rendered=false]').count()>0,'Distant clocks retain placeholders instead of mounting event controls')}
 await page.close()
 }
 }
 // Verify the application actually passes day mode and does not navigate weeks.
 const page=await browser.newPage({viewport:{width:390,height:844},timezoneId:'America/New_York'});await page.addInitScript('window.__plannerFixtureSignedIn=true;'+fs.readFileSync(new URL('../ios/AIPlanner/UITestFixture.js',import.meta.url),'utf8').replaceAll('{"week":false,"month":false}','{"week":false,"month":false,"dayTimeMarkers":true}'));await page.goto(process.env.PLANNER_TEST_URL||'http://127.0.0.1:5181');await page.locator('.week-columns-header').waitFor();assert.equal(await page.locator('.time-view-scroll[data-calendar-mode=day]').count(),0,'App opens in Week view');await page.locator('.week-columns-header .week-column-header > button').first().click();const node=page.locator('.time-view-scroll');await node.waitFor();assert.equal(await node.getAttribute('data-calendar-mode'),'day');const range=await page.locator('[data-calendar-day]').evaluateAll(nodes=>nodes.map(el=>el.dataset.calendarDay));assert.equal(range.length,43,'Day mode preloads three weeks on either side without changing navigation');await node.dispatchEvent('wheel',{deltaX:-150,deltaY:2});await page.waitForTimeout(100);assert.deepEqual(await page.locator('[data-calendar-day]').evaluateAll(nodes=>nodes.map(el=>el.dataset.calendarDay)),range);await page.close()
 console.log('PASS: day mode cannot swipe weeks, no duplicate grid, smooth prepend during momentum, stable header updates and offscreen rendering on phone/laptop')
}finally{await browser.close();fs.unlinkSync(file)}
