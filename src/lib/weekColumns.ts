import {useSyncExternalStore} from 'react'
const key='planner-week-columns',event='planner-week-columns-change'
const read=()=>{try{return localStorage.getItem(key)==='true'}catch{return false}}
function subscribe(callback:()=>void){window.addEventListener(event,callback);window.addEventListener('storage',callback);return()=>{window.removeEventListener(event,callback);window.removeEventListener('storage',callback)}}
export function useWeekColumns(){return useSyncExternalStore(subscribe,read,()=>false)}
export function setWeekColumns(value:boolean){try{localStorage.setItem(key,String(value))}catch{}window.dispatchEvent(new Event(event))}
