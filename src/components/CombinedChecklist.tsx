import {isCustomChecklistPage} from '../lib/checklistPages'
import {editChecklistRow} from '../lib/editChecklistRow'
import type {PlannerTextFile} from '../lib/files'
import {previewChecklistCompletion,clearChecklistPreview} from '../lib/checklistPreview'
import {ChecklistFiltersContext,matchesChecklistFilters} from '../lib/checklistFilters'
import {useContext,useEffect,useState,useMemo,useRef} from 'react'
import {loadChecklistFiles,peekChecklistCache,saveNoteVersion} from '../lib/api'
import {checklistSchedule,isLongChecklistTask} from '../lib/checklistSchedule'
import {useChecklistSort,taskLengthMinutes} from '../lib/checklistSortMode'
import {urgencyColor} from '../lib/urgencyColor'
import type {CalendarEvent} from '../types'
function CombinedRowEditor({row,busy,onSave}:{row:{note:PlannerTextFile;index:number;text:string;urgency:number|null;checked:boolean};busy:boolean;onSave:(text:string,urgency:number|null)=>Promise<void>}){
 const [text,setText]=useState(row.text),[urgency,setUrgency]=useState(row.urgency?.toString()??'')
 const editing=useRef(false),saving=useRef(false),title=useRef<HTMLTextAreaElement>(null)
 useEffect(()=>{if(!editing.current){setText(row.text);setUrgency(row.urgency?.toString()??'')}},[row.text,row.urgency])
 async function commit(){if(saving.current||busy)return;const value=text.trim(),score=urgency===''?null:Number(urgency);if(!value||score!==null&&(!Number.isInteger(score)||score<0||score>99))return;if(value===row.text&&score===row.urgency){editing.current=false;return}saving.current=true;try{await onSave(value,score);editing.current=false}finally{saving.current=false}}
 return <div className="combined-row-editor" onFocus={()=>{editing.current=true}} onBlur={event=>{if(!event.currentTarget.contains(event.relatedTarget))void commit().catch(()=>{})}}>
  <input className="combined-urgency-editor" aria-label={'Urgency for '+row.text} type="number" min="0" max="99" value={urgency} placeholder="–" style={urgencyColor(urgency===''?null:Number(urgency))} disabled={busy} onChange={e=>setUrgency(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();title.current?.focus()}}}/>
  <textarea ref={title} className="combined-title-editor" aria-label={'Edit '+row.text} rows={1} value={text} style={{backgroundColor:'transparent',textDecoration:row.checked?'line-through':undefined}} disabled={busy} onChange={e=>setText(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();void commit().catch(()=>{})}}}/>
 </div>
}
export function CombinedChecklist({active,events}:{active:boolean;events:CalendarEvent[]}){
 const [state,setState]=useState(()=>peekChecklistCache()),[error,setError]=useState(''),[busy,setBusy]=useState(false)
 const [scheduleClock,setScheduleClock]=useState(()=>Date.now())
 useEffect(()=>{if(!active)return;setScheduleClock(Date.now());const timer=window.setInterval(()=>setScheduleClock(Date.now()),60000);return()=>window.clearInterval(timer)},[active])
 const undoChecks=useRef<{noteId:string;itemId:string|null;text:string;checked:boolean}[]>([]),redoChecks=useRef<typeof undoChecks.current>([]),pendingUndo=useRef<boolean|null>(null)
 const sort=useChecklistSort()
 const filters=useContext(ChecklistFiltersContext)
 useEffect(()=>{const changed=()=>{const cached=peekChecklistCache();if(cached)setState(cached)};changed();window.addEventListener('planner-checklists-changed',changed);return()=>window.removeEventListener('planner-checklists-changed',changed)},[])
 useEffect(()=>{if(!active)return;let cancelled=false;const cached=peekChecklistCache();if(cached)setState(cached);void loadChecklistFiles().then(next=>{if(!cancelled)setState(current=>current&&current.revision!==undefined&&current.revision===next.revision?current:next)}).catch(e=>{if(!cancelled)setError(e.message)});return()=>{cancelled=true}},[active])
 const allRows=useMemo(()=>(state?.files||[]).filter(note=>isCustomChecklistPage(note)||note.systemRole==='work'||note.systemRole==='todo'||['to do','todo','tasks','work'].includes(note.name.trim().toLowerCase())).flatMap(note=>{
  const labels=checklistSchedule(events,note.id,new Date(scheduleClock),{calendarMirror:isCustomChecklistPage(note),occurrences:note.calendarItems})
  return note.content.split('\n').flatMap((line,index)=>{const match=line.match(/^\s*- \[([ xX])\] (.*)$/);if(!match)return [];const id=line.match(/\[item:([^\]]+)\]/)?.[1],urgency=line.match(/\[urgency:(\d+)\]/)?.[1];return [{note,index,checked:match[1].toLowerCase()==='x',urgency:urgency?Number(urgency):null,text:match[2].replace(/\[(?:item:[^\]]+|urgency:\d+)\]\s*/g,'').replace(/&amp;/g,'&'),label:id?labels[id]:undefined}]})
 }),[state,events,scheduleClock])
 const rows=useMemo(()=>allRows.filter(row=>(!isCustomChecklistPage(row.note)||!row.checked&&(!row.label?.endTimestamp||row.label.endTimestamp>=scheduleClock))&&matchesChecklistFilters(row.text,row.urgency,filters)).sort((a,b)=>Number(a.checked)-Number(b.checked)||(sort==='urgency'?(b.urgency??-1)-(a.urgency??-1):sort==='length'?taskLengthMinutes(a.text,a.label?.minutes)-taskLengthMinutes(b.text,b.label?.minutes):(a.label?.timestamp||Infinity)-(b.label?.timestamp||Infinity))),[allRows,filters,sort,scheduleClock])
 async function toggle(row:typeof rows[number],replaying=false){if(!state||busy)return false;setBusy(true);setError('');const content=row.note.content.split('\n').map((line,index)=>index===row.index?line.replace(/\[([ xX])\]/,row.checked?'[ ]':'[x]'):line).join('\n');try{const next={...state,files:state.files.map(n=>n.id===row.note.id?{...n,content,richText:undefined,richTextSource:undefined,updatedAt:new Date().toISOString()}:n)};setState(next);previewChecklistCompletion(next.files.find(note=>note.id===row.note.id)!);const saved=await saveNoteVersion(row.note,next.files.find(note=>note.id===row.note.id)!,{syncChecks:true});if(saved.planningSyncError)setError(saved.planningSyncError);setState(await loadChecklistFiles());if(!replaying){undoChecks.current.push({noteId:row.note.id,itemId:row.note.content.split('\n')[row.index].match(/\[item:([^\]]+)\]/)?.[1]||null,text:row.text,checked:row.checked});redoChecks.current=[]}return true}catch(e){clearChecklistPreview(row.note.id);setError(e instanceof Error?e.message:'Could not save');setState(await loadChecklistFiles({refresh:true}));return false}finally{setBusy(false)}}
 async function reverseCheck(redo:boolean){
  const source=redo?redoChecks.current:undoChecks.current,entry=source.at(-1)
  if(!entry)return
  const matches=allRows.filter(row=>row.note.id===entry.noteId&&(entry.itemId?row.note.content.split('\n')[row.index].includes('[item:'+entry.itemId+']'):row.text===entry.text))
  if(matches.length!==1||matches[0].checked!==(redo?entry.checked:!entry.checked)){source.pop();return}
  if(await toggle(matches[0],true)){source.pop();(redo?undoChecks.current:redoChecks.current).push(entry)}
 }
 useEffect(()=>{
  if(!active)return
  const key=(event:KeyboardEvent)=>{
   if(!(event.metaKey||event.ctrlKey)||event.altKey)return
   const redo=event.key.toLowerCase()==='y'||event.key.toLowerCase()==='z'&&event.shiftKey
   if(event.key.toLowerCase()!=='z'&&!redo)return
   if(event.target instanceof Element&&event.target.closest('textarea,input:not([type=checkbox]),[contenteditable="true"]'))return
   if(!(redo?redoChecks.current.length:undoChecks.current.length)&&!busy)return
   event.preventDefault();event.stopPropagation()
   if(busy)pendingUndo.current=redo;else void reverseCheck(redo)
  }
  document.addEventListener('keydown',key)
  if(!busy&&pendingUndo.current!==null){const redo=pendingUndo.current;pendingUndo.current=null;void reverseCheck(redo)}
  return()=>document.removeEventListener('keydown',key)
 },[active,busy,rows,allRows])
 async function edit(row:typeof rows[number],text:string,urgency:number|null){if(busy)return;setBusy(true);setError('');try{const saved=await saveNoteVersion(row.note,editChecklistRow(row.note,row.index,text,urgency));setState(saved.state)}catch(e){setError(e instanceof Error?e.message:'Could not save');throw e}finally{setBusy(false)}}
 return <div className="apple-note-scroll combined-checklist"><h2 className="checklist-scroll-title">Combined</h2>{error&&<p role="alert">{error}</p>}{!rows.length&&(filters.query||filters.hideUnrated)&&<p role="status">No tasks match these filters.</p>}{rows.map(row=><div className="combined-checklist-row" data-long-task={isLongChecklistTask(row.text)} key={row.note.id+':'+(row.note.content.split('\n')[row.index].match(/\[item:([^\]]+)\]/)?.[1]||row.index)}><input type="checkbox" aria-label={'Complete '+row.text} checked={row.checked} disabled={busy} onChange={()=>void toggle(row)}/><CombinedRowEditor row={row} busy={busy} onSave={(text,urgency)=>edit(row,text,urgency)}/><button type="button" className="combined-time checklist-time-link" disabled={!row.label?.eventId} title={row.label?.title} aria-label={'Open calendar event: '+(row.label?.text||'No scheduled time')} onClick={()=>{if(row.label?.eventId)window.dispatchEvent(new CustomEvent('planner-open-checklist-event',{detail:{eventId:row.label.eventId,start:row.label.timestamp}}))}}>{row.label?.text||'--:--'}</button></div>)}</div>
}
