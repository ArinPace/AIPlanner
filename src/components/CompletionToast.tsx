import {useEffect,useState} from 'react'
import {createPortal} from 'react-dom'
export function CompletionToast(){
 const [notice,setNotice]=useState<{message:string;error:boolean;host:Element;key:number}|null>(null)
 useEffect(()=>{
  let timer:ReturnType<typeof setTimeout>
  const show=(event:Event)=>{const detail=(event as CustomEvent<{message:string;error:boolean}>).detail;clearTimeout(timer);setNotice({...detail,host:[...document.querySelectorAll('dialog[open]')].at(-1)||document.body,key:Date.now()});timer=setTimeout(()=>setNotice(null),10000)}
  window.addEventListener('planner-completion-notice',show)
  return()=>{clearTimeout(timer);window.removeEventListener('planner-completion-notice',show)}
 },[])
 return notice?createPortal(<div className={'completion-toast'+(notice.error?' is-error':'')} role={notice.error?'alert':'status'} key={notice.key}><span>{notice.message}</span><button type="button" aria-label="Dismiss completion confirmation" onClick={()=>setNotice(null)}>×</button></div>,notice.host):null
}
