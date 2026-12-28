import {chromium} from 'playwright-core'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const swift=fs.readFileSync('ios/AIPlanner/PlannerWebView.swift','utf8')
const composer=swift.split('// BEGIN_CHAT_COMPOSER_READER')[1].split('#"""\n')[1].split('"""#')[0]
const surface=swift.split('// BEGIN_SITE_SIGNIN_SURFACE')[1].split('#"""')[1].split('"""#')[0]
const handoff=swift.split('// BEGIN_SITE_SIGNIN_HANDOFF')[1].split('#"""')[1].split('"""#')[0]
const browser=await chromium.launch({headless:true,executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'})
try{
 const page=await browser.newPage({viewport:{width:390,height:844}})
 const card='<section id="approval"><div>Browser</div><div>Allow ChatGPT to access <a href="https://brightspace.nyu.edu">https://brightspace.nyu.edu</a>?</div><button>Allow for all sites</button><button>Deny</button><button id="once">Allow once</button></section>'
 await page.setContent('<header id="chrome">ChatGPT</header><article data-turn-key="current"><div data-talvt-turn-state="complete"><div data-message-author-role="assistant">I will open Brightspace.</div>'+card+'</div></article><textarea id="prompt-textarea"></textarea>')
 await page.evaluate(composer)
 await page.evaluate(()=>{window.approvals=0;window.originalButton=document.querySelector('#once');window.originalButton.onclick=()=>{window.approvals++;document.querySelector('#approval').remove()}})
 const pending=await page.evaluate(()=>window.__plannerSignInState())
 assert.equal(pending.approval,true);assert.equal(pending.interaction,true);assert.equal(pending.credentialRequired,false)
 assert.equal(await page.evaluate(()=>window.approvals),0,'Detection never approves access')
 await page.evaluate(()=>{const button=document.createElement('button');button.textContent='Open cloud browser';document.querySelector('#approval').append(button)})
 assert.equal((await page.evaluate(handoff)).kind,'approval','Pending consent must not be dismissed by a cloud-browser handoff')
 const shown=await page.evaluate(surface);assert.equal(shown.found,true);assert.equal(shown.domain,'brightspace.nyu.edu')
 for(const name of ['Allow once','Allow for all sites','Deny'])assert(await page.getByRole('button',{name,exact:true}).isVisible())
 assert(await page.evaluate(()=>document.querySelector('#once')===window.originalButton),'Keep ChatGPT original consent controls')
 // A dropdown and its confirmation are portaled outside the approval card.
 await page.evaluate(()=>{
  const arrow=document.createElement('button');arrow.textContent='More approval options';arrow.onclick=()=>{
   const menu=document.createElement('div');menu.setAttribute('role','menu');menu.id='permission-menu'
   const item=document.createElement('button');item.textContent='Always allow this site';item.onclick=()=>{
    window.approvals++;menu.remove();document.querySelectorAll('#approval button').forEach(button=>button.disabled=true)
    document.querySelector('#approval').append('Access allowed')
   };menu.append(item);document.body.append(menu)
  };document.querySelector('#approval').append(arrow)
 })
 await page.getByRole('button',{name:'More approval options',exact:true}).click()
 await page.evaluate(surface)
 assert(await page.getByRole('menu').isVisible(),'Polling must not hide the original dropdown portal')
 assert(await page.getByRole('button',{name:'Always allow this site',exact:true}).isVisible())
 await page.getByRole('button',{name:'Always allow this site',exact:true}).click()
 assert.equal(await page.evaluate(()=>window.approvals),1,'User choice reaches the original provider handler')
 assert.equal(await page.evaluate(()=>window.__plannerSignInState().approval),false,'Resolved disabled approval controls must not reopen')
 await page.evaluate(surface)
 assert.equal(await page.evaluate(()=>document.documentElement.hasAttribute('data-planner-site-signin')),false,'Permission flow stays in original page layout')
 // A fresh permission card still requires a new explicit user choice.
 await page.setContent('<article data-turn-key="fresh">'+card+'</article><textarea id="prompt-textarea"></textarea>')
 await page.evaluate(()=>{document.querySelector('#once').onclick=()=>{window.approvals++;document.querySelector('#approval').remove()}})
 await page.evaluate(surface)
 assert.equal(await page.evaluate(()=>window.approvals),1,'Presentation never selects consent on the user’s behalf')
 await page.getByRole('button',{name:'Allow once',exact:true}).click()
 assert.equal(await page.evaluate(()=>window.approvals),2)
 await page.evaluate(()=>window.__plannerSiteSignIn?.restore())
 await page.setContent('<article data-turn-key="old"><div data-talvt-turn-state="complete"><div data-message-author-role="assistant">Old response</div>'+card+'</div></article><article data-turn-key="new"><div data-message-author-role="user">A newer request</div></article><textarea id="prompt-textarea"></textarea>')
 assert.equal(await page.evaluate(()=>window.__plannerSignInState().approval),false,'Old transcript approvals must not reopen')
 console.log('PASS inline browser permission detected, original choices presented without auto-approval, stale cards ignored')
}finally{await browser.close()}
