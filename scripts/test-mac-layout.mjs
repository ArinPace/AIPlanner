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
  document.addEventListener('DOMContentLoaded',()=>document.documentElement.dataset.macApp='true')
  const original=window.fetch
  window.fetch=async(input,options)=>{
   const url=new URL(typeof input==='string'?input:input.url,location.href)
   if(url.pathname==='/api/files/metadata')return Response.json({revision:1,files:[],documents:[],folders:[]})
   if(url.pathname==='/api/checklist-pages/sync-tags')return Response.json({changed:false,filesRevision:1,calendarRevision:1})
   return original(input,options)
  }
 })
 await page.goto(process.env.PLANNER_TEST_URL||'http://127.0.0.1:5181')
 await page.getByRole('button',{name:'To-do',exact:true}).first().waitFor()
 assert.equal(await page.locator('html').getAttribute('data-iphone-app'),null)
 const platform=await page.evaluate(async()=>{const p=await import('/src/lib/platform.ts');return {phone:p.usesPhoneLayout(),native:p.isIPhoneApp(),screenTime:p.supportsScreenTime()}})
 assert.deepEqual(platform,{phone:false,native:true,screenTime:false},'Desktop layout retains native relay capabilities')
 assert(await page.locator('.sidebar').isVisible(),'Desktop sidebar opens by default')
 for(const dock of await page.locator('.bottom-workspace-nav').all())assert.equal(await dock.isVisible(),false,'Phone dock stays hidden')
 await page.screenshot({path:'/tmp/flow-mac-layout.png'})
 console.log('PASS: Mac native bridge, desktop layout/sidebar, no phone dock, iPhone-only enforcement disabled')
}finally{await browser.close()}
