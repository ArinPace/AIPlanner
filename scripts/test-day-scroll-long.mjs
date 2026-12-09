import {chromium,webkit} from 'playwright-core'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const name='day-long-'+process.pid+'.html',file=new URL('../'+name,import.meta.url)
fs.writeFileSync(file,`<div id="root" style="height:750px;display:flex;flex-direction:column"></div><script type="module">
import React,{useState,useMemo,useCallback} from 'react';import {createRoot} from 'react-dom/client';import {TimeGridView} from '/src/components/TimeGridView.tsx';import {PlannerDate as Date} from '/src/lib/timezone.ts';import {addDays,startOfDay} from '/src/lib/dates.ts';import '/src/index.css';
const day=new Date('2026-12-08T12:00:00'),all=[];for(let d=-120;d<45;d++)for(let h=6;h<23;h++){const start=addDays(startOfDay(day),d);start.setHours(h);const end=new Date(start.getTime()+45*60000);all.push({start,end,event:{id:d+'/'+h,title:'Busy event '+h,start:start.toISOString(),end:end.toISOString(),difficulty:30,allDay:false,tagIds:[],description:'',recurrence:{frequency:'none',interval:1,until:null}}})}
for(let d=-120;d<45;d+=5){const start=addDays(startOfDay(day),d),end=addDays(start,1);all.push({start,end,event:{...all[0].event,id:'all-day/'+d,title:'All day event',start:start.toISOString(),end:end.toISOString(),allDay:true}})}
const tags=[],noop=()=>{},done=async()=>'';
function Harness(){const [range,setRange]=useState({start:addDays(day,-21),end:addDays(day,21)}),[date,setDate]=useState(day);const items=useMemo(()=>all.filter(x=>x.end>=range.start&&x.start<=range.end),[range]);const extend=useCallback(direction=>setRange(r=>({start:direction<0?addDays(r.start,-14):r.start,end:direction>0?addDays(r.end,14):r.end})),[]);window.visibleDate=date.toISOString();return React.createElement(TimeGridView,{cursor:day,view:'day',zoom:0.7,showTimeMarkers:true,agendaRange:range,onAgendaExtend:extend,onVisibleDateChange:setDate,occurrences:items,busyOccurrences:items,tags,onSlotClick:noop,onEventClick:noop,onEventDone:done})}createRoot(document.getElementById('root')).render(React.createElement(Harness));</script>`)
const engine=process.env.PLANNER_TEST_ENGINE==='webkit'?'webkit':'chromium';
const browser=await (engine==='webkit'?webkit.launch({headless:true}):chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true}))
try{
 for(const width of (engine==='webkit'?[390]:[390,1280])){
  const page=await browser.newPage({viewport:{width,height:844},timezoneId:'America/New_York'})
  await page.goto((process.env.PLANNER_TEST_URL||'http://127.0.0.1:5181')+'/'+name)
  const scroller=page.locator('.time-view-scroll');await scroller.waitFor();await page.waitForTimeout(200);
  // Emulate iOS refusing JS scroll writes while the compositor owns momentum.
  await page.evaluate(()=>{const descriptor=Object.getOwnPropertyDescriptor(Element.prototype,'scrollTop');window.blockedScrollWrites=[];Object.defineProperty(Element.prototype,'scrollTop',{configurable:true,get:descriptor.get,set(value){if(this.matches('.time-view-scroll')){window.blockedScrollWrites.push(value);return}descriptor.set.call(this,value)}})})
  const box=await scroller.boundingBox();await page.mouse.move(box.x+box.width/2,box.y+box.height/2)
  const read=()=>scroller.evaluate(el=>{const top=el.getBoundingClientRect().top;const day=Array.from(el.querySelectorAll('[data-calendar-day]')).find(d=>d.getBoundingClientRect().bottom>top);return {date:day.dataset.calendarDay,top:day.getBoundingClientRect().top,slots:el.querySelectorAll('.day-clock-slot').length,days:el.querySelectorAll('[data-calendar-day]').length}})
  let extensions=0,lastDays=0
  // Real input traverses Dec 8 -> Dec 2 -> Nov 19 -> Nov 11 -> Nov 2.
  for(let n=0;n<85;n++){
   const before=await read()
   await page.mouse.wheel(0,-1500);await page.waitForTimeout(40)
   const old=page.locator('[data-calendar-day="'+before.date+'"]')
   const top=await old.evaluate(el=>el.getBoundingClientRect().top)
   if(Math.abs(top-before.top-1500)>=4)console.log({n,before,top,after:await read()});assert(Math.abs(top-before.top-1500)<4,'Every backward wheel advances exactly its requested distance; no buffer-sized date jumps')
   const after=await read();assert(after.slots<400,'Mounted clocks remain bounded even after weeks of scrolling')
   if(after.days>lastDays){extensions++;lastDays=after.days}
   if(after.date<='2026-10-27')break
  }
  assert((await read()).date<='2026-10-27','Reached October 27 continuously')
  assert(extensions>1,'Crossed multiple older-day buffer extensions')
  // Reloaded dates must remain equally continuous on the warm return trip.
  for(const direction of [1,-1])for(let step=0;step<85;step++){
   const before=await read();await page.mouse.wheel(0,direction*1500);await page.waitForTimeout(40)
   const top=await page.locator('[data-calendar-day="'+before.date+'"]').evaluate(el=>el.getBoundingClientRect().top)
   assert(Math.abs(top-before.top+direction*1500)<4,'Warm scrolling retains the native wheel distance')
   const after=await read();if(direction>0?after.date>='2026-12-08':after.date<='2026-10-27')break
  }

  assert.equal(await page.evaluate(()=>window.weekMoves||0),0);assert.deepEqual(await page.evaluate(()=>window.blockedScrollWrites),[],'Loading must never write scrollTop during momentum')
  console.log('PASS: '+engine+' cold scroll through Oct 27, zero scroll corrections, bounded controls, width '+width)
  await page.close()
 }
}finally{await browser.close();fs.unlinkSync(file)}
