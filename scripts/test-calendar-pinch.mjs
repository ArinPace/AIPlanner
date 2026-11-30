import {chromium} from 'playwright-core'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const name='calendar-pinch-test-'+process.pid+'.html',file=new URL('../'+name,import.meta.url)
fs.writeFileSync(file,`<meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type="module">
import React,{useRef,useState} from 'react';import {createRoot} from 'react-dom/client';import {useCalendarPinch} from '/src/lib/useCalendarPinch.ts';import {DayTimeline} from '/src/components/DayTimeline.tsx';import '/src/index.css';
const day=new Date(2026,10,29),item=(id,h,folder=false)=>({event:{id,title:id,eventKind:folder?'folder':undefined,recurrence:{frequency:'none',interval:1,until:null}},start:new Date(2026,10,29,h),end:new Date(2026,10,29,h+1)}),folder=item('folder',10,true),child=item('child',10);
function Harness(){const ref=useRef(null),[zoom,setZoom]=useState(1);useCalendarPinch(ref,zoom,setZoom);return React.createElement('main',{ref},React.createElement('output',{'data-zoom':zoom},zoom),React.createElement('div',{className:'time-view-scroll',style:{height:600,overflow:'auto',display:'block'}},React.createElement(DayTimeline,{day,now:day,zoom,rows:[folder],childrenFor:()=>[child],hidden:()=>false,renderCard:(item,o)=>React.createElement('button',{'aria-label':item.event.id,onClick:o.toggle},item.event.title),reminderStyle:()=>({}),onSelect:()=>{},onSlot:()=>{}})))}createRoot(document.getElementById('root')).render(React.createElement(Harness));
</script>`)
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true})
try{
 for(const width of [390,1280]){
 const page=await browser.newPage({viewport:{width,height:844},hasTouch:true,timezoneId:'America/New_York'});await page.goto((process.env.PLANNER_TEST_URL||'http://127.0.0.1:5181')+'/'+name);await page.getByRole('button',{name:'folder',exact:true}).click();await page.locator('.time-view-scroll').evaluate(el=>el.scrollTop=900)
 const zoom=async()=>Number(await page.locator('output').getAttribute('data-zoom'))
 const height=async()=>page.locator('.day-clock').evaluate(el=>el.getBoundingClientRect().height)
 const original=await height()
 // Chrome/Edge trackpad pinch is delivered as a ctrl-wheel event.
 const anchoredMinute=await page.locator('.day-clock').evaluate(el=>(300-el.getBoundingClientRect().top)/el.getBoundingClientRect().height*1440)
 await page.locator('.day-clock').dispatchEvent('wheel',{ctrlKey:true,deltaY:-50,clientY:300});await page.waitForTimeout(60);assert(await zoom()>1);assert(await height()>original)
 const afterMinute=await page.locator('.day-clock').evaluate(el=>(300-el.getBoundingClientRect().top)/el.getBoundingClientRect().height*1440);assert(Math.abs(afterMinute-anchoredMinute)<1,'Pinch keeps the touched time anchored')
 assert.equal(await page.locator('.day-clock-child-card').evaluate(el=>el.clientHeight),64,'Folder rows stay fixed-height')
 await page.waitForTimeout(200);await page.locator('.day-clock').dispatchEvent('wheel',{ctrlKey:true,deltaY:100,clientY:300});await page.waitForTimeout(40);assert(await zoom()<1)
 const beforeSafari=await zoom()
 // Safari trackpad gesture sequence.
 await page.locator('.day-clock').evaluate(el=>{for(const [type,scale]of [['gesturestart',1],['gesturechange',1.5],['gestureend',1.5]]){const e=new Event(type,{bubbles:true,cancelable:true});Object.assign(e,{scale,clientY:300});el.dispatchEvent(e)}});await page.waitForTimeout(40);const beforeTouch=await zoom();assert(beforeTouch>beforeSafari,'Safari gesture increases interval spacing')
 // A real two-finger spread on a touch surface.
 const client=await page.context().newCDPSession(page)
 await client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:150,y:250},{x:230,y:350}]})
 for(let i=1;i<=5;i++){await client.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:150-i*4,y:250-i*4},{x:230+i*4,y:350+i*4}]});await page.waitForTimeout(20)}
 await client.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await page.waitForTimeout(80);assert(await zoom()>beforeTouch,'Touch spread increases interval spacing')
 const beforeIn=await zoom();await client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:130,y:230},{x:250,y:370}]});for(let i=1;i<=5;i++){await client.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:130+i*5,y:230+i*5},{x:250-i*5,y:370-i*5}]});await page.waitForTimeout(20)}await client.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await page.waitForTimeout(60);assert(await zoom()<beforeIn,'Touch pinch decreases interval spacing')
 const beforeScroll=await zoom();await page.mouse.move(160,300);await page.mouse.wheel(0,100);await page.waitForTimeout(60);assert.equal(await zoom(),beforeScroll,'Ordinary scrolling does not zoom');assert.equal(await page.evaluate(()=>window.visualViewport.scale),1,'Page itself never magnifies');await page.close()
 }
 console.log('PASS: phone and laptop time-scale zoom, Chrome/Safari gestures, real touch spread, anchored time, fixed folder rows and normal scrolling')
}finally{await browser.close();fs.unlinkSync(file)}
