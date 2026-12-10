import {chromium} from 'playwright-core'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true})
try{
 const page=await browser.newPage({viewport:{width:1200,height:1000}})
 let fixture=fs.readFileSync('ios/AIPlanner/UITestFixture.js','utf8')
 fixture=fixture.replace("else if(path==='/api/agent/vm')", "else if(path==='/api/agent/vm/browser/check'){window.siteCheckInput=JSON.parse(options.body);value={id:'11111111-1111-4111-8111-111111111111',kind:'browser_check',message:window.siteCheckInput.source,status:'queued'}}else if(path==='/api/agent/vm')")
 await page.addInitScript('window.__plannerFixtureSignedIn=true;'+fixture)
 await page.goto(process.env.PLANNER_TEST_URL||'http://127.0.0.1:5181')
 await page.evaluate(async()=>{
  const React=(await import('/node_modules/.vite/deps/react.js')).default,{createRoot}=(await import('/node_modules/.vite/deps/react-dom_client.js')).default,{AgentSettings}=await import('/src/components/AgentSettings.tsx')
  const target=document.createElement('div');document.body.append(target);const root=createRoot(target),refresh=async()=>{}
  const state={power:'online',settings:{sources:['teams','albert'],sites:{teams:{ready:true}},schedule_enabled:false},hosts:[{id:'host',capabilities:{}}],runs:[],accounts:[],chats:[]}
  window.renderSiteCheck=(status,ready=false)=>root.render(React.createElement(AgentSettings,{state:{...state,settings:{...state.settings,sites:{teams:{ready:true},albert:{ready}}},runs:status?[{id:'11111111-1111-4111-8111-111111111111',kind:'browser_check',message:'albert',status,result:{sites:{albert:{ready}}}}]:[]},mode:'connections',aiReady:true,now:Date.now(),onClose:()=>{},refresh}))
  window.renderSiteCheck()
 })
 const check=page.getByRole('button',{name:'Check NYU Albert connection',exact:true})
 await check.waitFor();assert.equal(await page.getByRole('button',{name:'Check Microsoft Teams connection',exact:true}).count(),0)
 const box=await check.boundingBox();assert(box.width<=34&&box.height<=34)
 await check.click();await page.waitForFunction(()=>window.siteCheckInput?.source==='albert')
 assert.equal(page.context().pages().length,1,'Checking does not open a sign-in popup')
 await page.evaluate(()=>window.renderSiteCheck('running'));assert(await check.isDisabled())
 await page.evaluate(()=>window.renderSiteCheck('completed'));await page.getByText('NYU Albert: sign-in could not be verified. Use Connect to sign in.',{exact:true}).waitFor()
 await page.evaluate(()=>window.renderSiteCheck('completed',true));await page.getByText('NYU Albert: signed in.',{exact:true}).waitFor();assert.equal(await check.count(),0)
 console.log('PASS disconnected-only compact check, scoped browser request, pending state and verified/unverified feedback')
}finally{await browser.close()}
