import {previewChecklistCompletion,clearChecklistPreview} from '../lib/checklistPreview'
import {ChecklistFiltersContext,matchesChecklistFilters} from '../lib/checklistFilters'
import {useContext,useEffect,useState,useMemo} from 'react'
import {loadChecklistFiles,peekChecklistCache,saveNoteVersion} from '../lib/api'
import {checklistSchedule} from '../lib/checklistSchedule'
import {useChecklistSort} from '../lib/checklistSortMode'
import {urgencyColor} from '../lib/urgencyColor'
import type {CalendarEvent} from '../types'
export function CombinedChecklist({active,events}:{active:boolean;events:CalendarEvent[]}){
 const [state,setState]=useState(()=>peekChecklistCache()),[error,setError]=useState(''),[busy,setBusy]=useState(false)
 const sort=useChecklistSort()
 const filters=useContext(ChecklistFiltersContext)
 useEffect(()=>{const changed=()=>{const cached=peekChecklistCache();if(cached)setState(cached)};changed();window.addEventListener('planner-checklists-changed',changed);return()=>window.removeEventListener('planner-checklists-changed',changed)},[])
 useEffect(()=>{if(!active)return;let cancelled=false;const cached=peekChecklistCache();if(cached)setState(cached);void loadChecklistFiles().then(next=>{if(!cancelled)setState(current=>current&&current.revision!==undefined&&current.revision===next.revision?current:next)}).catch(e=>{if(!cancelled)setError(e.message)});return()=>{cancelled=true}},[active])
 const rows=useMemo(()=>(state?.files||[]).filter(note=>note.systemRole==='work'||note.systemRole==='todo'||['to do','todo','tasks','work'].includes(note.name.trim().toLowerCase())).flatMap(note=>{
  const labels=checklistSchedule(events,note.id)
  return note.content.split('\n').flatMap((line,index)=>{const match=line.match(/^\s*- \[([ xX])\] (.*)$/);if(!match)return [];const id=line.match(/\[item:([^\]]+)\]/)?.[1],urgency=line.match(/\[urgency:(\d+)\]/)?.[1];return [{note,index,checked:match[1].toLowerCase()==='x',urgency:urgency?Number(urgency):null,text:match[2].replace(/\[(?:item:[^\]]+|urgency:\d+)\]\s*/g,'').replace(/&amp;/g,'&'),label:id?labels[id]:undefined}]})
 }).filter(row=>matchesChecklistFilters(row.text,row.urgency,filters)).sort((a,b)=>Number(a.checked)-Number(b.checked)||(sort==='urgency'?(b.urgency??-1)-(a.urgency??-1):(a.label?.timestamp||Infinity)-(b.label?.timestamp||Infinity))),[state,events,filters,sort])
 async function toggle(row:typeof rows[number]){if(!state||busy)return;setBusy(true);setError('');const content=row.note.content.split('\n').map((line,index)=>index===row.index?line.replace(/\[([ xX])\]/,row.checked?'[ ]':'[x]'):line).join('\n');try{const next={...state,files:state.files.map(n=>n.id===row.note.id?{...n,content,richText:undefined,richTextSource:undefined,updatedAt:new Date().toISOString()}:n)};setState(next);previewChecklistCompletion(next.files.find(note=>note.id===row.note.id)!);const saved=await saveNoteVersion(row.note,next.files.find(note=>note.id===row.note.id)!,{syncChecks:true});if(saved.planningSyncError)setError(saved.planningSyncError);setState(await loadChecklistFiles())}catch(e){clearChecklistPreview(row.note.id);setError(e instanceof Error?e.message:'Could not save');setState(await loadChecklistFiles({refresh:true}))}finally{setBusy(false)}}
 return <div className="apple-note-scroll combined-checklist">{error&&<p role="alert">{error}</p>}{!rows.length&&(filters.query||filters.hideUnrated)&&<p role="status">No tasks match these filters.</p>}{rows.map(row=><div className="combined-checklist-row" key={row.note.id+':'+row.index}><input type="checkbox" aria-label={'Complete '+row.text} checked={row.checked} disabled={busy} onChange={()=>void toggle(row)}/><span style={urgencyColor(row.urgency)} className="combined-urgency">{row.urgency??'–'}</span><div style={{textDecoration:row.checked?'line-through':undefined}}>{row.text.replace(/\*\*([^*]+)\*\*/g,'$1')}</div><span className="combined-time" aria-description={row.label?.title}>{row.label?.text||'--:--'}</span></div>)}</div>
}
