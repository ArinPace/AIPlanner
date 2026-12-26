import {chromium} from 'playwright-core'
import {writeFile,rm} from 'node:fs/promises'
import assert from 'node:assert/strict'
const file='recurring-calendar-'+process.pid+'.html'
let browser
try{
 await writeFile(file,`<div id="root"></div><script type="module">
import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import {WeekColumnsView} from '/src/components/WeekColumnsView.tsx';import {expandEvents} from '/src/lib/recurrence.ts';import {PlannerDate} from '/src/lib/timezone.ts';import '/src/index.css';
const now=new PlannerDate();now.setHours(12,0,0,0);const start=new Date(now.getTime()+3600000),end=new Date(start.getTime()+3600000),tomorrow=new Date(start.getTime()+86400000);
const fixture={id:'repeat',title:'Recurring browser test',description:'',allDay:false,start:start.toISOString(),end:end.toISOString(),tagIds:[],recurrence:{frequency:'daily',interval:1,until:null},checklistLinks:[{noteId:'todo',itemId:'11111111-1111-4111-8111-111111111111'}]};
window.syncCalls=[];function App(){const [events,setEvents]=useState([fixture]);return React.createElement(WeekColumnsView,{cursor:now,occurrences:expandEvents(events,now,new Date(tomorrow.getTime()+3600000)),tags:[],zoom:1,timeScale:false,showFreeTime:true,active:true,onEventClick:()=>{},onDayOpen:()=>{},onEventDone:async(event,start)=>{window.syncCalls.push(start.getTime());setEvents(old=>old.map(value=>value.id===event.id?{...value,completedStarts:[start.toISOString()]}:value));return 'Occurrence saved and linked pages synced.'}})}
createRoot(document.getElementById('root')).render(React.createElement(App));</script>`)
 browser=await chromium.launch({headless:true,executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'})
 const page=await browser.newPage({viewport:{width:1200,height:900}}),errors=[];page.on('pageerror',error=>errors.push(error.message));page.setDefaultTimeout(10000)
 await page.goto((process.env.PLANNER_TEST_ORIGIN||'http://127.0.0.1:5176')+'/'+file)
 const buttons=page.getByRole('button',{name:'Mark done: Recurring browser test',exact:true});await buttons.first().waitFor();assert.equal(await buttons.count(),2)
 await buttons.first().click();await page.waitForFunction(()=>window.syncCalls.length===1)
 assert.equal(await buttons.count(),1,'Only clicked occurrence disappears; tomorrow keeps its Done control')
 await page.setViewportSize({width:390,height:844});assert.equal(await buttons.count(),1);assert.deepEqual(errors,[])
 console.log('PASS: recurring calendar Done controls render on desktop and phone and affect only the clicked date')
}finally{if(browser)await browser.close();await rm(file,{force:true})}
