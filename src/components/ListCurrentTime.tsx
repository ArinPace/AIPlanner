import {useLayoutEffect,useRef,useState} from 'react'
import {formatTimeCompact,toDateInput,startOfDay,addDays} from '../lib/dates'
export function ListCurrentTime({day,now}:{day:Date;now:Date}){
 const marker=useRef<HTMLDivElement>(null),[top,setTop]=useState<number|null>(null)
 const today=toDateInput(day)===toDateInput(now)
 useLayoutEffect(()=>{
  const parent=marker.current?.parentElement;if(!parent||!today){setTop(null);return}
  const update=()=>{
   const origin=parent.getBoundingClientRect(),time=now.getTime(),dayStart=startOfDay(day).getTime(),dayEnd=addDays(startOfDay(day),1).getTime()
   const rows=[...parent.querySelectorAll<HTMLElement>('[data-list-start][data-list-end]')].map(node=>{
    const card=node.firstElementChild as HTMLElement|null,rect=(card||node).getBoundingClientRect(),clip=node.closest('.week-column-list-contents')?.getBoundingClientRect()
    return {node,rect,start:Math.max(dayStart,Number(node.dataset.listStart)),end:Math.min(dayEnd,Number(node.dataset.listEnd)),visible:rect.height>0&&(!clip||rect.bottom>clip.top&&rect.top<clip.bottom)}
   }).filter(row=>row.visible&&row.end>row.start)
   const active=rows.filter(row=>row.start<=time&&time<row.end).reduce<typeof rows[number]|undefined>((best,row)=>!best||best.node.contains(row.node)?row:best,undefined)
   let position:number
   if(active){const fraction=Math.max(0,Math.min(1,(time-active.start)/(active.end-active.start)));position=active.rect.top-origin.top+fraction*active.rect.height}
   else{const before=rows.filter(row=>row.end<=time).sort((a,b)=>b.end-a.end)[0],after=rows.filter(row=>row.start>time).sort((a,b)=>a.start-b.start)[0];position=before&&after?(before.rect.bottom+after.rect.top)/2-origin.top:before?before.rect.bottom-origin.top:after?after.rect.top-origin.top:8}
   const next=Math.max(0,Math.min(parent.scrollHeight,position));setTop(previous=>previous!==null&&Math.abs(previous-next)<.5?previous:next)
  }
  update();const observer=new ResizeObserver(update);observer.observe(parent);for(const row of parent.querySelectorAll('[data-list-start]'))observer.observe(row)
  parent.addEventListener('scroll',update,true)
  return()=>{observer.disconnect();parent.removeEventListener('scroll',update,true)}
 })
 return <div ref={marker} hidden={!today||top===null} className="calendar-list-now" style={{top:top??0}} role="img" aria-label={'Current time '+formatTimeCompact(now)}><span>{formatTimeCompact(now)}</span></div>
}
