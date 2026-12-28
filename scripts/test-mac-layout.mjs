import {chromium} from 'playwright-core'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const browser=await chromium.launch({headless:true,executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'})
try{
 const page=await browser.newPage({viewport:{width:1280,height:900}})
 await page.addInitScript({content:'globalThis.__plannerFixtureSignedIn=true;'+fs.readFileSync('ios/AIPlanner/UITestFixture.js','utf8')})
 await page.addInitScript(()=>{
  window.plannerNativeDesktop=true;window.plannerNativeScreenTime=false
  window.plannerNativeChatGPTPortal=true;window.plannerNativeChatGPTRelayVersion=10;window.plannerNativeCodexCloudRelay=true
  window.webkit={messageHandlers:{plannerNative:{postMessage:async()=>({})}}}
  document.addEventListener('DOMContentLoaded',()=>{document.documentElement.dataset.macApp='true';document.documentElement.dataset.macUnifiedToolbar='true';document.documentElement.dataset.edgeToEdge='true'})
  const original=window.fetch
  window.fetch=async(input,options)=>{
   const url=new URL(typeof input==='string'?input:input.url,location.href)
   if(url.pathname==='/api/files/metadata')return Response.json({revision:1,files:[],documents:[],folders:[]})
   if(url.pathname==='/api/checklist-pages/sync-tags')return Response.json({changed:false,filesRevision:1,calendarRevision:1})
   return original(input,options)
  }
 })
 await page.goto(process.env.PLANNER_TEST_URL||'http://127.0.0.1:5181')
 await page.getByRole('button',{name:'Files',exact:true}).first().waitFor()
 assert.equal(await page.locator('html').getAttribute('data-iphone-app'),null)
 const platform=await page.evaluate(async()=>{const p=await import('/src/lib/platform.ts');return {phone:p.usesPhoneLayout(),native:p.isIPhoneApp(),screenTime:p.supportsScreenTime()}})
 assert.deepEqual(platform,{phone:false,native:true,screenTime:false},'Desktop layout retains native relay capabilities')
 assert(await page.locator('.sidebar').isVisible(),'Desktop sidebar opens by default')
 for(const dock of await page.locator('.bottom-workspace-nav').all())assert.equal(await dock.isVisible(),false,'Phone dock stays hidden')
 // This Chrome version cannot emulate WebKit's native safe-area environment.
 // Substitute only that environment value, keeping the production layout rules.
 await page.evaluate(()=>{
  function visit(rules){for(const rule of rules){
   if(rule.style)rule.style.cssText=rule.style.cssText.replace(/env\(safe-area-inset-top(?:,\s*0px)?\)/g,'var(--test-safe-area-top)')
   if(rule.cssRules)visit(rule.cssRules)
  }}
  for(const sheet of document.styleSheets){if(sheet.href&&new URL(sheet.href).origin!==location.origin)continue;visit(sheet.cssRules)}
 })
 for(const top of [0,32]){
  await page.evaluate(value=>document.documentElement.style.setProperty('--test-safe-area-top',value+'px'),top)
  const header=await page.locator('.app-header').boundingBox(),button=await page.getByRole('button',{name:'Open Main Chat',exact:true}).boundingBox()
  assert.equal(header.y,0,'Unified toolbar draws in the window-control row')
  assert.equal(header.height,88,'Toolbar has vertical breathing room without a separate title row')
  assert.equal(button.y,24,'Toolbar controls align with the native unified traffic lights')
  assert((await page.locator('.header-left').boundingBox()).x>=110,'Toolbar leaves space for native window controls')
  assert(button.y>=header.y&&button.y+button.height<=header.y+header.height,'Flow button stays inside toolbar with title-bar inset '+top)
 }
 assert.equal(await page.getByRole('button',{name:'To-do',exact:true}).count(),0,'Laptop navigation uses Lists instead of a To-do toolbar button')
 for(const name of ['Files']) {
  const button=page.getByRole('button',{name,exact:true}).first()
  assert(await button.locator('span').isVisible(),name+' label is visible below its icon')
  assert.equal((await button.locator('svg').boundingBox()).width,28,'Toolbar icons use the larger size')
  const background=await button.evaluate(el=>getComputedStyle(el).backgroundColor)
  await button.hover();await page.waitForTimeout(180)
  assert.notEqual(await button.evaluate(el=>getComputedStyle(el).backgroundColor),background,'Hover gives '+name+' a subtle silhouette')
  await page.mouse.move(0,850);await page.waitForTimeout(180)
 }
 const launcher=await page.getByRole('button',{name:'Open Main Chat',exact:true}).boundingBox()
 assert.equal(1280-launcher.x-launcher.width,24,'Flow launcher leaves room at the right edge')
 // Native full screen removes the titlebar overlay and its left-hand reservation.
 await page.evaluate(()=>document.documentElement.dataset.macFullscreen='true')
 assert.equal((await page.locator('.header-left').boundingBox()).x,24,'Full-screen toolbar starts at the window edge')
 assert.equal((await page.getByRole('button',{name:'Open Main Chat',exact:true}).boundingBox()).y,24,'Full-screen controls remain inside the visible toolbar')
 await page.evaluate(()=>document.documentElement.dataset.macFullscreen='false')
 assert((await page.locator('.header-left').boundingBox()).x>=110,'Windowed toolbar restores traffic-light clearance')
 await page.getByRole('button',{name:/^Choose date:/}).click()
 assert(await page.locator('.mini-cal-day.is-selected').evaluate(el=>el===document.activeElement),'Opening the date picker focuses the selected date, not its back arrow')
 await page.getByRole('button',{name:'Previous month',exact:true}).click()
 await page.getByRole('button',{name:'Close',exact:true}).click()
 const tagEdit=page.getByRole('button',{name:'Edit Classes',exact:true})
 await tagEdit.click()
 assert.equal(await page.getByRole('textbox',{name:'Tag name',exact:true}).inputValue(),'Classes','Tag pencil opens the existing tag editor')
 assert(await page.getByRole('button',{name:'Delete tag',exact:true}).isVisible(),'Tag deletion stays available inside the editor')
 await page.getByRole('button',{name:'Cancel',exact:true}).click()
 await page.getByRole('button',{name:'Open Combined list',exact:true}).click()
 await page.locator('.checklist-sheet.is-fullscreen[open]').waitFor()
 assert.equal(await page.getByRole('button',{name:'Toggle task notes sidebar',exact:true}).count(),0,'Laptop list has no redundant sidebar toggle')
 async function assertExpandedBounds(){
  const main=await page.locator('.calendar-main').boundingBox(),sheet=await page.locator('.checklist-sheet[open]').boundingBox()
  for(const dimension of ['x','y','width','height'])assert(Math.abs(main[dimension]-sheet[dimension])<1,'Expanded task sheet follows calendar '+dimension)
  assert.equal(await page.locator('.checklist-sheet').evaluate(el=>el.matches(':modal')),false,'Desktop task sheet leaves the calendar sidebar interactive')
 }
 await assertExpandedBounds()
 await page.setViewportSize({width:1100,height:800});await page.waitForTimeout(100);await assertExpandedBounds()
 await tagEdit.click()
 assert(await page.getByRole('textbox',{name:'Tag name',exact:true}).isVisible(),'Sidebar remains interactive beside expanded tasks')
 await page.getByRole('button',{name:'Cancel',exact:true}).click()
 await page.getByRole('button',{name:'Close list',exact:true}).click()
 await page.waitForFunction(()=>!document.querySelector('.checklist-sheet')?.open)
 await page.setViewportSize({width:1280,height:900})
 await page.getByRole('button',{name:'Open Main Chat',exact:true}).click()
 const toolbar=await page.locator('.app-header').boundingBox(),chat=await page.locator('.main-ai-sheet[open]').boundingBox()
 assert(chat.y>=toolbar.y+toolbar.height,'Chat panel opens below the toolbar and title bar')
 await page.screenshot({path:'/tmp/flow-mac-layout.png'})
 console.log('PASS: Mac native bridge, desktop layout/sidebar, no phone dock, iPhone-only enforcement disabled')
}finally{await browser.close()}
