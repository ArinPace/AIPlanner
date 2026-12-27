import {useEffect,useState} from 'react'
import {usesPhoneLayout} from './platform'
const key='planner-desktop-week-time-scale',event='planner-week-scale-change'
const read=()=>{try{return localStorage.getItem(key)==='true'}catch{return false}}
export function useDesktopWeekScale(){
 const [value,setValue]=useState(read),[supported,setSupported]=useState(false)
 useEffect(()=>{
  const media=matchMedia('(min-width:1024px) and (pointer:fine)')
  const update=()=>{setSupported(media.matches&&!usesPhoneLayout()&&!/iPhone|iPad|Android|Mobile/.test(navigator.userAgent));setValue(read())}
  update();media.addEventListener('change',update);window.addEventListener(event,update);window.addEventListener('storage',update)
  return()=>{media.removeEventListener('change',update);window.removeEventListener(event,update);window.removeEventListener('storage',update)}
 },[])
 return {supported,enabled:supported&&value,setEnabled:(next:boolean)=>{try{localStorage.setItem(key,String(next))}catch{}setValue(next);window.dispatchEvent(new Event(event))}}
}
