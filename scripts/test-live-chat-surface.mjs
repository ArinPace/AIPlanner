import {chromium} from 'playwright-core'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const source=fs.readFileSync('ios/AIPlanner/PlannerWebView.swift','utf8')
const script=source.split('private static let liveChatScript = #"""')[1].split('"""#')[0]
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true})
try{
 const page=await browser.newPage({viewport:{width:420,height:760}})
 await page.setContent('<aside>ChatGPT navigation</aside><main><header>ChatGPT header</header><article id="reply">Original reply</article><p id="warning">ChatGPT is AI and can make mistakes. Check important info.</p><form><textarea></textarea><button type="button" id="plus" aria-label="Add files and more">+</button><button type="submit">Send</button></form></main><div role="menu">Original menu</div>')
 await page.evaluate(()=>{
  window.reply=document.querySelector('#reply');window.box=document.querySelector('textarea');window.messages=[];window.plusClicks=0
  document.querySelector('form').onsubmit=e=>{e.preventDefault();window.messages.push(window.box.value);window.box.value=''}
  document.querySelector('#plus').onclick=()=>window.plusClicks++
 })
 const original=await page.locator('body').innerHTML()
 await page.evaluate(script)
 assert.equal(await page.locator('body').innerHTML(),original,'Plain mode leaves the provider DOM, styles and text unchanged')
 for(const selector of ['aside','header','#warning','[role=menu]'])assert(await page.locator(selector).isVisible(),selector+' remains visible')
 await page.getByRole('button',{name:'Add files and more'}).click();assert.equal(await page.evaluate(()=>window.plusClicks),1,'The provider plus remains the provider plus')
 await page.locator('textarea').fill('Exact direct message');await page.getByRole('button',{name:'Send',exact:true}).click();assert.deepEqual(await page.evaluate(()=>window.messages),['Exact direct message'])
 await page.evaluate(()=>window.reply.firstChild.data+=' continues streaming')
 assert(await page.evaluate(()=>window.reply===document.querySelector('#reply')&&window.box===document.querySelector('textarea')))
 await page.evaluate(()=>{
  document.documentElement.dataset.plannerLiveChat='true';document.querySelector('aside').setAttribute('data-planner-live-hidden','')
  const style=document.createElement('style');style.id='planner-live-chat-style';style.textContent='[data-planner-live-hidden]{display:none}';document.head.append(style)
  window.__plannerLiveSurface={stop(){delete document.documentElement.dataset.plannerLiveChat;document.querySelector('aside').removeAttribute('data-planner-live-hidden')}}
 })
 await page.evaluate(script);assert(await page.locator('aside').isVisible());assert.equal(await page.locator('#planner-live-chat-style').count(),0,'Legacy crop styles are removed')
 console.log('PASS: full unmodified provider page, header/sidebar/warning/menu visible, original controls and direct send preserved, streaming nodes intact, legacy hiding removed.')
}finally{await browser.close()}
