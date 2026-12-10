import {chromium} from 'playwright-core'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true})
try{
 const page=await browser.newPage()
 let fixture=fs.readFileSync('ios/AIPlanner/UITestFixture.js','utf8')
 fixture=fixture.replace("else if(path==='/api/agent/vm')", "else if(path==='/api/agent/vm/browser/open'){value={id:'11111111-1111-4111-8111-111111111111',status:'queued'}}else if(path==='/api/agent/vm')")
 await page.addInitScript('window.__plannerFixtureSignedIn=true;'+fixture)
 await page.goto(process.env.PLANNER_TEST_URL||'http://127.0.0.1:5181')
 await page.evaluate(async()=>{
  const React=(await import('/node_modules/.vite/deps/react.js')).default,{createRoot}=(await import('/node_modules/.vite/deps/react-dom_client.js')).default,{AgentSettings}=await import('/src/components/AgentSettings.tsx')
  const target=document.createElement('div');document.body.append(target);const root=createRoot(target)
  const state={power:'online',settings:{sources:[],sites:{},schedule_enabled:false},hosts:[{id:'host',capabilities:{}}],runs:[],accounts:[],chats:[]}
  const refresh=async()=>{}
  window.renderConnectionTest=runs=>root.render(React.createElement(AgentSettings,{state:{...state,runs},mode:'connections',aiReady:true,now:Date.now(),onClose:()=>{},refresh}))
  window.renderConnectionTest([])
 })
 const popupPromise=page.waitForEvent('popup')
 await page.locator('.assistant-site-group').filter({has:page.getByText('Discord',{exact:true})}).getByRole('button',{name:'Connect',exact:true}).click()
 const popup=await popupPromise;await popup.getByRole('heading',{name:'Connecting Discord'}).waitFor()
 await page.waitForTimeout(300)
 await page.evaluate(()=>window.renderConnectionTest([{id:'11111111-1111-4111-8111-111111111111',kind:'browser_login',status:'failed',result:{},error:'Browser connection timed out. <img src=x onerror=alert(1)>'}]))
 await popup.getByRole('heading',{name:'Couldn’t connect Discord'}).waitFor()
 assert.equal(await popup.locator('progress').count(),0);assert.equal(await popup.locator('img').count(),0)
 await popup.getByRole('button',{name:'Try again'}).waitFor()
 console.log('PASS failed Discord startup replaces popup progress with safe error text and retry control')
}finally{await browser.close()}
