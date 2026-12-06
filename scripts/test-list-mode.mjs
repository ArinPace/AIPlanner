import {chromium} from 'playwright-core'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true})
try {
 const page=await browser.newPage({viewport:{width:1000,height:900}})
 const fixture=fs.readFileSync('ios/AIPlanner/UITestFixture.js','utf8').replaceAll('{"week":false,"month":false}','{"week":false,"month":false,"dayTimeMarkers":true}')
 await page.addInitScript({content:`globalThis.__name=fn=>fn;globalThis.__plannerFixtureSignedIn=true;${fixture}`})
 await page.goto('http://127.0.0.1:5181')
 await page.getByRole('button',{name:'Settings',exact:true}).click()
 await page.locator('.settings-panel summary').filter({hasText:/^Display$/}).click()
 const display=page.locator('.settings-group').filter({has:page.locator('summary').filter({hasText:/^Display$/})}).first()
 assert.deepEqual(await display.locator('label > span').allTextContents(),['Dark mode','List mode','Zoom'])
 await page.getByRole('switch',{name:'List mode',exact:true}).check()
 await page.waitForFunction(()=>JSON.parse(localStorage.getItem('fixture-calendar-display')).dayTimeMarkers===false)
 await page.getByRole('button',{name:'Close settings',exact:true}).click()
 if(!(await page.getByRole('button',{name:'Week',exact:true}).isVisible()))await page.getByRole('button',{name:'Toggle sidebar',exact:true}).click()
 await page.getByRole('button',{name:'Week',exact:true}).click()
 await page.locator('.week-columns-view.is-list').waitFor()
 await page.reload();await page.getByRole('button',{name:'Week',exact:true}).click();await page.locator('.week-columns-view.is-list').waitFor()
 await page.getByRole('button',{name:'Day',exact:true}).click()
 assert.equal(await page.locator('.day-clock-layout').count(),0)
 await page.getByRole('button',{name:'Month',exact:true}).click()
 await page.locator('.month-view').waitFor()
 assert.equal(await page.locator('.month-view.is-duration-scaled').count(),0)
 console.log('Only three display controls; List mode persists across Day, Week, Month')
} finally {await browser.close()}
