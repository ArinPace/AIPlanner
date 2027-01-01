import {chromium} from 'playwright-core'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const name='flow-connect-ui-'+process.pid+'.html',file=new URL('../'+name,import.meta.url)
fs.writeFileSync(file,`<meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type="module">import React from 'react';import {createRoot} from 'react-dom/client';import {ConnectedApps} from '/src/components/ConnectedApps.tsx';import '/src/index.css';createRoot(document.getElementById('root')).render(React.createElement(ConnectedApps,{signedIn:true,checking:false,native:true,sites:{x:{ready:true}},google:{connected:false,accounts:[]},onPlannerMcp:()=>{},onSession:()=>{},onSource:s=>window.actions.push(s),onGmailAccount:()=>{},refresh:async()=>{}}));</script>`)
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true})
try{
 const page=await browser.newPage({viewport:{width:1000,height:1000}})
 await page.addInitScript(()=>{window.actions=[];window.connected=false;window.plannerNativeDesktop=true;window.webkit={messageHandlers:{plannerNative:{postMessage:async message=>{if(message.action==='flowConnectStatus')return {available:true,running:true,connected:window.connected,account:window.connected?'Example':''};window.actions.push(message.action);return {ok:true}}}}}})
 await page.route('**/api/flow-connect',route=>route.fulfill({json:{receiver:null}}))
 await page.route('**/api/agent/**',route=>route.fulfill({json:{configured:false,connected:false,accounts:[]}}))
 await page.goto('http://127.0.0.1:5181/'+name)
 const row=label=>page.locator('.connected-app-row').filter({has:page.getByText(label,{exact:true})})
 await row('Flow Connect').getByText('X not connected',{exact:true}).waitFor()
 await row('Flow Connect').getByRole('button',{name:'Open',exact:true}).click()
 await row('X').getByText('Not connected',{exact:true}).waitFor()
 await row('X').getByRole('button',{name:'Connect',exact:true}).click()
 await page.waitForFunction(()=>window.actions.length===2)
 assert.deepEqual(await page.evaluate(()=>window.actions),['openFlowConnect','openFlowConnect'])
 await page.evaluate(()=>window.connected=true)
 await row('X').getByText('Connected',{exact:true}).waitFor({timeout:15000})
 await row('Flow Connect').getByText('X connected · Example',{exact:true}).waitFor()
 console.log('PASS: Flow Connect opens from both entry points; X status comes from desktop connector and updates after sign-in.')
}finally{await browser.close();fs.unlinkSync(file)}
