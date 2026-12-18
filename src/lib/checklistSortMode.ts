import {useSyncExternalStore} from 'react'
export type ChecklistSort='time'|'urgency'|'length'
export function readChecklistSort():ChecklistSort{const value=localStorage.getItem('planner-checklist-sort');return value==='time'||value==='length'?value:'urgency'}
export function setChecklistSort(value:ChecklistSort){localStorage.setItem('planner-checklist-sort',value);window.dispatchEvent(new Event('planner-checklist-sort'))}
export function toggleChecklistSort(){setChecklistSort(readChecklistSort()==='time'?'urgency':'time')}
function subscribe(fn:()=>void){window.addEventListener('planner-checklist-sort',fn);return()=>window.removeEventListener('planner-checklist-sort',fn)}
export function useChecklistSort(){return useSyncExternalStore(subscribe,readChecklistSort,()=> 'urgency' as ChecklistSort)}
export function taskLengthMinutes(text:string,scheduled?:number){const match=text.match(/\b(\d+(?:\.\d+)?)\s*(hours?|hrs?|h|minutes?|mins?|m)(?=\b|\d)/i);if(match){let minutes=Number(match[1])*(/^h/i.test(match[2])?60:1);if(/^h/i.test(match[2])){const extra=text.slice(match.index!+match[0].length).match(/^\s*(\d+)\s*(?:minutes?|mins?|m)\b/i);if(extra)minutes+=Number(extra[1])}return minutes}return scheduled===undefined?Infinity:scheduled}
