import {chromium} from 'playwright-core'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const name='note-links-'+process.pid+'.html',file=new URL('../'+name,import.meta.url)
const id='a1111111-1111-4111-8111-111111111111'
fs.writeFileSync(file,`<div id="root"></div><script type="module">import React from 'react';import {createRoot} from 'react-dom/client';import {NoteEditor} from '/src/components/NoteEditor.tsx';import '/src/index.css';window.opened=[];window.open=(url)=>{window.opened.push(url)};createRoot(document.getElementById('root')).render(React.createElement(NoteEditor,{value:'[Website](https://example.com/course)\\n\\n[Slide pack](#planner-chat-file/${id})\\n\\nOrdinary editable text',onChange:()=>window.changed=true,onDelete:()=>{},onShare:()=>{},onPin:()=>{},pinned:false}));</script>`)
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true})
try{for(const mobile of [false,true]){
 const page=await browser.newPage({viewport:{width:mobile?390:1280,height:844},hasTouch:mobile,isMobile:mobile})
 let downloaded=false;await page.route('**/api/subscription-chat**',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({url:'https://fixture.test/slide.zip',name:'Slides.zip'})}))
 await page.route('https://fixture.test/slide.zip',route=>{downloaded=true;return route.fulfill({status:200,contentType:'application/zip',body:Buffer.from('PK fixture')})})
 await page.goto('http://127.0.0.1:5181/'+name)
 const web=page.locator('.apple-note-document a').filter({hasText:'Website'});await web.waitFor();if(mobile)await web.tap();else await web.click()
 assert.deepEqual(await page.evaluate(()=>window.opened),['https://example.com/course'])
 const pack=page.locator('.apple-note-document a').filter({hasText:'Slide pack'});if(mobile)await pack.tap();else await pack.click()
 await page.getByRole('dialog',{name:'Slides.zip'}).waitFor();assert(downloaded,'Saved attachment loads from cloud storage')
 await page.getByRole('button',{name:'Close file preview'}).click();await page.locator('.apple-note-document').click();await page.keyboard.press('End');await page.keyboard.type(' appended');assert(await page.evaluate(()=>window.changed),'Editor remains editable')
 assert(!page.url().includes('planner-chat-file'),'Internal links do not navigate the app');console.log(mobile?'phone':'laptop','external link, saved file preview, and editing passed');await page.close()
}}finally{await browser.close();fs.unlinkSync(file)}
