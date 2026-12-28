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
  window.originalComposer=document.querySelector('textarea');window.originalReply=document.querySelector('#reply');window.originalAttach=document.querySelector('#attach');window.sent=[];window.originalSends=0;window.providerMessages=[];window.attached=0;window.accepted=true;window.connections=0;window.originalPlus=0;document.querySelector('#plus').onclick=()=>window.originalPlus++
  document.querySelector('form').onsubmit=e=>{e.preventDefault();window.originalSends++;window.providerMessages.push(document.querySelector('textarea').value);document.querySelector('textarea').value=''};document.querySelector('textarea').onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();document.querySelector('form').requestSubmit()}};window.originalAttach.onclick=()=>window.attached++
  window.composerQueries=0;window.__plannerComposer=()=>{window.composerQueries++;return document.querySelector('textarea')};window.__plannerComposerText=n=>n?.value||''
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
 await page.waitForFunction(()=>window.originalSends===1)
 assert.equal(await page.locator('textarea').inputValue(),'')
 await page.locator('textarea').fill('Exact second message');await page.locator('textarea').press('Enter')
 assert.deepEqual(await page.evaluate(()=>window.providerMessages),['Plan my afternoon','Exact second message'],'Provider receives exact user text directly')
 assert.deepEqual(await page.evaluate(()=>window.sent),[],'Ordinary messages never enter native relay or receive instruction wrappers')
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
 const streaming=await page.evaluate(async()=>{
  const queries=window.composerQueries,composer=document.querySelector('textarea'),positions=[];let writes=0
  const observer=new MutationObserver(records=>{writes+=records.filter(record=>record.attributeName?.startsWith('data-planner-live-')).length});observer.observe(document.documentElement,{attributes:true,subtree:true})
  const text=window.originalReply.firstChild
  for(let i=0;i<20;i++){text.data+=' token';await new Promise(requestAnimationFrame);positions.push(document.querySelector('main').getBoundingClientRect().height)}
  observer.disconnect();return {queries:window.composerQueries-queries,writes,heights:[...new Set(positions)],sameComposer:composer===document.querySelector('textarea')}
 })
 assert.equal(streaming.queries,0,'Streaming text does not rescan or restyle the live chat')
 assert.equal(streaming.writes,0,'Streaming leaves the crop and existing message attributes untouched')
 assert.equal(streaming.heights.length,1,'The embedded chat viewport stays fixed during streaming')
 assert(streaming.sameComposer,'Streaming never replaces the active composer')
 await page.evaluate(()=>window.originalReply.textContent+=' continues without copying')
 assert.equal(await page.evaluate(()=>window.originalReply===document.querySelector('#reply')),true)
 await page.setViewportSize({width:620,height:580});assert.equal(await page.locator('main').evaluate(n=>Math.round(n.getBoundingClientRect().width)),620)
 await page.evaluate(()=>window.__plannerLiveSurface.stop());assert.equal(await page.locator('#sidebar').isVisible(),true);assert.equal(await page.locator('#plus').getAttribute('aria-label'),'Add files and more')
 console.log('PASS: live original DOM, composer, streaming and button handlers preserved; chrome cropped; popup portals retained; provider sends exact messages directly without a relay wrapper; streaming keeps layout stable without rescanning; resizing and restore work.')
}finally{await browser.close()}
