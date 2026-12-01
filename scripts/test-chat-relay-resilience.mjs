import {chromium} from 'playwright-core'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true})
try{
 for(const mode of ['receipt-failed','lost-ack','save-failed','double-send','file-provider-error','draft-during-run','empty-tool-final','repair-tool-final','progress-messages']){
  const page=await browser.newPage({viewport:{width:393,height:852}});page.setDefaultTimeout(12000)
  const fixture=fs.readFileSync(new URL('../ios/AIPlanner/UITestFixture.js',import.meta.url),'utf8').replace('const subscriptionMessages=[];','const subscriptionMessages=JSON.parse(localStorage.getItem("fixture-progress-messages")||"[]");').replace("}value={ok:true}}\n    else if(input.action==='update')","}localStorage.setItem('fixture-progress-messages',JSON.stringify(subscriptionMessages));value={ok:true}}\n    else if(input.action==='update')").replace("if(input.action==='file_start')","if(input.action==='tool_begin')value={instructions:'Reply to the user.'};else if(input.action==='tool_finish')value={ok:true};else if(input.action==='file_start')")
  await page.addInitScript({content:'globalThis.__plannerFixtureSignedIn=true;'+fixture})
  await page.addInitScript(mode=>{
   const failSave=mode==='save-failed'&&!localStorage.getItem('fixture-save-fault-fired');window.sends=0;window.saveCalls=0;window.mirrors=0;window.sent=false;const original=window.fetch
   window.fetch=async(input,options)=>{
    if(String(input).includes('/api/subscription-chat')&&options?.body){const action=JSON.parse(options.body).action
     if(action==='tool_call'){window.toolCalls=(window.toolCalls||0)+1;return Response.json({results:[{id:'once',result:{ok:true}}]})}
     if(mode==='receipt-failed'&&action==='relay_attempt_start')return Response.json({error:'Receipt unavailable'},{status:503})
     if(action==='relay_save'){window.saveCalls++;if(failSave){localStorage.setItem('fixture-save-fault-fired','true');return Response.json({error:'Saving temporarily unavailable'},{status:503})}}
    }return original(input,options)
   }
   window.plannerNativeChatGPTPortal=true;window.plannerNativeChatGPTRelayVersion=8
   window.webkit={messageHandlers:{plannerNative:{postMessage:async input=>{
    if(input.action==='chatGPTRelaySend'){window.sends++;window.sent=true;window.sentTurn=input.turnId;if(mode==='lost-ack')throw Error('The connection was interrupted after submission. Inspect the session.');await new Promise(r=>setTimeout(r,250));return {ok:true}}
    if(input.action==='chatGPTRelayDownload'&&mode==='file-provider-error')throw Error('ChatGPT could not download this file.');if(input.action==='chatGPTRelayMirror')window.mirrors++
    if(input.action==='chatGPTRelayStatus'&&mode==='progress-messages'&&window.sent){window.progressReads=(window.progressReads||0)+1;const n=window.progressReads;return {ready:true,phase:n<3?'working':'completed',text:n===1?'Checking':n===2?'Reading account content.':'Saved exactly once.',messages:n===1?[{id:'a',text:'Checking'}]:n===2?[{id:'a',text:'Checking Albert.'},{id:'b',text:'Reading account content.'}]:[{id:'b',text:'Reading account content.'},{id:'c',text:'Saved exactly once.'}]}}
    if(input.action==='chatGPTRelayStatus'&&mode==='repair-tool-final'&&window.sent){let text=window.sends===1?'PLANNER_TOOL_REQUEST\n'+JSON.stringify({turn:window.sentTurn,calls:[{id:'once',name:'planner_test_write',arguments:{}}]})+'\nEND_PLANNER_TOOL_REQUEST':window.sends===2?'PLANNER_TOOL_REQUEST\n'+JSON.stringify({turn:window.sentTurn,calls:[]})+'\nEND_PLANNER_TOOL_REQUEST':'Saved exactly once.';return {ready:true,phase:'completed',text}}
    if(input.action==='chatGPTRelayStatus'&&mode==='empty-tool-final'&&window.sent){window.statusReads=(window.statusReads||0)+1;return {ready:true,phase:window.statusReads===1?'working':'completed',text:window.statusReads===1?'Albert opened an existing session. Checking account content.':'PLANNER_TOOL_REQUEST\n'+JSON.stringify({turn:window.sentTurn,calls:[]})+'\nEND_PLANNER_TOOL_REQUEST'}};if(input.action==='chatGPTRelayStatus'&&mode==='draft-during-run'&&window.sent&&!window.completeRun)return {ready:true,phase:'working',text:'Checking account access…'};if(input.action==='chatGPTRelayStatus')return {ready:true,phase:window.sent?'completed':'idle',text:window.sent?'Saved exactly once.':'',files:mode==='file-provider-error'&&window.sent?[{key:'output:0',name:'result.csv'}]:[]}
    return {ok:true}
   }}}}
  },mode)
  await page.goto(process.env.PLANNER_TEST_ORIGIN||'http://127.0.0.1:5174');await page.getByRole('button',{name:'Open Main Chat',exact:true}).click()
  const chat=page.getByRole('dialog',{name:'Main Chat',exact:true}),input=chat.getByRole('textbox',{name:'Message ChatGPT'}),send=chat.getByRole('button',{name:'Send message',exact:true})
  const prompt='Unicode café 東京 — first line\nSecond line';await input.fill(prompt);await send.waitFor({state:'visible'})
  await page.waitForFunction(()=>!document.querySelector('.subscription-compose .assistant-send').disabled)
  if(mode==='double-send')await chat.locator('form.assistant-compose').evaluate(form=>{form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}))})
  else if(mode==='progress-messages'){await input.focus();await chat.locator('form.assistant-compose').evaluate(form=>form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));assert.equal(await input.evaluate(el=>document.activeElement===el),false,'Send releases the visible composer without later refocusing it')}else await send.click()
  if(mode==='empty-tool-final'){await chat.getByText('Could not finish · partial reply retained',{exact:true}).waitFor();assert.equal(await chat.getByText('Albert opened an existing session. Checking account content.',{exact:true}).count(),1,'Tool-only final cannot erase earlier progress');assert.equal(await page.evaluate(()=>window.sends),3,'Stop after two format corrections');assert.equal(await page.evaluate(()=>window.toolCalls||0),0,'Rejected batches never execute');await page.reload();await page.getByRole('button',{name:'Open Main Chat'}).click();await chat.getByText('Albert opened an existing session. Checking account content.',{exact:true}).waitFor()}else if(mode==='draft-during-run'){await chat.getByText('Checking account access…',{exact:true}).waitFor();assert(await input.isEnabled(),'Composer stays editable during a run');await input.fill('My next message stays here');assert(await send.isDisabled());await page.evaluate(()=>window.completeRun=true);await chat.getByText('Saved exactly once.',{exact:true}).waitFor();await page.waitForFunction(()=>!document.querySelector('.subscription-compose .assistant-send').disabled);assert.equal(await input.inputValue(),'My next message stays here','Finishing the previous reply preserves the next draft')}else if(mode==='receipt-failed'||mode==='lost-ack'){
   await input.waitFor({state:'visible'});await page.waitForFunction(expected=>document.getElementById('subscription-message').value===expected,prompt)
   assert.equal(await input.inputValue(),prompt);assert.equal(await page.evaluate(()=>window.sends),mode==='receipt-failed'?0:1)
   await page.getByRole('button',{name:'Close Main Chat'}).click();await page.getByRole('button',{name:'Open Main Chat'}).click();assert.equal(await input.inputValue(),prompt)
  }else{
   if(mode==='save-failed'){
    const retry=chat.getByRole('button',{name:'Save reply',exact:true});await retry.waitFor();assert.equal(await send.isEnabled(),false)
    await page.reload();await page.getByRole('button',{name:'Open Main Chat'}).click();await retry.waitFor();await retry.click()
   }
   if(mode==='file-provider-error'){await chat.getByRole('button',{name:'Save reply without files',exact:true}).click()}
   await chat.getByText('Saved exactly once.',{exact:true}).waitFor()
   await page.waitForFunction(()=>document.getElementById('subscription-message').value==='')
   assert.equal(await chat.getByText('Saved exactly once.',{exact:true}).count(),1)
   assert.equal(await page.evaluate(()=>window.sends),mode==='save-failed'?0:mode==='repair-tool-final'?3:1,'Saving a recovered reply cannot send the prompt again')
   if(mode==='progress-messages'){await chat.getByText('Checking Albert.',{exact:true}).waitFor();await chat.getByText('Reading account content.',{exact:true}).waitFor();assert.equal(await input.evaluate(el=>document.activeElement===el),false,'Streaming/final updates must not reopen the keyboard');await page.reload();await page.getByRole('button',{name:'Open Main Chat'}).click();await chat.getByText('Checking Albert.',{exact:true}).waitFor();await chat.getByText('Reading account content.',{exact:true}).waitFor();await chat.getByText('Saved exactly once.',{exact:true}).waitFor()}
   if(mode==='repair-tool-final')assert.equal(await page.evaluate(()=>window.toolCalls),1,'Format repair must not replay the earlier successful write')
   assert.equal(await page.evaluate(()=>window.mirrors),0,'Post-reply background menus must not steal the composer keyboard')
  }
  await page.close()
 }
 console.log('Receipt failure, lost submission acknowledgement, final-save recovery across reload, duplicate-send lock, provider download-error text recovery, Unicode/multiline draft preservation, bounded tool-format recovery, no replay of successful tools, and intermediate messages retained through final save/reload passed.')
}finally{await browser.close()}
