import {chromium} from 'playwright-core'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const source=fs.readFileSync('ios/AIPlanner/PlannerWebView.swift','utf8')
const script=source.split('private static let liveChatScript = #"""')[1].split('"""#')[0]
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true})
try{
 const page=await browser.newPage({viewport:{width:380,height:700}})
 await page.route('https://chatgpt.com/**',route=>route.fulfill({contentType:'text/html',body:'<html><body></body></html>'}));await page.goto('https://chatgpt.com/c/credential-fit-fixture')
 await page.setContent('<style>*{box-sizing:border-box}body{margin:0}aside,header,#warning{height:20px}#host{width:calc(100% - 40px);margin:20px;display:flex;justify-content:center}form{width:auto}form>div{width:var(--browser-auth-card-width,512px);max-width:100%;padding:16px;border:1px solid}label,input{display:block;width:100%;min-width:0}input,button{height:40px}#actions{display:flex;justify-content:flex-end;gap:8px}</style><aside>Navigation</aside><header>Original header</header><p id="warning">Original AI warning</p><div id="host"><form><div class="credential browser-auth-card-width"><p>Sign in to example.invalid</p><label>Username<input id="username" autocomplete="off"></label><label>Password<input id="password" type="password" autocomplete="off"></label><div id="actions"><button type="button">Not now</button><button type="submit">Sign in</button></div></div></form></div>')
 await page.evaluate(()=>{window.originalForm=document.querySelector('form');window.originalPassword=document.querySelector('#password');window.submissions=0;window.originalForm.onsubmit=e=>{e.preventDefault();window.submissions++}})
 assert((await page.locator('form').boundingBox()).width>380,'Fixture reproduces the provider intrinsic-width overflow')
 await page.evaluate(script);await page.locator('#username').fill('fixture-only');await page.locator('#password').fill('dummy-fixture-only')
 for(const size of [{width:320,height:700},{width:600,height:460},{width:380,height:250},{width:480,height:800}]){
  await page.setViewportSize(size)
  const form=await page.locator('form').boundingBox();assert(form.x>=0&&form.x+form.width<=size.width,'Credential card fits after viewport resize')
  const password=await page.locator('#password').boundingBox();assert(password.x>=0&&password.x+password.width<=size.width,'Password field is fully within viewport')
  await page.getByRole('button',{name:'Sign in',exact:true}).scrollIntoViewIfNeeded();const submit=await page.getByRole('button',{name:'Sign in',exact:true}).boundingBox();assert(submit.x>=0&&submit.x+submit.width<=size.width&&submit.y>=0&&submit.y+submit.height<=size.height,'Submit remains reachable in a short viewport')
  assert.equal(await page.locator('#password').inputValue(),'dummy-fixture-only','Resize does not replace or clear the original field')
 }
 for(const selector of ['aside','header','#warning'])assert(await page.locator(selector).isVisible(),'The rest of ChatGPT remains visible')
 await page.getByRole('button',{name:'Sign in',exact:true}).click();assert.equal(await page.evaluate(()=>window.submissions),1)
 assert(await page.evaluate(()=>window.originalForm===document.querySelector('form')&&window.originalPassword===document.querySelector('#password')))
 console.log('PASS: actual credential-card width pattern fits 320–600px, short viewport actions reachable, original fields/values/submit handlers preserved, no chat hiding.')
}finally{await browser.close()}
