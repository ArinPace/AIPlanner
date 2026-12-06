import {chromium} from 'playwright-core'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true})
try{for(const width of [1024,1440,1920,390]){
 const mobile=width===390,page=await browser.newPage({viewport:{width,height:900},isMobile:mobile,hasTouch:mobile})
 await page.addInitScript({content:`globalThis.__name=(fn)=>fn;globalThis.__plannerFixtureSignedIn=true;${fs.readFileSync(new URL('../ios/AIPlanner/UITestFixture.js',import.meta.url),'utf8')}`})
 await page.goto('http://127.0.0.1:5181');await page.locator('.calendar-navigation').waitFor();await page.locator('.bottom-workspace-nav').waitFor()
 const state=await page.evaluate(()=>{const r=s=>{const node=document.querySelector(s),box=node.getBoundingClientRect();return {x:box.x,y:box.y,width:box.width,height:box.height,visible:getComputedStyle(node).display!=='none'&&box.width>0}};return {nav:r('.bottom-workspace-nav'),today:r('.calendar-navigation'),logo:r('.desktop-brand-mark'),user:r('.user-chip'),plus:r('.sidebar-create'),selector:r('.sidebar-view-switch'),buttons:[...document.querySelectorAll('.bottom-workspace-nav button')].map(b=>({label:b.innerText,...(()=>{const r=b.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom}})()}))}})
 if(!mobile){assert(state.logo.visible);assert(!state.user.visible);assert(state.nav.y<20);assert(Math.abs(state.plus.y+state.plus.height/2-state.selector.y-state.selector.height/2)<2);assert(state.buttons[1].right<=state.today.x,'Left icons clear Today');assert(state.buttons[2].left>=state.today.x+state.today.width,'Right icons clear Today');await page.screenshot({path:'/tmp/flow-desktop-'+width+'.png'})}
 else {assert(!state.logo.visible);assert(state.nav.y>700,'Phone dock remains at the bottom')}
 await page.getByRole('button',{name:'More',exact:true}).click();const files=page.getByRole('button',{name:'Files',exact:true});await files.waitFor();assert((await files.boundingBox()).y<(mobile?state.nav.y:150));await files.click();await page.locator('.files-tab-panel:not([data-checklist-page]):not([hidden])').waitFor();await page.getByRole('button',{name:'Calendar',exact:true}).click();await page.locator('.calendar-navigation').waitFor();console.log(width,JSON.stringify(state));await page.close()
}}finally{await browser.close()}
