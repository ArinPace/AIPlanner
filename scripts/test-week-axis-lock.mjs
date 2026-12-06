import {chromium} from 'playwright-core'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const file='axis-lock-test-'+process.pid+'.html'
fs.writeFileSync(file,`<meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type="module">import React,{useRef} from 'react';import{createRoot}from'react-dom/client';import{useScrollAxisLock}from'/src/lib/useScrollAxisLock.ts';import'/src/index.css';function Test(){const ref=useRef(null);useScrollAxisLock(ref);return React.createElement('div',{ref,className:'week-columns-view',style:{width:390,height:650}},React.createElement('div',{className:'week-columns-grid'},React.createElement('aside',{className:'week-shared-ruler'}),...Array.from({length:7},(_,i)=>React.createElement('section',{key:i,className:'week-column',style:{height:2400}},'Day '+i))))}createRoot(document.getElementById('root')).render(React.createElement(Test))</script>`)
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true})
try {
 const page=await browser.newPage({viewport:{width:390,height:750},isMobile:true,hasTouch:true})
 await page.goto('http://127.0.0.1:5181/'+file);await page.locator('.week-column').first().waitFor()
 const cdp=await page.context().newCDPSession(page)
 const touch=async(type,x,y)=>{await cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y,id:1}]});await page.waitForTimeout(25)}
 const reset=async()=>{await page.locator('.week-columns-view').evaluate(el=>el.scrollTo({left:354,top:500,behavior:'instant'}));await page.waitForTimeout(100);return page.locator('.week-columns-view').evaluate(el=>({x:el.scrollLeft,y:el.scrollTop}))}
 let initial=await reset()
 await touch('touchStart',180,500);for(const [x,y] of [[185,470],[195,420],[240,370],[300,310]])await touch('touchMove',x,y);await touch('touchEnd');await page.waitForTimeout(300)
 let result=await page.locator('.week-columns-view').evaluate(el=>({x:el.scrollLeft,y:el.scrollTop}))
 assert(Math.abs(result.x-initial.x)<1,JSON.stringify({initial,result}));assert(result.y>initial.y+50,'Vertical gesture retains native scrolling')
 initial=await reset()
 await touch('touchStart',300,300);for(const [x,y] of [[270,302],[220,310],[150,370],[70,430]])await touch('touchMove',x,y);await touch('touchEnd');await page.waitForTimeout(500)
 result=await page.locator('.week-columns-view').evaluate(el=>({x:el.scrollLeft,y:el.scrollTop}))
 assert(Math.abs(result.y-initial.y)<1,JSON.stringify({initial,result}));assert(result.x>initial.x+100,'Intentional horizontal gesture pans days')
 console.log('Real touch drags: vertical gestures cannot drift sideways; horizontal gestures cannot scroll vertically')
} finally {await browser.close();fs.unlinkSync(file)}
