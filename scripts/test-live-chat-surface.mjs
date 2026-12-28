import {chromium} from 'playwright-core'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const source=fs.readFileSync('ios/AIPlanner/PlannerWebView.swift','utf8')
const script=source.split('private static let liveChatScript = #"""')[1].split('"""#')[0]
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true})
try{
 const page=await browser.newPage({viewport:{width:420,height:760}})
 await page.setContent('<div id="app"><aside id="sidebar">Provider chrome</aside><main id="chat"><article id="reply" data-message-author-role="assistant">Streaming reply</article><form><textarea></textarea><button type="button" id="attach">Attach</button><button type="button" id="plus" aria-label="Add files and more">+</button><button type="submit" data-testid="send-button" aria-label="Send">Send</button></form></main></div><div role="menu" id="portal">Original menu</div>')
 await page.evaluate(()=>{
  window.originalComposer=document.querySelector('textarea');window.originalReply=document.querySelector('#reply');window.originalAttach=document.querySelector('#attach');window.sent=[];window.originalSends=0;window.attached=0;window.accepted=true;window.connections=0;window.originalPlus=0;document.querySelector('#plus').onclick=()=>window.originalPlus++
  document.querySelector('form').onsubmit=e=>{e.preventDefault();window.originalSends++};window.originalAttach.onclick=()=>window.attached++
  window.__plannerComposer=()=>document.querySelector('textarea');window.__plannerComposerText=n=>n?.value||''
  window.webkit={messageHandlers:{plannerLiveChat:{postMessage:async value=>{if(value.action==='connections'){window.connections++;return true}window.sent.push(value.text);return window.accepted}}}}
 })
 await page.evaluate(script);await page.waitForFunction(()=>document.documentElement.dataset.plannerLiveChat==='true')
 assert.equal(await page.locator('#sidebar').isVisible(),false)
 assert.equal(await page.locator('#portal').isVisible(),true,'Original popup portals remain usable')
 assert.equal(await page.evaluate(()=>window.originalComposer===document.querySelector('textarea')),true)
 assert.equal(await page.locator('main').evaluate(n=>Math.round(n.getBoundingClientRect().width)),420)
 await page.getByRole('button',{name:'Connect sites with Flow'}).click();assert.equal(await page.evaluate(()=>window.connections),1);assert.equal(await page.evaluate(()=>window.originalPlus),0,'Flow plus opens site connections rather than provider attachment menu')
 await page.locator('#attach').click();assert.equal(await page.evaluate(()=>window.attached),1,'Original button handler is preserved')
 await page.locator('textarea').fill('Plan my afternoon');await page.getByRole('button',{name:'Send',exact:true}).click()
 await page.waitForFunction(()=>window.sent.length===1)
 assert.equal(await page.locator('textarea').inputValue(),'');assert.equal(await page.evaluate(()=>window.originalSends),0,'Only one Planner-bridged submission occurs')
 await page.evaluate(()=>{window.accepted=false});await page.locator('textarea').fill('Keep this draft');await page.locator('textarea').press('Enter');await page.waitForFunction(()=>window.sent.length===2)
 assert.equal(await page.locator('textarea').inputValue(),'Keep this draft','Busy/unavailable bridge restores the exact draft')
 await page.evaluate(()=>{window.__plannerLiveBypass=true;document.querySelector('[data-testid="send-button"]').click();window.__plannerLiveBypass=false})
 assert.equal(await page.evaluate(()=>window.sent.length),2,'Native tool delivery does not reenter the user submission bridge')
 assert.equal(await page.evaluate(()=>window.originalSends),1)
 await page.evaluate(()=>window.originalReply.textContent+=' continues without copying')
 assert.equal(await page.evaluate(()=>window.originalReply===document.querySelector('#reply')),true)
 await page.setViewportSize({width:620,height:580});assert.equal(await page.locator('main').evaluate(n=>Math.round(n.getBoundingClientRect().width)),620)
 await page.evaluate(()=>window.__plannerLiveSurface.stop());assert.equal(await page.locator('#sidebar').isVisible(),true);assert.equal(await page.locator('#plus').getAttribute('aria-label'),'Add files and more')
 console.log('PASS: live original DOM, composer, streaming and button handlers preserved; chrome cropped; popup portals retained; bridge submits once and restores rejected drafts; resizing and restore work.')
}finally{await browser.close()}
