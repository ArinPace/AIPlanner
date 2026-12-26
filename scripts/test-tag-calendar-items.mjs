import {build} from 'vite'
import {chromium} from 'playwright-core'
import {mkdtemp,writeFile,rm,symlink} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'

const directory=await mkdtemp(path.join(tmpdir(),'flow-tag-ui-')),file='tag-calendar-items-'+process.pid+'.html'
let browser,page
const errors=[]
try{
 await build({configFile:false,publicDir:false,logLevel:'error',build:{ssr:true,target:'node22',outDir:directory,emptyOutDir:false,rollupOptions:{input:'server/tag-calendar-items.ts',output:{entryFileNames:'population.mjs'}}}})
 await symlink(process.cwd()+'/node_modules',path.join(directory,'node_modules'))
 const {populateTagCalendarItems}=await import(pathToFileURL(path.join(directory,'population.mjs')).href)
 const now=Date.now(),next=now+3600000,tag={id:'11111111-1111-4111-8111-111111111111',name:'Tests',color:'#123456'}
 const event=(id,title,start,extra={})=>({id,title,start:new Date(start).toISOString(),end:new Date(start+1800000).toISOString(),description:'',allDay:false,tagIds:[tag.id],recurrence:{frequency:'none',interval:1,until:null},...extra})
 const calendar={events:[event('repeat','Daily practice',next-86400000,{recurrence:{frequency:'daily',interval:1,until:null}}),event('duplicate','daily practice',next+2*86400000),event('exam','Earlier exam',now-5*86400000),event('done','Finished event',next,{completedStarts:[new Date(next).toISOString()]})],tags:[tag],hiddenTagIds:[]}
 const original={id:'page',name:'Tests',format:'note',folderId:null,tags:['planner:checklist-page','tag:'+tag.id],content:'',updatedAt:new Date(now).toISOString(),richTextSource:'',richText:JSON.stringify({type:'doc',content:[{type:'taskList',content:[{type:'taskItem',attrs:{checked:false,entryDraft:true},content:[{type:'paragraph'}]}]}]})}
 const result=populateTagCalendarItems(calendar,[original],new Date(now).toISOString())
 assert.equal(result.notes[0].calendarItems.length,2)
 await writeFile(file,`<div id="root"></div><script type="module">
import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import {NotesWorkspace} from '/src/components/NotesWorkspace.tsx';import '/src/index.css';
const fixture=${JSON.stringify(result)};
function App(){const [note,setNote]=useState(fixture.notes[0]);return React.createElement(NotesWorkspace,{standalone:true,active:true,checklistTitle:'Tests',state:{folders:[],files:[note]},draft:note,calendarEvents:fixture.calendar.events,busy:false,error:'',dirty:false,notice:'',onChange:setNote,onSearch:()=>{},onNew:()=>{},onDelete:()=>{},onSave:()=>{},onMove:()=>{}})}
createRoot(document.getElementById('root')).render(React.createElement(App));</script>`)
 browser=await chromium.launch({headless:true,executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'})
 page=await browser.newPage({viewport:{width:1200,height:900}})
 page.on('pageerror',error=>errors.push(error.message));page.setDefaultTimeout(10000)
 await page.route('**/api/**',route=>route.fulfill({json:{}}))
 await page.goto((process.env.PLANNER_TEST_ORIGIN||'http://127.0.0.1:5176')+'/'+file)
 const repeated=page.getByRole('checkbox',{name:'Task item checkbox for Daily practice',exact:true})
 await repeated.waitFor();assert.equal(await repeated.count(),1)
 assert.equal(await page.getByRole('checkbox',{name:'Task item checkbox for Earlier exam',exact:true}).count(),0)
 assert.equal(await page.getByRole('checkbox',{name:'Task item checkbox for Finished event',exact:true}).count(),0)
 const slot=page.locator('[data-scheduled-event="repeat"]')
 assert.equal(Number(await slot.getAttribute('data-scheduled-time')),next)
 assert.match(await slot.getAttribute('data-scheduled-label'),/\d:\d{2} [AP]M/)
 assert.equal(await page.locator('[data-scheduled-event="duplicate"]').count(),0)
 assert.equal(await page.locator('[data-scheduled-event="exam"]').count(),0)
 await repeated.check();assert.equal(await repeated.count(),0,'Completed row is hidden without deleting its undo history');await page.keyboard.press('Meta+z');await repeated.waitFor();assert.equal(await repeated.isChecked(),false)
 await page.setViewportSize({width:390,height:844})
 assert.equal(await repeated.count(),1)
 assert.equal(Number(await slot.getAttribute('data-scheduled-time')),next)
 assert.deepEqual(errors,[])
 console.log('PASS: upcoming rows render once with dates; past and completed events are hidden; checkbox undo restores the row; desktop and phone views render without errors')
}catch(error){console.log('Page errors:',errors);if(page)console.log((await page.locator('body').innerText()).slice(0,2500));throw error}
finally{await browser?.close();await rm(file,{force:true});await rm(directory,{recursive:true,force:true})}
