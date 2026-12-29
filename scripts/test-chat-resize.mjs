import {chromium} from 'playwright-core'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true})
try{
 const page=await browser.newPage({viewport:{width:1280,height:900}})
 await page.addInitScript({content:'globalThis.__plannerFixtureSignedIn=true;'+fs.readFileSync('ios/AIPlanner/UITestFixture.js','utf8')})
 await page.goto('http://127.0.0.1:5181')
 const launcher=page.getByRole('button',{name:'Open Main Chat',exact:true});await launcher.click()
 const panel=page.getByRole('dialog',{name:'Main Chat',exact:true}),divider=page.getByRole('separator',{name:'Resize chat width'})
 await divider.waitFor();const initial=await panel.boundingBox(),handle=await divider.boundingBox()
 assert(handle.x+handle.width<=initial.x+1,'Divider is outside native chat overlay')
 await page.mouse.move(handle.x+handle.width/2,handle.y+120);await page.mouse.down();await page.mouse.move(handle.x-300,handle.y+120,{steps:12});await page.mouse.up()
 const wide=await panel.boundingBox();assert(wide.width>initial.width+290,'Dragging left gives the chat substantially more space')
 const calendar=await page.locator('.app-body').boundingBox();assert(calendar.x+calendar.width<=wide.x+1,'Calendar follows the resized panel')
 await launcher.click();await launcher.click();assert(Math.abs((await panel.boundingBox()).width-wide.width)<1,'Closing and reopening retains width')
 await page.reload();await launcher.click();await divider.waitFor();assert(Math.abs((await panel.boundingBox()).width-wide.width)<1,'Page reload retains preferred width')
 await divider.focus();await page.keyboard.press('End');assert((await panel.boundingBox()).width>=1159,'Keyboard can expand to almost the entire window')
 await page.setViewportSize({width:900,height:700});await page.waitForTimeout(100);assert((await panel.boundingBox()).width<=780,'Resizing the app clamps chat to available screen width')
 await divider.focus();await page.keyboard.press('Home');assert.equal(Math.round((await panel.boundingBox()).width),280,'Keyboard can restore minimum width')
 await divider.dblclick();assert((await panel.boundingBox()).width>=764,'Double-click expands the chat')
 await page.setViewportSize({width:390,height:844});await page.waitForTimeout(100);assert.equal(await divider.count(),0,'Phone sheet has no desktop divider');assert(Math.abs((await panel.boundingBox()).width-390)<1,'Phone sheet remains full width')
 console.log('PASS: drag width, calendar reflow, persistence, keyboard limits, double-click expansion, viewport clamping, native-safe divider placement, phone layout preserved')
}finally{await browser.close()}
