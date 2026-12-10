import test from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'
import {teamsSignedInPage,teamsLanding} from './teams-status.mjs'
test('personal and work Teams use app controls; icon-only navigation and message text do not affect sign-in',async()=>{
 const browser=await chromium.launch({executablePath:process.env.PLANNER_TEST_CHROME||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true})
 try{
  const page=await browser.newPage();let html=''
  await page.route('https://**/*',r=>r.fulfill({contentType:'text/html',body:html}))
  const check=async(url,body)=>{html=body;await page.goto(url);return teamsSignedInPage(page)}
  const personal='<button aria-label="Chat"></button><h2>Chat</h2><div role="textbox" contenteditable="true" aria-label="Type a message"></div><p>Download Teams. Please sign in to another service.</p>'
  for(const host of ['teams.live.com','teams.cloud.microsoft','teams.microsoft.com'])assert.equal(await check('https://'+host+'/v2/',personal),true)
  assert.equal(await check('https://teams.live.com/v2/','<button aria-label="Chat"></button><div role="tree" aria-label="Chats">Chats</div><input role="combobox" aria-label="Search"><div role="progressbar">Setting up</div>'),true)
  assert.equal(await check('https://teams.cloud.microsoft/v2/','<button aria-label="Chat"></button><input role="searchbox"><button data-tid="me-control-avatar-trigger">Account</button>'),true)
  assert.equal(await check('https://teams.live.com/v2/','<h1>Microsoft Teams</h1><p>Chat Calendar Activity</p><button>Sign in</button>'),false)
  assert.equal(await check('https://teams.live.com/v2/',personal+'<input type="password">'),false)
  assert.equal(await check('https://teams.live.com.evil.test/v2/',personal),false)
  assert.equal(await check('https://teams.live.com/login',personal),false)
 }finally{await browser.close()}
})

test('Teams landing preserves personal/work app choice without query/session data',()=>{
 assert.equal(teamsLanding('https://teams.live.com/v2/?session=private#chat'),'https://teams.live.com/v2/')
 for(const href of ['https://teams.live.com.evil.test/v2/','https://user:pass@teams.live.com/v2/','https://teams.live.com/login','http://teams.live.com/v2/'])assert.equal(teamsLanding(href),null)
})
