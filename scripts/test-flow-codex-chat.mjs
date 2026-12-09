import {chromium} from 'playwright-core'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true})
try{
 const page=await browser.newPage({viewport:{width:1280,height:900}})
 const fixture=fs.readFileSync('ios/AIPlanner/UITestFixture.js','utf8')
 await page.addInitScript({content:'globalThis.__plannerFixtureSignedIn=true;'+fixture})
 const flow='00000000-0000-4000-8000-000000000099'
 await page.addInitScript(({flow})=>{
  const original=window.fetch;window.__flowRequests=[]
  window.fetch=async(input,options)=>{
   const url=new URL(typeof input==='string'?input:input.url,location.href)
   if(url.pathname==='/api/agent/vm/messages'){
    window.__flowRequests.push(url.searchParams.get('chat'))
    return Response.json({jobs:Array.from({length:8},(_,i)=>({id:'job-'+i,chat_id:flow,kind:'chat',status:'completed',message:'Question '+i,reply:('Response '+i+' ').repeat(100),created_at:new Date(2026,11,8,10,i).toISOString(),finished_at:new Date(2026,11,8,10,i,30).toISOString(),result:{}})),hasMore:false})
   }
   if(url.pathname==='/api/agent/vm/send'){window.__flowSend=JSON.parse(options.body);return Response.json({id:'test-send'})}
   const response=await original(input,options)
   if(url.pathname==='/api/agent/vm'){const state=await response.json();state.power='online';state.hosts=[{id:'host',online:true,capabilities:{signedIn:true,runtime:'codex'}}];return Response.json(state)}
   return response
  }
 },{flow})
 await page.goto(process.env.PLANNER_TEST_URL||'http://127.0.0.1:5181')
 const open=page.getByRole('button',{name:'Open Main Chat',exact:true});await open.click()
 const panel=page.getByRole('dialog',{name:'Main Chat',exact:true}),thread=panel.locator('.assistant-thread')
 await thread.waitFor();await page.waitForTimeout(200)
 const bottom=()=>thread.evaluate(node=>node.scrollHeight-node.clientHeight-node.scrollTop)
 assert(await thread.evaluate(node=>node.scrollHeight>node.clientHeight),'History overflows the panel')
 assert(await bottom()<3,'Flow opens at the newest Codex messages')
 const requests=await page.evaluate(()=>window.__flowRequests)
 assert(requests.includes(flow),'Flow loads its own new conversation')
 assert(!requests.includes('00000000-0000-4000-8000-000000000001'),'Opening Flow never replaces it with Agent main')
 assert.equal(await panel.getByText('Continue in ChatGPT',{exact:false}).count(),0)
 assert(await panel.locator('#assistant-message').isVisible(),'Codex composer replaces external website link')
 await thread.evaluate(node=>node.scrollTop=0)
 await panel.getByRole('button',{name:'Close Main Chat',exact:true}).click()
 await open.click();await page.waitForTimeout(200)
 assert(await bottom()<3,'Reopening a mounted panel returns to latest messages')
 await page.setViewportSize({width:390,height:844});await page.waitForTimeout(200)
 await panel.getByRole('button',{name:'Close Main Chat',exact:true}).click();await panel.waitFor({state:'hidden'});await open.click();await page.waitForTimeout(200)
 assert(await bottom()<3,'Phone sheet also starts at the bottom')
 await panel.locator('#assistant-message').fill('Routing check')
 await panel.getByRole('button',{name:'Send message',exact:true}).click()
 await page.waitForFunction(()=>window.__flowSend)
 assert.equal(await page.evaluate(()=>window.__flowSend.chatId),flow,'Sends target the dedicated Flow Codex chat')
 console.log('PASS: dedicated Codex conversation, newest message on first open/reopen, phone and desktop.')
}finally{await browser.close()}
