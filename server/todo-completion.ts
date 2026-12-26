import {isCustomChecklistPage} from '../src/lib/checklistPages.js'
import {repeatsWithAncestors} from '../src/lib/eventChecklist.js'
import {checklistLabel} from '../src/lib/checklistItems.js'
import {createHash} from 'node:crypto'
import type {FilesState} from '../src/lib/files.js'
import type {PlanningTask} from '../src/lib/planning.js'
import type {CalendarEvent} from '../src/types.js'

function plain(text:string){return checklistLabel(text).replace(/\[urgency:\d{1,2}\]\s*/g,'').replace(/\[([^\]]+)\]\([^)]*\)/g,'$1').replace(/[*_`~]/g,'').trim().replace(/\s+/g,' ').toLowerCase()}
export function todoChecklist(files:FilesState){
 const notes=files.files.filter(file=>file.systemRole==='todo'||file.systemRole==='work'||isCustomChecklistPage(file))
 if(!notes.length)return []
 const rows:{title:string;normalized:string;checked:boolean;urgency:number|null;source:string}[]=[]
 for(const note of notes){let fenced=false
 const calendarMirrors=new Set((note.calendarItems||[]).filter(row=>row.generated).map(row=>row.itemId))
 for(const line of note.content.split('\n')){
  if(/^\s*(```|~~~)/.test(line)){fenced=!fenced;continue}
  if(fenced)continue
  const match=line.match(/^\s*(?:[-+*]|\d+[.)])\s+\[([ xX])\]\s+(.+)$/)
  if(!match)continue
  const itemId=match[2].match(/\[item:([0-9a-f-]{36})\]/i)?.[1]
  if(itemId&&calendarMirrors.has(itemId))continue
  const title=plain(match[2]);if(!title)continue
  const urgency=match[2].match(/\[urgency:(\d{1,2})\]/)
  rows.push({title:checklistLabel(match[2]),normalized:title,checked:match[1].toLowerCase()==='x',urgency:urgency?Number(urgency[1]):null,source:'todo:'+note.id+':'+createHash('sha256').update(title).digest('hex')})
 }
 }
 return rows
}
export function completedTodoTasks(files:FilesState,tasks:PlanningTask[]){
 const rows=todoChecklist(files)
 const completed=new Set<string>()
 for(const task of tasks){
  for(const item of rows){
   // Identical mixed-state items are ambiguous; never complete both by accident.
   if(!item.checked||rows.filter(row=>row.source===item.source).length!==1)continue
   if(task.source===item.source||(task.source.includes(item.source.split(':')[1])&&plain(task.title)===item.normalized))completed.add(task.id)
  }
 }
 return completed
}
export function removeCompletedTodoBlocks(events:CalendarEvent[],ids:Set<string>,now=Date.now()){
 return events.filter(event=>!(!event.checklistLinks?.length&&event.planning?.taskId&&ids.has(event.planning.taskId)&&event.eventKind!=='folder'&&!repeatsWithAncestors(event,events)&&Date.parse(event.end)>now))
}
