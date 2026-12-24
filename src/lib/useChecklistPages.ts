import {useEffect,useState} from 'react'
import {loadChecklistFiles,peekChecklistCache} from './api'
import {isCustomChecklistPage} from './checklistPages'

export function useChecklistPages(){
 const [pages,setPages]=useState(()=>peekChecklistCache()?.files.filter(isCustomChecklistPage)||[])
 useEffect(()=>{let cancelled=false;const update=()=>{const cached=peekChecklistCache();if(cached&&!cancelled)setPages(cached.files.filter(isCustomChecklistPage))};void loadChecklistFiles().then(update).catch(()=>{});window.addEventListener('planner-checklists-changed',update);return()=>{cancelled=true;window.removeEventListener('planner-checklists-changed',update)}},[])
 return pages
}
