import {useEffect,useRef,useState} from 'react'
export type BottomTab='calendar'|'todo'|'work'|'screentime'|'files'
const items:{id:BottomTab|'more';label:string;path:string}[]=[
 {id:'calendar',label:'Calendar',path:'M8 2v4m8-4v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z'},
 {id:'todo',label:'To-do',path:'m7 12 3 3 7-7M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z'},
 {id:'screentime',label:'Screen Time',path:'M12 2 3 6v6c0 5 9 10 9 10s9-5 9-10V6l-9-4Zm0 5v5l3 2'},
 {id:'more',label:'More',path:'M4 6h16M4 12h16M4 18h16'},
]
export function BottomWorkspaceNav({tab,onChange}:{tab:string;onChange:(tab:BottomTab)=>void}){
 const [more,setMore]=useState(false)
 const moreRef=useRef<HTMLDivElement>(null),trigger=useRef<HTMLButtonElement>(null)
 useEffect(()=>{
  if(!more)return
  const dismiss=(event:PointerEvent)=>{if(!moreRef.current?.contains(event.target as Node)&&!trigger.current?.contains(event.target as Node))setMore(false)}
  const escape=(event:KeyboardEvent)=>{if(event.key==='Escape'){setMore(false);trigger.current?.focus()}}
  document.addEventListener('pointerdown',dismiss);document.addEventListener('keydown',escape)
  moreRef.current?.querySelector('button')?.focus()
  return()=>{document.removeEventListener('pointerdown',dismiss);document.removeEventListener('keydown',escape)}
 },[more])
 return <><div className="bottom-navigation-shade" aria-hidden="true"/>
 {more&&<div ref={moreRef} id="workspace-more" className="workspace-more" role="dialog" aria-label="More workspaces"><button type="button" onClick={()=>{setMore(false);onChange('files');trigger.current?.focus()}}><svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M3 7V5a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"/></svg>Files</button></div>}
 <nav inert={['todo','work','combined'].includes(tab)} className={"bottom-workspace-nav"+(['calendar','todo','work','combined'].includes(tab)?' has-calendar-header':'')} aria-label="Workspace">{items.map(item=>{
  const active=tab===item.id||((tab==='work'||tab==='combined')&&item.id==='todo')||(tab==='files'&&item.id==='more')
  return <button type="button" key={item.id} data-workspace={item.id} ref={item.id==='more'?trigger:undefined} aria-current={active?'page':undefined} aria-expanded={item.id==='more'?more:undefined} aria-controls={item.id==='more'?'workspace-more':undefined} className={active?'is-active':''} onClick={()=>{if(item.id==='more')setMore(value=>!value);else{setMore(false);onChange(item.id)}}}><svg width="25" height="25" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d={item.path} stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"/></svg><span>{item.label}</span></button>
 })}</nav></>
}
