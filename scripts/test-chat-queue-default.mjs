import {chromium} from 'playwright-core'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true})
try{
 const page=await browser.newPage({viewport:{width:1280,height:900}});page.setDefaultTimeout(10000)
 await page.addInitScript({content:'globalThis.__plannerFixtureSignedIn=true;'+fs.readFileSync('ios/AIPlanner/UITestFixture.js','utf8')})
 await page.addInitScript(()=>{
  const original=window.fetch,chat='00000000-0000-4000-8000-000000000001',now=new Date().toISOString()
  const jobs=JSON.parse(sessionStorage.getItem('queue-jobs')||'null')||[{id:'11111111-1111-4111-8111-111111111111',chat_id:chat,kind:'chat',status:'running',message:'Current task',reply:'Working',created_at:now,result:{}}]
  window.__queueSends=[];window.__sendNow=[];window.__queueEdits=[];window.__queueCancels=[];window.__queueJobs=jobs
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
   if(url.pathname==='/api/agent/vm/edit-queued'){
    const body=JSON.parse(options.body),job=jobs.find(j=>j.id===body.id);window.__queueEdits.push(body)
    if(job.status!=='waiting')return Response.json({error:'Already started'},{status:409})
    job.message=body.message;return Response.json({ok:true,id:job.id})
   }
   if(url.pathname==='/api/agent/vm/cancel'){
    const body=JSON.parse(options.body),job=jobs.find(j=>j.id===body.id);window.__queueCancels.push(body)
    job.status='cancelled';job.result={returnedToDraft:body.returnToDraft===true}
    return Response.json({ok:true,draft:body.returnToDraft?{chatId:chat,message:job.message,attachments:job.attachment_payload||[]}:undefined})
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
 const second=panel.locator('.assistant-turn').filter({hasText:'Second follow-up'})
 const original=await page.evaluate(()=>({...window.__queueJobs[2]}))
 await second.getByRole('button',{name:'Edit',exact:true}).click()
 const edit=page.getByRole('dialog',{name:'Edit message',exact:true})
 await edit.getByRole('textbox',{name:'Edited message'}).fill('Updated second follow-up')
 await edit.getByRole('button',{name:'Save changes',exact:true}).click()
 await edit.waitFor({state:'hidden'})
 const updated=await page.evaluate(()=>({...window.__queueJobs[2]}))
 assert.equal(updated.id,original.id);assert.equal(updated.created_at,original.created_at);assert.equal(updated.status,'waiting')
 assert.equal(updated.message,'Updated second follow-up');assert.equal(await page.evaluate(()=>window.__queueSends.length),2,'Edit stays in place without resending')
 await page.evaluate(()=>{window.__queueJobs[2].attachment_payload=[{id:'55555555-5555-4555-8555-555555555555',name:'draft.txt',kind:'text',size:5,data:'data:text/plain;base64,aGVsbG8=',text:'hello',coverage:'Full text'}]})
 await input.fill('Existing draft')
 await panel.locator('.assistant-turn').filter({hasText:'Updated second follow-up'}).getByRole('button',{name:'Cancel queued message',exact:true}).click()
 await page.waitForFunction(()=>document.getElementById('assistant-message').value==='Existing draft\n\nUpdated second follow-up')
 assert.equal(await panel.locator('.assistant-user-message').filter({hasText:'Updated second follow-up'}).count(),0,'Cancelled queued bubble disappears')
 await panel.getByRole('button',{name:'Remove attachment draft.txt',exact:true}).waitFor()
 await page.evaluate(()=>sessionStorage.setItem('queue-jobs',JSON.stringify(window.__queueJobs)))
 await page.reload();await page.getByRole('button',{name:'Agent',exact:true}).click()
 await panel.locator('.assistant-user-message').filter({hasText:'Current task'}).waitFor()
 assert.equal(await panel.locator('.assistant-user-message').filter({hasText:'Updated second follow-up'}).count(),0,'Returned message stays hidden after reloading')
 assert.equal(await input.inputValue(),'Existing draft\n\nUpdated second follow-up','Returned text is saved as a draft')
 await panel.getByRole('button',{name:'Send message',exact:true}).click()
 await page.waitForFunction(()=>window.__queueSends.length===1)
 const requeued=await page.evaluate(()=>window.__queueJobs.at(-1))
 assert.notEqual(requeued.id,original.id);assert.equal(requeued.message,'Existing draft\n\nUpdated second follow-up');assert.equal(requeued.status,'waiting','Sending again joins the back of the queue')
 console.log('PASS: queued edits preserve identity/order; cancellation restores text and attachments, preserves drafts, and hides the bubble across reloads. Enter/Send queue by default, Queue button hidden, Send now promotes the selected queued message.')
}finally{await browser.close()}
