import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true})
try {
 const page=await browser.newPage({viewport:{width:1440,height:800}})
 await page.goto('http://127.0.0.1:5181')
 await page.evaluate(()=>{document.body.innerHTML=`<div class="week-columns-view" style="width:1200px;height:500px"><div class="week-columns-grid"><aside class="week-shared-ruler"><div class="week-shared-ruler-header"></div><div style="height:2304px;position:relative"><span style="top:288px">3 AM</span></div></aside>${Array.from({length:7},()=>'<section class="week-column"><header class="week-column-header">Day</header><div style="height:2304px"></div></section>').join('')}</div></div>`})
 for(const list of [false,true]) {
 await page.locator('.week-columns-view').evaluate((el,list)=>{el.classList.toggle('is-list',list);el.querySelector('.week-shared-ruler').style.display=list?'none':''},list)
 for(const [width,count] of [[1200,7],[940,6],[780,4],[530,3],[390,2]]) {
  await page.locator('.week-columns-view').evaluate((el,width)=>el.style.width=width+'px',width)
  const result=await page.locator('.week-columns-view').evaluate(el=>({column:el.querySelector('.week-column').getBoundingClientRect().width,viewport:el.clientWidth,scroll:el.scrollWidth}))
  assert.ok(Math.abs(result.column-(result.viewport-(list?0:36))/count)<1,JSON.stringify({width,count,...result}))
  if(count<7)assert.ok(result.scroll>result.viewport)
 }
 }
 await page.locator('.week-columns-view').evaluate(el=>{el.classList.remove('is-list');el.querySelector('.week-shared-ruler').style.display='';el.scrollTop=300})
 const covered=await page.evaluate(()=>{const header=document.querySelector('.week-shared-ruler-header'),r=header.getBoundingClientRect();return document.elementFromPoint(r.x+10,r.y+10)===header})
 assert.ok(covered,'Sticky ruler header must cover scrolling hour labels')
 console.log('Responsive day counts and opaque ruler header passed')
} finally {await browser.close()}
