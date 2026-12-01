import {chromium} from 'playwright-core'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const source=fs.readFileSync('ios/AIPlanner/PlannerWebView.swift','utf8')
const snapshot=source.split('private var snapshotScript: String { """')[1].split('""" }')[0].replaceAll('\\\\','\\')
const keyboard=source.split('private static let relayKeyboardScript = #"""')[1].split('"""#')[0]
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true})
try{
 const page=await browser.newPage();await page.setContent('<textarea inputmode="text"></textarea><div contenteditable="true"></div>');await page.evaluate(keyboard)
 await page.evaluate(()=>{window.__plannerSetRelayKeyboardSuppressed(true);document.querySelector('textarea').focus()})
 assert.equal(await page.locator('textarea').getAttribute('inputmode'),'none');assert.equal(await page.evaluate(()=>document.activeElement.tagName),'BODY','Hidden provider cannot retain autofocus')
 await page.evaluate(()=>{window.__plannerRelayEditing=true;const box=document.querySelector('textarea');box.focus();box.value='Tool results';box.dispatchEvent(new InputEvent('input',{bubbles:true}));window.__plannerRelayEditing=false;box.blur()})
 assert.equal(await page.locator('textarea').inputValue(),'Tool results');assert.equal(await page.evaluate(()=>document.activeElement.tagName),'BODY')
 await page.evaluate(()=>{window.__plannerSetRelayKeyboardSuppressed(false);document.querySelector('textarea').focus()})
 assert.equal(await page.locator('textarea').getAttribute('inputmode'),'text');assert.equal(await page.evaluate(()=>document.activeElement.tagName),'TEXTAREA','Visible sign-in/session retains normal keyboard access')
 await page.setContent('<textarea></textarea><div data-turn-key="old"><div data-content-search-unit-key="old:user">Old request</div><div data-markdown-text-style="assistant-message">Old answer</div></div><div data-turn-key="current"><div data-content-search-unit-key="current:user">Current request</div><div data-chatgpt-selection-message-id="progress"><div data-markdown-text-style="assistant-message">Checking Albert.</div></div><div hidden><div data-markdown-text-style="assistant-message">Hidden internal panel</div></div><div data-local-conversation-final-assistant="true"><div data-chatgpt-selection-message-id="final"><div data-markdown-text-style="assistant-message">Access confirmed.</div></div></div><div data-talvt-turn-state="complete"></div></div>')
 const check=()=>page.evaluate(code=>{window.__plannerComposer=()=>document.querySelector('textarea');return eval(code)},snapshot)
 await page.evaluate(()=>window.__plannerPendingPrompt='Current request');let state=await check();assert.equal(state.text,'Access confirmed.');assert.deepEqual(state.messages,[{id:'progress',text:'Checking Albert.'},{id:'final',text:'Access confirmed.'}]);assert.equal(state.final,true)
 await page.evaluate(()=>window.__plannerPendingPrompt='Another request');state=await check();assert.equal(state.attributed,false);assert.deepEqual(state.messages,[],'Historical commentary is never attributed to the active request')
 console.log('PASS: hidden provider autofocus released, tool draft insertion retained, visible session keyboard restored, current-turn commentary and final captured separately')
}finally{await browser.close()}
