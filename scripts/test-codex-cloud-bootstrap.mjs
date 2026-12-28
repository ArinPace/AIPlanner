import {chromium} from 'playwright-core'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const source=fs.readFileSync('ios/AIPlanner/PlannerWebView.swift','utf8')
const bootstrap=source.split('private static let codexCloudScript = #"""')[1].split('"""#')[0]
const snapshot=source.split('private var snapshotScript: String { """')[1].split('""" }')[0].replaceAll('\\\\','\\')
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true})
try{
 const page=await browser.newPage();await page.route('https://chatgpt.com/**',r=>r.fulfill({body:'<html></html>',contentType:'text/html'}));await page.goto('https://chatgpt.com/')
 const prepare=()=>page.evaluate(async code=>await new (Object.getPrototypeOf(async function(){}).constructor)('fresh',code)(true),bootstrap)
 await page.setContent('<button aria-label="Switch mode, current mode: Codex" aria-haspopup="menu">Codex</button><textarea></textarea><button aria-label="Location"><svg><use href="icons.svg#codex-icon-cloud-bottom-dash-light-16"/></svg>Cloud</button>')
 assert.deepEqual(await prepare(),{codex:true,cloud:true},'Actual product accessible label and textarea composer are recognized')
 await page.setContent('<button data-sidebar-destination="builtin:codex" data-selected>Codex</button><div data-codex-composer="true" contenteditable="true"></div><button aria-label="Location"><svg><use href="icons.svg#codex-icon-cloud-bottom-dash-light-16"/></svg>Default environment</button>')
 assert.deepEqual(await prepare(),{codex:true,cloud:true})
 await page.setContent('<div data-codex-composer="true" contenteditable="true"></div><button aria-label="Location"><svg><use href="icons.svg#codex-icon-cloud-bottom-dash-light-16"/></svg>Cloud</button><button aria-label="Show sidebar">Menu</button>')
 await page.evaluate(()=>{window.__sidebarOpened=false;document.querySelector('[aria-label="Show sidebar"]').onclick=()=>{window.__sidebarOpened=true}})
 assert.deepEqual(await prepare(),{codex:true,cloud:true});assert.equal(await page.evaluate(()=>window.__sidebarOpened),false,'A mounted Codex composer keeps the current conversation when mobile sidebar is hidden')
 await page.setContent('<button aria-label="Show sidebar">Menu</button><div contenteditable="true" role="textbox">Work</div>')
 await page.evaluate(()=>{document.querySelector('button').onclick=()=>{const n=document.createElement('button');n.dataset.sidebarDestination='builtin:codex';n.textContent='Codex\nBuild, debug, and ship';n.setAttribute('role','menuitemradio');n.onclick=()=>{document.body.innerHTML='<button data-sidebar-destination="builtin:codex" data-selected>Codex</button><div data-codex-composer="true" contenteditable="true"></div><button aria-label="Location"><svg><use href="icons.svg#codex-icon-cloud-bottom-dash-light-16"/></svg>Cloud</button>'};document.body.append(n)}})
 assert.deepEqual(await prepare(),{codex:true,cloud:true},'Mobile Work home opens the sidebar before selecting Codex')
 await page.setContent('<nav id="destinations"></nav>')
 await page.evaluate(()=>setTimeout(()=>{
  const link=document.createElement('a');link.href='/codex';link.textContent='Codex';link.onclick=e=>{e.preventDefault();document.body.innerHTML='<div data-codex-composer="true" contenteditable="true"></div><button aria-label="Location"><svg><use href="icons.svg#codex-icon-cloud-bottom-dash-light-16"/></svg>Cloud</button>'};document.querySelector('nav').append(link)
 },250))
 assert.deepEqual(await prepare(),{codex:true,cloud:true},'Delayed desktop Codex links are discovered without using Work')
 await page.setContent('<button aria-label="Switch mode, current mode: ChatGPT" aria-haspopup="menu">ChatGPT</button>')
 await page.evaluate(()=>{document.querySelector('button').onclick=()=>{const n=document.createElement('button');n.textContent='Codex\nBuild, debug, and ship';n.setAttribute('role','menuitemradio');n.onclick=()=>{document.body.innerHTML='<div data-codex-composer="true" contenteditable="true"></div><button aria-label="Location"><svg><use href="icons.svg#codex-icon-cloud-bottom-dash-light-16"/></svg>Cloud</button>'};document.body.append(n)}})
 assert.deepEqual(await prepare(),{codex:true,cloud:true},'Codex inside the ChatGPT product switcher opens before sending')
 await page.setContent('<div contenteditable="true" role="textbox">Ordinary Work chat</div>')
 await assert.rejects(prepare(),/product switcher is unavailable/)
 await page.goto('https://chatgpt.com/local/11111111-1111-4111-8111-111111111111')
 await page.setContent('<div data-codex-composer="true" contenteditable="true"></div><button data-unused="true">ChatGPT</button>')
 assert.deepEqual(await page.evaluate(async code=>await new (Object.getPrototypeOf(async function(){}).constructor)('fresh',code)(false),bootstrap),{codex:true,cloud:null},'Saved Codex URLs bypass all setup navigation')
 const receipt='[Planner relay receipt: 22222222-2222-4222-8222-222222222222]'
 await page.setContent(`<textarea></textarea><div data-turn-key="current"><div data-markdown-text-tone="user-message">${receipt}</div><div data-local-conversation-final-assistant="true"><div data-response-annotation-target="codex-answer" data-final-response="true"><div data-markdown-text-style="assistant-message">Cloud response</div><button aria-label="Read aloud"></button></div></div></div>`)
 const check=()=>page.evaluate(({code,receipt})=>{window.__plannerComposer=()=>document.querySelector('textarea');window.__plannerPendingPrompt=receipt;return eval(code)},{code:snapshot,receipt})
 let state=await check();assert(state.final);assert(state.attributed);assert.equal(state.replyKey,'codex-answer');assert.equal(state.text,'Cloud response')
 await page.locator('[data-final-response]').evaluate(n=>n.removeAttribute('data-final-response'));assert.equal((await check()).final,false,'Intermediate Codex output cannot finish the relay')
 await page.setContent(`<textarea></textarea><div data-markdown-text-tone="user-message">${receipt}</div><button>Choose another model</button>`)
 const failed=await check();assert.equal(failed.historyCount,1,'A submitted turn counts as loaded history even without a reply');assert.match(failed.providerError,/selected model is unavailable/)
 await page.setContent(`<textarea></textarea><div data-markdown-text-tone="user-message">Old turn</div><button>Choose another model</button><div data-markdown-text-tone="user-message">${receipt}</div>`)
 assert.equal((await check()).providerError,null,'An old model error before the latest user turn cannot fail the new request')
 console.log('PASS: dedicated Codex composer and Cloud location required; Work rejected; Codex completion and receipt attribution verified.')
}finally{await browser.close()}
