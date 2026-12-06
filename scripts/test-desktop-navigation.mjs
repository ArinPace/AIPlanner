import {chromium} from 'playwright-core'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true})
try{for(const [width,native] of [[700,false],[820,false],[900,false],[1024,false],[1440,false],[1920,false],[390,false],[1440,true]]){
 const mobile=width===390,page=await browser.newPage({viewport:{width,height:900},isMobile:mobile,hasTouch:mobile})
 await page.addInitScript({content:`globalThis.__name=(fn)=>fn;globalThis.__plannerFixtureSignedIn=true;${fs.readFileSync(new URL('../ios/AIPlanner/UITestFixture.js',import.meta.url),'utf8')}`})
 await page.goto('http://127.0.0.1:5181');await page.locator('.calendar-navigation').waitFor();await page.locator('.bottom-workspace-nav').waitFor();if(native)await page.evaluate(()=>document.documentElement.dataset.iphoneApp='true');if(!mobile&&!native)await page.locator('.sidebar').waitFor()
 const state=await page.evaluate(()=>{const r=s=>{const node=document.querySelector(s),box=node.getBoundingClientRect();return {x:box.x,y:box.y,width:box.width,height:box.height,visible:getComputedStyle(node).display!=='none'&&box.width>0}};return {nav:r('.bottom-workspace-nav'),today:r('.calendar-navigation'),logo:r('.desktop-brand-mark'),user:r('.user-chip'),plus:r('.sidebar-create'),selector:r('.sidebar-view-switch'),buttons:[...document.querySelectorAll('.bottom-workspace-nav button')].filter(b=>b.getBoundingClientRect().width>0).map(b=>({label:b.innerText,...(()=>{const r=b.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom}})()}))}})
 if(!mobile&&!native){
  assert(!state.logo.visible);assert(state.plus.visible&&state.selector.visible);assert(!state.user.visible);assert(state.nav.y<20)
  assert.deepEqual(state.buttons.map(b=>b.label),['To-do','More'])
  const tools=await page.locator('.header-right').boundingBox()
  assert(!(await page.getByRole('button',{name:'Flow home',exact:true}).isVisible()))
  const sidebarToggle=page.getByRole('button',{name:'Toggle sidebar',exact:true});assert(await sidebarToggle.isVisible());await sidebarToggle.click();assert(!(await page.locator('.sidebar').isVisible()),'Sidebar closes');await sidebarToggle.click();await page.locator('.sidebar').waitFor()
  assert(state.buttons[1].right<=tools.x,'Navigation clears settings')
  assert(Math.abs(state.plus.y+state.plus.height/2-state.selector.y-state.selector.height/2)<2)
  assert(state.buttons[0].right<=state.today.x,'To-do clears Today');assert(state.buttons[1].left>=state.today.x+state.today.width,'More clears Today')
  await page.getByRole('button',{name:'Week',exact:true}).click();assert(!(await page.locator('.header-center').isVisible()),'Week date range is hidden');assert((await page.locator('.app-header').boundingBox()).height<80,'Week header has one row');await page.getByRole('button',{name:'To-do',exact:true}).click();await page.getByRole('dialog',{name:'Tasks',exact:true}).waitFor();assert(await page.locator('.calendar-date-navigation').isVisible(),'Task popup keeps the calendar date controls');assert.equal(await page.getByRole('button',{name:'Back to Calendar',exact:true}).count(),0,'Task popup does not create a Calendar return button');await page.keyboard.press('Escape');await page.getByRole('dialog',{name:'Tasks',exact:true}).waitFor({state:'hidden'});await page.screenshot({path:'/tmp/flow-desktop-'+width+'.png'})
 }
 else {assert.equal(state.buttons.length,4);assert(!state.logo.visible);assert(state.nav.y>700,'Phone dock remains at the bottom')}
 await page.getByRole('button',{name:'More',exact:true}).click();const files=page.getByRole('button',{name:'Files',exact:true});await files.waitFor();assert((await files.boundingBox()).y<(mobile||native?state.nav.y:150));await files.click();await page.locator('.files-tab-panel:not([data-checklist-page]):not([hidden])').waitFor();if(!mobile&&!native){const back=page.getByRole('button',{name:'Back to Calendar',exact:true});await back.waitFor();const b=await back.boundingBox();assert(Math.abs(b.x+b.width/2-width/2)<2,'Calendar return stays centered');await back.click()}else await page.getByRole('button',{name:'Calendar',exact:true}).click();await page.locator('.calendar-navigation').waitFor();console.log(width,native?'native':'web','navigation, logo, selector, More → Files passed');await page.close()
}}finally{await browser.close()}
