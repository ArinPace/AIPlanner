import {chromium} from 'playwright-core'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const name='day-reserve-'+process.pid+'.html',file=new URL('../'+name,import.meta.url)
fs.writeFileSync(file,`<div id="root"></div><script type="module">
import React,{useState,useRef,useLayoutEffect} from 'react';import {createRoot} from 'react-dom/client';import {DayScrollAnchor} from '/src/components/DayScrollAnchor.tsx';
function Harness(){const [start,setStart]=useState(0),ref=useRef(null);window.loadOlder=()=>setStart(n=>n-14);useLayoutEffect(()=>{if(start===0){const day=ref.current.querySelector('[data-calendar-day="6"]');ref.current.scrollTop=day.offsetTop+20}},[]);return React.createElement('div',{ref,style:{height:400,overflow:'auto',overflowAnchor:'none'},className:'time-view-scroll'},React.createElement(DayScrollAnchor,{scrollRef:ref,navigationKey:'same-date',rangeKey:start+'/30',className:'days'},Array.from({length:30-start},(_,i)=>React.createElement('section',{key:start+i,'data-calendar-day':start+i,style:{height:100}},'Day '+(start+i)))))}createRoot(document.getElementById('root')).render(React.createElement(Harness));</script>`)
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true})
try{
 const page=await browser.newPage();await page.goto((process.env.PLANNER_TEST_URL||'http://127.0.0.1:5181')+'/'+name)
 await page.locator('[data-calendar-day="6"]').waitFor()
 const before=await page.locator('[data-calendar-day="6"]').evaluate(el=>el.getBoundingClientRect().top)
 await page.evaluate(()=>{const descriptor=Object.getOwnPropertyDescriptor(Element.prototype,'scrollTop');window.blocked=[];Object.defineProperty(Element.prototype,'scrollTop',{configurable:true,get:descriptor.get,set(value){window.blocked.push(value)}});window.loadOlder()})
 await page.locator('[data-calendar-day="-14"]').waitFor()
 const after=await page.locator('[data-calendar-day="6"]').evaluate(el=>el.getBoundingClientRect().top)
 assert(Math.abs(after-before)<1,'A two-week prepend must not move the visible day when iOS ignores scroll writes')
 assert.deepEqual(await page.evaluate(()=>window.blocked),[],'Prepending must not attempt a programmatic scroll correction')
 console.log('PASS: two-week insertion preserves viewport even when scrollTop writes are blocked.')
}finally{await browser.close();fs.unlinkSync(file)}
