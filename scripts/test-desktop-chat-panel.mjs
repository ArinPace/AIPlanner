import {chromium} from 'playwright-core'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true})
try{
 const page=await browser.newPage({viewport:{width:1280,height:900}})
 await page.addInitScript({content:'globalThis.__plannerFixtureSignedIn=true;'+fs.readFileSync('ios/AIPlanner/UITestFixture.js','utf8')})
 await page.goto(process.env.PLANNER_TEST_URL||'http://127.0.0.1:5181')
 const chat=page.getByRole('button',{name:'Open Main Chat',exact:true});await chat.waitFor()
 const launcher=await chat.boundingBox();assert(launcher.y<70&&launcher.x>1150,'Desktop chat is in the top right')
 const controls=['.menu-btn','.create-btn','.desktop-header-action:not(.desktop-files)','.desktop-files','.calendar-date-navigation .today-btn','.calendar-date-navigation [aria-label=Previous]','.calendar-date-navigation [aria-label=Next]']
 let previous=-1
 for(const selector of controls){const bounds=await page.locator('.app-header '+selector).boundingBox();assert(bounds&&bounds.x>previous,'Header follows menu, create, To-do, Files, date, previous, next');previous=bounds.x}
 assert(previous<650,'Navigation is aligned to the left')
 assert.equal(await page.locator('.sidebar-create').isVisible(),false,'Sidebar no longer duplicates the create button')
 const switcher=await page.locator('.sidebar-view-switch').boundingBox(),sidebar=await page.locator('.sidebar').boundingBox();assert(switcher.width>=sidebar.width-34,'View selector fills the sidebar control row')
 await page.getByRole('button',{name:'Files',exact:true}).click();await page.getByRole('button',{name:'Back to Calendar',exact:true}).click()
 await chat.click();const panel=page.getByRole('dialog',{name:'Main Chat',exact:true});await panel.waitFor()
 assert.equal(await panel.evaluate(el=>el.matches(':modal')),false,'Desktop chat is a nonmodal panel')
 const rect=await panel.boundingBox(),calendar=await page.locator('.app-body').boundingBox()
 assert(Math.abs(rect.x+rect.width-1280)<1&&rect.y===70&&rect.y+rect.height===900,'Panel docks to the full right edge below the header')
 assert(calendar.x+calendar.width<=rect.x+1,'Calendar resizes beside the panel')
 await page.getByRole('button',{name:'Close Main Chat',exact:true}).click();await panel.waitFor({state:'hidden'})
 for(const view of ['Month','Year']){await page.getByRole('button',{name:view,exact:true}).click();assert.equal(await page.locator('.header-center').isVisible(),false,'No duplicate period/timezone heading in '+view)}
 await page.getByRole('button',{name:'Week',exact:true}).click()
 await page.getByRole('button',{name:'To-do',exact:true}).click();await page.locator('.checklist-sheet[open]').waitFor()
 assert(await page.locator('.bottom-workspace-nav').evaluate(el=>el.inert),'To-do and More cannot be clicked or focused')
 assert(await page.locator('.app-header').evaluate(el=>el.inert),'Header controls are inactive behind To-do')
 assert(await chat.isDisabled(),'Chat launcher is inactive behind To-do')
 const point=await page.locator('.desktop-files').boundingBox()
 assert(await page.evaluate(({x,y,width,height})=>document.elementFromPoint(x+width/2,y+height/2)?.classList.contains('desktop-checklist-backdrop'),point),'Backdrop covers the navigation icons')
 await page.keyboard.press('Escape');await page.locator('.checklist-sheet[open]').waitFor({state:'hidden'})
 assert.equal(await page.locator('.bottom-workspace-nav').evaluate(el=>el.inert),false)
 await page.setViewportSize({width:390,height:844});const mobile=await chat.boundingBox();assert(mobile.y>650,'Phone chat keeps its bottom launcher')
 await chat.click();await panel.waitFor();assert(await panel.evaluate(el=>el.matches(':modal')),'Phone chat remains a modal sheet')
 console.log('PASS: desktop header chat, docked nonmodal panel, responsive calendar, inert To-do background, restored controls, mobile sheet retained')
}finally{await browser.close()}
