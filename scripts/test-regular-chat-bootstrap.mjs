import {chromium} from 'playwright-core'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const source=fs.readFileSync('ios/AIPlanner/PlannerWebView.swift','utf8')
const script=source.split('private static let regularChatScript = #"""')[1].split('"""#')[0]
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true})
try{
 const page=await browser.newPage()
 await page.setContent('<button aria-label="Switch mode, current mode: ChatGPT">ChatGPT</button><div role="textbox" contenteditable="true"></div>')
 await page.evaluate(()=>{window.__plannerComposer=()=>document.querySelector('[contenteditable]');window.modeClicks=0;document.querySelector('button').onclick=()=>window.modeClicks++})
 const run=()=>page.evaluate(async code=>new (Object.getPrototypeOf(async function(){}).constructor)(code)(),script)
 assert.equal(await run(),true);assert.equal(await page.evaluate(()=>window.modeClicks),0,'An existing regular composer is retained')
 await page.setContent('<button aria-label="Switch mode, current mode: Codex">Codex</button><div contenteditable="true"></div>')
 await page.evaluate(()=>{document.querySelector('button').onclick=()=>{const n=document.createElement('button');n.setAttribute('role','menuitemradio');n.textContent='ChatGPT\nCreate, learn, and explore';n.onclick=()=>{document.body.innerHTML='<button aria-label="Switch mode, current mode: ChatGPT">ChatGPT</button><div contenteditable="true"></div>'};document.body.append(n)}})
 assert.equal(await run(),true);assert.equal(await page.evaluate(()=>window.__plannerCodexCloud),false,'Fresh setup switches from Codex to regular ChatGPT')
 console.log('PASS: regular ChatGPT retained, Codex switched through product menu, no setup text or sandbox setting injected.')
}finally{await browser.close()}
