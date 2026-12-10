import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import fs from 'node:fs'
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true})
try{
 const page=await browser.newPage({viewport:{width:1440,height:1000}})
 await page.addInitScript('window.__plannerFixtureSignedIn=true;'+fs.readFileSync('ios/AIPlanner/UITestFixture.js','utf8'))
 await page.goto(process.env.PLANNER_TEST_URL||'http://127.0.0.1:5181')
 await page.evaluate(async()=>{
  const React=(await import('/node_modules/.vite/deps/react.js')).default,{createRoot}=(await import('/node_modules/.vite/deps/react-dom_client.js')).default
  const {ConnectedApps}=await import('/src/components/ConnectedApps.tsx')
  const host=document.createElement('div');host.id='integration-test';host.style.cssText='position:fixed;inset:0;overflow:auto;background:white;z-index:999999';document.body.append(host)
  window.integrationRoot=createRoot(host)
  window.integrationRoot.render(React.createElement(ConnectedApps,{signedIn:true,checking:false,native:true,google:{connected:false,accounts:[]},onGmailAccount:()=>{},refresh:async()=>{},onSession:()=>{},onSource:source=>{window.selectedIntegration=source}}))
 })
 const fixture=page.locator('#integration-test')
 for(const [label,source] of [['Microsoft Teams','teams'],['Discord','discord']]){
  const row=fixture.locator('.connected-app-row').filter({has:page.getByText(label,{exact:true})})
  assert.equal(await row.locator('img').evaluate(img=>img.complete&&img.naturalWidth>0),true)
  await row.getByRole('button',{name:'Connect',exact:true}).click();assert.equal(await page.evaluate(()=>window.selectedIntegration),source)
 }
 const eight=fixture.locator('.connected-app-row').filter({has:page.getByText('Eight Sleep',{exact:true})})
 await eight.getByText('Managed in ChatGPT').waitFor();assert(await eight.locator('img').evaluate(img=>img.complete&&img.naturalWidth>0));await eight.getByRole('button',{name:'Manage'}).waitFor()
 await page.evaluate(async()=>{
  const React=(await import('/node_modules/.vite/deps/react.js')).default,{AgentSettings}=await import('/src/components/AgentSettings.tsx')
  window.integrationRoot.render(React.createElement(AgentSettings,{state:{settings:{sources:[],sites:{},schedule_enabled:false},hosts:[],runs:[],accounts:[],chats:[]},mode:'connections',aiReady:true,now:Date.now(),onClose:()=>{},refresh:async()=>{}}))
 })
 const dialog=page.getByRole('dialog');await dialog.waitFor()
 for(const label of ['Microsoft Teams','Discord'])await dialog.getByRole('checkbox',{name:new RegExp(label)}).waitFor()
 await dialog.getByText('Eight Sleep',{exact:true}).waitFor();await dialog.getByText('Managed in ChatGPT').waitFor()
 console.log('PASS Teams/Discord chat icons and connect routing; Eight Sleep ChatGPT-managed menu; all three VM settings entries')
}finally{await browser.close()}
