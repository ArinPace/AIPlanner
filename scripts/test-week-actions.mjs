import {chromium} from 'playwright-core'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true})
try{
 const page=await browser.newPage({viewport:{width:1500,height:1000}})
 let fixture=fs.readFileSync('ios/AIPlanner/UITestFixture.js','utf8')
 fixture=fixture.replace('let calendar={revision:1,events:[],',`const task=(id,hour,minutes,extra={})=>{const start=new Date();start.setHours(hour,0,0,0);return {id,title:id,start:start.toISOString(),end:new Date(+start+minutes*60000).toISOString(),description:'',allDay:false,checklistLinks:[{noteId:'todo',itemId:id}],tagIds:['school'],recurrence:{frequency:'none',interval:1,until:null},...extra}};let calendar={revision:1,events:[task('Short task',10,5),task('Normal task',11,60),task('Study folder',13,90,{eventKind:'folder',checklistLinks:[]}),task('Folder child',13,90,{folderId:'Study folder'})],`)
 fixture=fixture.replace("else if(path==='/api/calendar'){",`else if(path==='/api/calendar/checklist-done'){const input=JSON.parse(options.body);window.doneInput=input;calendar={...calendar,revision:calendar.revision+1,events:calendar.events.map(e=>e.id===input.eventId?{...e,completedStarts:input.checked?[input.occurrenceStart]:[]}:e)};value={saved:true,revision:calendar.revision,progress:[]}}else if(path==='/api/calendar'){`)
 await page.addInitScript('localStorage.setItem("fixture-calendar-display",JSON.stringify({week:false,month:false,dayTimeMarkers:true}));window.__plannerFixtureSignedIn=true;'+fixture)
 await page.goto(process.env.PLANNER_TEST_URL||'http://127.0.0.1:5181')
 const normal=page.getByRole('button',{name:'Mark done: Normal task',exact:true}),short=page.getByRole('button',{name:'Mark done: Short task',exact:true})
 await normal.waitFor()
 const measure=async button=>button.evaluate(n=>{const a=n.getBoundingClientRect(),card=n.closest('.day-clock-card').getBoundingClientRect();return {width:a.width,height:a.height,cardHeight:card.height,top:a.top-card.top,bottom:a.bottom-card.bottom}})
 const small=await measure(short),large=await measure(normal)
 assert(small.height<large.height,'Short event has a smaller control');assert(small.top>=0&&small.bottom<=1,'Short control stays inside its event')
 await page.keyboard.press('Control+=');await page.waitForTimeout(300)
 const zoomed=await measure(normal);assert(zoomed.width>large.width,'Completion control grows with calendar zoom')
 const edit=page.getByRole('button',{name:'Edit folder Study folder',exact:true});await edit.scrollIntoViewIfNeeded()
 assert(await edit.evaluate(n=>{const a=n.getBoundingClientRect(),c=n.closest('.day-clock-card').getBoundingClientRect();return Math.abs(c.right-a.right)<6}),'Folder edit control sits on the right edge')
 await edit.click();await page.getByRole('dialog').waitFor();await page.keyboard.press('Escape')
 await short.scrollIntoViewIfNeeded();await short.click();await page.waitForFunction(()=>window.doneInput?.eventId==='Short task')
 await page.locator('.day-clock-history summary').filter({hasText:'Completed'}).first().click()
 await page.getByRole('button',{name:'Undo completion: Short task',exact:true}).click()
 await page.waitForFunction(()=>window.doneInput?.eventId==='Short task'&&window.doneInput.checked===false)
 console.log('PASS week completion persists, short controls fit, zoom scales controls, right-side folder editor opens')
}finally{await browser.close()}
