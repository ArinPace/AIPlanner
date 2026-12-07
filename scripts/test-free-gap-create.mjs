import {chromium} from 'playwright-core'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true})
try{
 const page=await browser.newPage({viewport:{width:1280,height:900},timezoneId:'America/New_York'})
 const start=new Date();start.setHours(8,0,0,0)
 const event=(id,h,end)=>({id,title:id,start:new Date(new Date(start).setHours(h)).toISOString(),end:new Date(new Date(start).setHours(end)).toISOString(),tagIds:['school'],allDay:false,recurrence:{frequency:'none',interval:1,until:null}})
 const events=[event('Before',8,9),event('After',12,13)];events[1].start=new Date(new Date(start).setHours(12,30)).toISOString()
 const fixture=fs.readFileSync('ios/AIPlanner/UITestFixture.js','utf8').replace('events:[],tags:',`events:${JSON.stringify(events)},tags:`).replaceAll('{"week":false,"month":false}','{"week":false,"month":false,"dayTimeMarkers":true}')
 await page.addInitScript({content:`globalThis.__plannerFixtureSignedIn=true;${fixture}`})
 await page.goto(process.env.PLANNER_TEST_URL||'http://127.0.0.1:5181')
 await page.locator('[data-sidebar-tag=school]').waitFor()
 assert.equal(await page.getByRole('checkbox',{name:'Show Free time events'}).count(),0)
 await page.getByRole('button',{name:'Day',exact:true}).click()
 const gap=page.locator('.mobile-week-day').filter({has:page.locator('.mobile-week-heading.is-today')}).locator('.free-time-block').filter({hasText:'3h30m'}).first()
 const block=await gap.count()?gap:page.locator('.free-time-block').filter({hasText:'3h30m'}).first()
 await block.scrollIntoViewIfNeeded();await page.mouse.move(1200,10)
 assert.equal(await block.locator('.free-gap-plus').isVisible(),false)
 await block.hover();assert(await block.locator('.free-gap-plus').isVisible())
 assert.notEqual(await block.evaluate(el=>getComputedStyle(el).borderTopColor),'rgba(0, 0, 0, 0)')
 await block.click()
 const dialog=page.getByRole('dialog',{name:'Calendar event',exact:true});await dialog.waitFor()
 assert.equal(await dialog.getByLabel('Start time',{exact:true}).inputValue(),'09:00')
 assert.equal(await dialog.getByLabel('End time',{exact:true}).inputValue(),'12:30')
 await dialog.getByRole('button',{name:'Close',exact:true}).click()
 for(const view of ['Week','Month']){
 await page.getByRole('button',{name:view,exact:true}).click()
 const free=page.locator('.free-time-block').filter({hasText:'3h30m'}).first();await free.scrollIntoViewIfNeeded();await free.click()
 await dialog.waitFor();assert.equal(await dialog.getByLabel('Start time',{exact:true}).inputValue(),'09:00');assert.equal(await dialog.getByLabel('End time',{exact:true}).inputValue(),'12:30')
 await dialog.getByRole('button',{name:'Close',exact:true}).click()
 }
 const labels=await page.evaluate(async()=>{
 const {default:React}=await import('/node_modules/.vite/deps/react.js'),ReactDOM=await import('/node_modules/.vite/deps/react-dom_client.js'),{FreeTimeBlock}=await import('/src/components/FreeTimeBlock.tsx')
 const host=document.createElement('div');document.body.append(host);const root=(ReactDOM.createRoot||ReactDOM.default.createRoot)(host),start=new Date()
 root.render(React.createElement('div',null,[29,30,210].map(minutes=>React.createElement(FreeTimeBlock,{key:minutes,item:{start,end:new Date(+start+minutes*60000)},onClick:()=>{}}))))
 await new Promise(resolve=>setTimeout(resolve,50));const values=[...host.querySelectorAll('.free-time-block')].map(el=>el.querySelector('.free-gap-duration')?.textContent||'');root.unmount();host.remove();return values
 })
 assert.deepEqual(labels,['','30m','3h30m'],'Only gaps of at least 30 minutes show a number')
 console.log('PASS: free-time tag hidden, centered duration, hover outline/plus, click opens event with gap start/end')
}finally{await browser.close()}
