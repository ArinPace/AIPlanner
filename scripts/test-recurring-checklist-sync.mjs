// Explicitly run against a disposable test account; never accepts an interactive user's session by default.
import {readFile,writeFile} from 'node:fs/promises'
import {randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'
const sessionPath=process.env.PLANNER_TEST_SESSION_FILE
if(!sessionPath||process.env.PLANNER_TEST_ACCOUNT!=='arin2')throw Error('Set PLANNER_TEST_ACCOUNT=arin2 and PLANNER_TEST_SESSION_FILE to a temporary arin2 session file.')
const {token}=JSON.parse(await readFile(sessionPath,'utf8')),origin=process.env.PLANNER_TEST_ORIGIN||'https://flowgetapp.vercel.app'
async function api(path,body,method=body?'POST':'GET'){
 const response=await fetch(origin+path,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(90000)})
 const result=await response.json();if(!response.ok)throw Error(`${method} ${path}: ${response.status} ${result.error||'Request failed'}`);return result
}
const prefix='Sync QA '+randomUUID().slice(0,8),eventId=randomUUID(),duplicateId=randomUUID(),itemIds=[randomUUID(),randomUUID()],pages=[]
const first=new Date(Date.now()+3600000),second=new Date(first.getTime()+86400000),third=new Date(first.getTime()+2*86400000)
const rows=note=>note.content.split('\n').filter(line=>/^[\s-]*\[[ xX]\]/.test(line))
const hasItem=(line,id)=>line.includes('[item:'+id+']')
const baselineCalendar=await api('/api/calendar'),baselineNotes=[]
const calendar=()=>api('/api/calendar')
const getNote=async id=>(await api('/api/files/by-id?id='+encodeURIComponent(id))).item
const saveNote=async note=>{const metadata=await api('/api/files/metadata');const result=await api('/api/files',{revision:metadata.revision,upserts:{files:[{...note,updatedAt:new Date().toISOString()}]},syncChecks:true},'PATCH');assert(!result.planningSyncError,result.planningSyncError);return result}
async function toggle(id,itemId,checked){const note=await getNote(id);note.content=note.content.split('\n').map(line=>hasItem(line,itemId)?line.replace(/\[[ xX]\]/,checked?'[x]':'[ ]'):line).join('\n');delete note.richText;delete note.richTextSource;return saveNote(note)}
async function testNotes(){return Promise.all([...baselineNotes.map(note=>note.id),...pages.map(page=>page.id)].map(getNote))}
function matching(note){return rows(note).filter(line=>line.includes(prefix))}
try{
 for(const role of ['todo','work']){
  const result=await api('/api/files/system-note?role='+role),note=result.files.find(note=>note.systemRole===role)
  assert(note);baselineNotes.push(note)
 }
 await writeFile(sessionPath+'.backup.json',JSON.stringify({calendar:baselineCalendar,notes:baselineNotes}),{mode:0o600})
 for(const suffix of ['A','B']){
  const metadata=await api('/api/files/metadata'),created=await api('/api/checklist-pages',{action:'create',name:prefix+' '+suffix,revision:metadata.revision})
  const note=await getNote(created.id);pages.push({id:note.id,tagId:note.tags.find(tag=>tag.startsWith('tag:')).slice(4)})
 }
 for(let index=0;index<baselineNotes.length;index++){
  const note=await getNote(baselineNotes[index].id);note.content+='\n- [ ] [urgency:40] [item:'+itemIds[index]+'] '+prefix+' activity';delete note.richText;delete note.richTextSource;await saveNote(note)
 }
 let current=await calendar()
 const event={id:eventId,title:prefix+' activity',description:'Temporary arin2 recurring sync verification',allDay:false,start:new Date(first.getTime()-86400000).toISOString(),end:new Date(first.getTime()-86400000+1800000).toISOString(),tagIds:pages.map(page=>page.tagId),urgency:40,recurrence:{frequency:'daily',interval:1,until:null},checklistLinks:baselineNotes.map((note,index)=>({noteId:note.id,itemId:itemIds[index]}))}
 const duplicate={...event,id:duplicateId,start:third.toISOString(),end:new Date(third.getTime()+1800000).toISOString(),recurrence:{frequency:'none',interval:1,until:null},checklistLinks:[]}
 await api('/api/calendar',{...current,events:[...current.events,event,duplicate]},'PUT')
 let all=await testNotes();assert(all.every(note=>matching(note).length===1),'one row per page, including collapsed duplicate')
 assert(all.slice(2).every(note=>Date.parse(note.calendarItems.find(row=>row.eventIds.includes(eventId)).occurrenceStart)===first.getTime()))
 console.log('PASS: one row per tag, one recurring source, nearest upcoming date')
 for(const sourceIndex of [2,1]){
  all=await testNotes();const source=all[sourceIndex],row=matching(source)[0],id=row.match(/\[item:([^\]]+)\]/)[1]
  await toggle(source.id,id,true)
  all=await testNotes();assert(all.every(note=>matching(note)[0].startsWith('- [x]')),'check reaches Tasks, Work, both tags')
  current=await calendar();assert.deepEqual(current.events.find(event=>event.id===eventId).completedStarts.map(Date.parse),[first.getTime()]);assert(!current.events.find(event=>event.id===duplicateId).completedStarts?.length)
  const result=await api('/api/calendar/checklist-done',{revision:current.revision,eventId,occurrenceStart:first.toISOString(),checked:false})
  assert(result);all=await testNotes();assert(all.every(note=>matching(note)[0].startsWith('- [ ]')))
 }
 console.log('PASS: tag and Work checkoffs; calendar reopen synchronizes all four pages without completing future dates')
 let source=all[2];source.content=source.content.replace(prefix+' activity',prefix+' edited').replace('[urgency:40]','[urgency:55]');delete source.richText;delete source.richTextSource;await saveNote(source)
 all=await testNotes();assert(all.every(note=>matching(note)[0].includes(prefix+' edited')));current=await calendar();assert.equal(current.events.find(event=>event.id===eventId).title,prefix+' edited');assert.equal(current.events.find(event=>event.id===eventId).urgency,55)
 console.log('PASS: tag title and urgency edits reach both canonical pages and source events')
 current=await calendar();await api('/api/calendar',{...current,events:current.events.map(event=>event.id===eventId||event.id===duplicateId?{...event,title:prefix+' calendar edit'}:event)},'PUT')
 all=await testNotes();assert(all.every(note=>matching(note)[0].includes(prefix+' calendar edit')))
 console.log('PASS: calendar title edits reach all four pages')
 source=all[2];const id=matching(source)[0].match(/\[item:([^\]]+)\]/)[1];source.content=source.content.split('\n').filter(line=>!hasItem(line,id)).join('\n');delete source.richText;delete source.richTextSource;await saveNote(source)
 current=await calendar();assert(current.events.some(event=>event.id===eventId));assert.deepEqual(current.events.find(event=>event.id===eventId).excludedStarts.map(Date.parse),[first.getTime()]);assert(current.events.some(event=>event.id===duplicateId),'later standalone allocation retained')
 all=await testNotes();assert(all.every(note=>matching(note).length===1));assert(all.slice(2).every(note=>Date.parse(note.calendarItems.find(row=>row.eventIds.includes(eventId)).occurrenceStart)===second.getTime()))
 console.log('PASS: deleting tag row excludes only nearest occurrence, advances tag dates and preserves later allocations')
 source=all[0];source.content=source.content.split('\n').filter(line=>!hasItem(line,itemIds[0])).join('\n');delete source.richText;delete source.richTextSource;await saveNote(source)
 current=await calendar();assert.deepEqual(current.events.find(event=>event.id===eventId).excludedStarts.map(Date.parse).sort(),[first.getTime(),second.getTime()].sort())
 all=await testNotes();assert(all.every(note=>matching(note).length===1),'recurring row survives for next occurrence even when deleted from Tasks')
 console.log('PASS: Tasks deletion skips the next date and retains the series across pages')
 current=await calendar();await api('/api/calendar',{...current,events:current.events.filter(event=>event.id!==eventId&&event.id!==duplicateId)},'PUT')
 all=await testNotes();assert(all.every(note=>matching(note).length===0))
 console.log('PASS: removing source events removes their rows from every linked page')
}finally{
 let current=await calendar()
 if(current.events.some(event=>event.id===eventId||event.id===duplicateId))await api('/api/calendar',{...current,events:current.events.filter(event=>event.id!==eventId&&event.id!==duplicateId)},'PUT')
 for(const page of pages){const metadata=await api('/api/files/metadata');if(metadata.files.some(note=>note.id===page.id))await api('/api/checklist-pages',{action:'delete',id:page.id,revision:metadata.revision})}
 for(const original of baselineNotes){const current=await getNote(original.id),content=current.content.split('\n').filter(line=>!itemIds.some(id=>hasItem(line,id))).join('\n').trimEnd();if(content===original.content.trimEnd())await saveNote({...original});else if(content!==current.content)await saveNote({...current,content,richText:undefined,richTextSource:undefined})}
 const after=await calendar();assert(!after.events.some(event=>event.id===eventId||event.id===duplicateId));assert(!after.tags.some(tag=>pages.some(page=>page.tagId===tag.id)))
 const metadata=await api('/api/files/metadata');assert(!metadata.files.some(note=>pages.some(page=>page.id===note.id)))
 console.log('CLEANUP: temporary arin2 pages, tags, events and appended rows removed; original notes restored')
}
