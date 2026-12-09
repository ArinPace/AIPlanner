import {chromium} from 'playwright-core'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true})
try{
 const page=await browser.newPage({viewport:{width:1280,height:900}})
 await page.addInitScript({content:'globalThis.__plannerFixtureSignedIn=true;'+fs.readFileSync('ios/AIPlanner/UITestFixture.js','utf8')})
 await page.addInitScript(()=>{
  const original=window.fetch,chat='00000000-0000-4000-8000-000000000001',now=new Date().toISOString()
  const jobs=[{id:'11111111-1111-4111-8111-111111111111',chat_id:chat,kind:'chat',status:'running',message:'Current task',reply:'Working',created_at:now,result:{}}]
  window.__queueSends=[];window.__sendNow=[]
  window.fetch=async(input,options)=>{
   const url=new URL(typeof input==='string'?input:input.url,location.href)
   if(url.pathname==='/api/agent/vm/main'){const response=await original(input,options),value=await response.json();return Response.json({...value,jobs,hasMore:false})}
   if(url.pathname==='/api/agent/vm/messages')return Response.json({jobs,hasMore:false})
   if(url.pathname==='/api/agent/vm/send'){
    const body=JSON.parse(options.body);window.__queueSends.push(body)
    jobs.push({id:'22222222-2222-4222-8222-'+String(jobs.length).padStart(12,'0'),chat_id:chat,kind:'chat',status:'waiting',message:body.message,reply:'',created_at:now,result:{}})
    return Response.json({id:jobs.at(-1).id})
   }
   if(url.pathname==='/api/agent/vm/send-now'){
    const body=JSON.parse(options.body);window.__sendNow.push(body)
    jobs[0].status='cancelled';jobs.find(j=>j.id===body.id).status='queued'
    return Response.json({id:body.id,status:'queued'})
   }
   const response=await original(input,options)
   if(url.pathname==='/api/agent/vm'){
    const state=await response.json();state.power='online';state.hosts=[{id:'host',online:true,capabilities:{signedIn:true,runtime:'codex'}}];state.queue={active:jobs[0],queuedIds:jobs.slice(1).map(j=>j.id)};return Response.json(state)
   }
   return response
  }
 })
 await page.goto(process.env.PLANNER_TEST_URL||'http://127.0.0.1:5181')
 await page.getByRole('button',{name:'Agent',exact:true}).click()
 const panel=page.locator('.agent-tab-panel'),input=panel.locator('#assistant-message')
 await panel.locator('.assistant-user-message').filter({hasText:'Current task'}).waitFor()
 assert.equal(await panel.getByRole('button',{name:'Queue message',exact:true}).count(),0,'No separate queue button')
 await input.fill('First follow-up');await input.press('Enter')
 await panel.getByRole('button',{name:'Send now',exact:true}).waitFor()
 await input.fill('Second follow-up');await panel.getByRole('button',{name:'Send message',exact:true}).click()
 await page.waitForFunction(()=>window.__queueSends.length===2)
 assert.deepEqual(await page.evaluate(()=>window.__queueSends.map(s=>s.queue)),[true,true],'Enter and Send both queue during a run')
 const first=panel.locator('.assistant-turn').filter({hasText:'First follow-up'})
 await first.getByRole('button',{name:'Send now',exact:true}).click()
 await page.waitForFunction(()=>window.__sendNow.length===1)
 assert.deepEqual(await page.evaluate(()=>window.__sendNow[0]),{id:'22222222-2222-4222-8222-000000000001',chatId:'00000000-0000-4000-8000-000000000001'})
 assert.equal(await page.evaluate(()=>window.__queueSends.length),2,'Send now does not create a duplicate message')
 console.log('PASS: Enter/Send queue by default, Queue button hidden, Send now promotes the selected queued message.')
}finally{await browser.close()}
