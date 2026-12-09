import {chromium} from 'playwright-core'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true})
try{
 const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true})
 await page.addInitScript({content:'globalThis.__plannerFixtureSignedIn=true;'+fs.readFileSync('ios/AIPlanner/UITestFixture.js','utf8')})
 await page.addInitScript(()=>{
  window.plannerNativeChatGPTPortal=true;window.plannerNativeChatGPTRelayVersion=9;window.__relaySends=[];window.__vmCalls=[];window.__cloudSaves=[]
  let sent=false
  window.webkit={messageHandlers:{plannerNative:{postMessage:async input=>{
   if(input.action==='chatGPTRelaySend'){window.__relaySends.push(input);sent=true;return {ok:true}}
   if(input.action==='chatGPTRelayStatus')return {ready:true,needsLogin:false,phase:sent?'completed':'idle',text:sent?'Cloud relay reply.':''}
   return {ok:true}
  }}}}
  const original=window.fetch
  window.fetch=async(input,options)=>{
   const url=new URL(typeof input==='string'?input:input.url,location.href)
   if(/\/vm\/(flow|send|messages|main)$/.test(url.pathname))window.__vmCalls.push(url.pathname)
   if(url.pathname==='/api/subscription-chat'&&options?.method==='POST'){
    const body=JSON.parse(options.body)
    if(body.action==='tool_begin')return Response.json({turnId:body.turnId,instructions:'Use cloud tools.'})
    if(body.action==='relay_save')window.__cloudSaves.push(body)
   }
   if(url.pathname==='/api/subscription-chat'&&!options?.method){
    const response=await original(input,options),value=await response.json()
    if(!sent)value.messages=Array.from({length:8},(_,i)=>({id:'history-'+i,role:i%2?'assistant':'user',content:('History '+i+' ').repeat(100),created_at:new Date().toISOString()}))
    return Response.json(value)
   }
   return original(input,options)
  }
 })
 await page.goto(process.env.PLANNER_TEST_URL||'http://127.0.0.1:5181')
 const open=page.getByRole('button',{name:'Open Main Chat',exact:true});await open.click()
 const panel=page.getByRole('dialog',{name:'Main Chat',exact:true}),thread=panel.locator('.assistant-thread')
 await panel.locator('#subscription-message').waitFor();await page.waitForTimeout(200)
 const bottom=()=>thread.evaluate(n=>n.scrollHeight-n.clientHeight-n.scrollTop)
 assert(await thread.evaluate(n=>n.scrollHeight>n.clientHeight));assert(await bottom()<3,'Relay history opens at the latest message')
 await thread.evaluate(n=>n.scrollTop=0);await panel.getByRole('button',{name:'Close Main Chat',exact:true}).click();await panel.waitFor({state:'hidden'});await open.click();await page.waitForTimeout(200);assert(await bottom()<3,'Reopen follows latest message')
 await panel.getByRole('textbox',{name:'Message ChatGPT',exact:true}).fill('Use the cloud relay')
 await panel.getByRole('button',{name:'Send message',exact:true}).click()
 await page.waitForFunction(()=>window.__cloudSaves.length===1)
 assert.equal(await page.evaluate(()=>window.__relaySends.length),1)
 assert.equal(await page.evaluate(()=>window.__relaySends[0].work),true,'New relay chat requests website Work mode')
 assert.deepEqual(await page.evaluate(()=>window.__vmCalls),[],'Flow never loads or sends VM conversations')
 assert.equal(await page.evaluate(()=>window.__cloudSaves[0].reply),'Cloud relay reply.')
 console.log('PASS: Flow → native website Work relay → cloud transcript; no VM calls; latest messages on open/reopen.')
}finally{await browser.close()}
