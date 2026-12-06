import {chromium} from 'playwright-core'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const file='week-paint-'+process.pid+'.html'
fs.writeFileSync(file,`<meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type="module">import React from 'react';import{createRoot}from'react-dom/client';import{WeekColumnsView}from'/src/components/WeekColumnsView.tsx';import'/src/index.css';const cursor=new Date(2026,11,6),occurrences=Array.from({length:7},(_,i)=>{const start=new Date(2026,11,6+i),end=new Date(+start+86400000);return{event:{id:'test-'+i,title:'Long event '+i,tagIds:['tag'],start:start.toISOString(),end:end.toISOString(),recurrence:{frequency:'none',interval:1,until:null}},start,end}});createRoot(document.getElementById('root')).render(React.createElement('main',{style:{display:'flex',width:390,height:650}},React.createElement(WeekColumnsView,{cursor,occurrences,tags:[{id:'tag',name:'Tag',color:'#009688'}],zoom:1,showFreeTime:true,active:true,onEventClick:()=>{},onDayOpen:()=>{}})))</script>`)
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true})
try{
 const page=await browser.newPage({viewport:{width:390,height:750},isMobile:true,hasTouch:true})
 await page.goto('http://127.0.0.1:5181/'+file);await page.locator('[data-week-column]').first().waitFor()
 const cdp=await page.context().newCDPSession(page)
 const touch=async(type,x,y)=>{await cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y,id:1}]});await page.waitForTimeout(35)}
 const check=async()=>{const result=await page.evaluate(()=>{const node=document.querySelector('.week-columns-view'),rect=node.getBoundingClientRect();return [10,70,200,370].map(x=>Boolean(document.elementFromPoint(rect.x+x,rect.top+30)?.closest('.week-columns-header')))});assert(result.every(Boolean),'One opaque sticky header covers every visible column and the ruler')}
 await check();const initial=await page.locator('.week-columns-view').evaluate(el=>({x:el.scrollLeft,w:el.clientWidth,sw:el.scrollWidth}));await touch('touchStart',330,400)
 for(const x of [300,260,210,160,100]){await touch('touchMove',x,400);await check()}
 const moved=await page.locator('.week-columns-view').evaluate(el=>el.scrollLeft);assert(moved>initial.x+50,JSON.stringify({initial,moved}));const alignment=await page.evaluate(()=>({head:document.querySelector('.week-column-header').getBoundingClientRect().x,body:document.querySelector('.week-column').getBoundingClientRect().x}));assert(Math.abs(alignment.head-alignment.body)<1,JSON.stringify(alignment));
 await page.screenshot({path:'/tmp/flow-week-mid-swipe.png'})
 await touch('touchEnd');await page.waitForTimeout(500);await check()
 assert.equal(await page.locator('.week-columns-view').evaluate(el=>getComputedStyle(el).scrollSnapType),'none','Only the gesture handler settles horizontal scrolling')
 await page.getByRole('button',{name:/Open/}).first().focus()
 console.log('Sticky headers stay opaque across visible days during and after touch swipes; no competing native snap')
}finally{await browser.close();fs.unlinkSync(file)}
