import {chromium} from 'playwright-core'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const source=fs.readFileSync('ios/AIPlanner/PlannerWebView.swift','utf8')
const keyboard=source.split('private static let relayKeyboardScript = #"""')[1].split('"""#')[0]
const reader=source.split('// BEGIN_CHAT_COMPOSER_READER')[1].split('#"""\n')[1].split('"""#')[0]
const start=source.indexOf('const inProject=()=>'),send=source.slice(start,source.indexOf('"""',start)).replaceAll('\\\\','\\')
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true})
try{for(const element of ['<textarea id="prompt-textarea"></textarea>','<div id="prompt-textarea" contenteditable="true"><p><br></p></div>']){
 const page=await browser.newPage();await page.setContent('<form>'+element+'<button type="submit">Send</button></form>');await page.evaluate(reader);await page.evaluate(keyboard);await page.evaluate(()=>{window.__plannerSetRelayKeyboardSuppressed(true);window.sent=[];document.querySelector('form').onsubmit=event=>{event.preventDefault();const box=window.__plannerComposer();window.sent.push(window.__plannerComposerText(box));if(box.tagName==='TEXTAREA')box.value='';else box.replaceChildren()}})
 const prompt='Connect Slack — café 東京\n\nUse the private sign-in form.\n    Keep  both spaces.\nDo not send messages.'
 assert.equal(await page.evaluate(async({code,text})=>{const run=Object.getPrototypeOf(async function(){}).constructor;return await new run('text','clearTestDraft','projectPath',code)(text,false,'')},{code:send,text:prompt}).catch(async error=>{console.log(element,await page.evaluate(()=>({draft:window.__plannerComposerText(window.__plannerComposer()),html:window.__plannerComposer().innerHTML,active:document.activeElement.tagName,editing:window.__plannerRelayEditing})));throw error}),true)
 assert.deepEqual(await page.evaluate(()=>window.sent.map(text=>text.replaceAll(String.fromCharCode(160),' '))),[prompt]);assert.equal(await page.evaluate(()=>document.activeElement.tagName),'BODY','Hidden provider releases focus after inserting the complete draft');await page.evaluate(()=>{const box=window.__plannerComposer();if(box.tagName==='TEXTAREA')box.value='Protected manual draft';else box.textContent='Protected manual draft'});await assert.rejects(()=>page.evaluate(async({code,text})=>{const run=Object.getPrototypeOf(async function(){}).constructor;return await new run('text','clearTestDraft','projectPath',code)(text,false,'')},{code:send,text:prompt}),/unsent draft/);assert.equal(await page.evaluate(()=>window.sent.length),1,'An existing manual draft cannot be overwritten or sent');await page.close()
 }console.log('PASS: actual native send script submits multiline Slack setup exactly once with keyboard suppression on, for textarea and contenteditable composers')
}finally{await browser.close()}
