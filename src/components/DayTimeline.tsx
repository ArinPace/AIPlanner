import {calendarTagTokens} from '../lib/tagHighlight'
import {useStickyCalendarTitles} from '../lib/stickyCalendarTitles'
import {useState,useRef,useLayoutEffect,type CSSProperties,type ReactNode,type Ref} from 'react'
import {formatHour,formatTimeCompact,isToday,addDays} from '../lib/dates'
import {timelineBounds} from '../lib/dayTimeline'
import {folderOccurrenceKey} from '../lib/eventFolders'
import {layoutTimeCards} from '../lib/timeLayout'
import {isFreeTimeRow,freeTimeGaps,type ScheduleRow} from '../lib/freeTime'

export type TimelineCardOptions={folder:boolean;open:boolean;toggle?:()=>void;height:number}
type Props={
 folderAxis?:'side'|'below'
 compactHistory?:boolean
 day:Date;now:Date;zoom:number;rows:ScheduleRow[]
 childrenFor:(item:ScheduleRow)=>ScheduleRow[]
 hidden:(item:ScheduleRow)=>boolean
 available?:(item:ScheduleRow)=>boolean
 renderCard:(item:ScheduleRow,options:TimelineCardOptions)=>ReactNode
 reminderStyle:(item:ScheduleRow)=>CSSProperties
 onSelect:(item:ScheduleRow)=>void
 onSlot:(minute:number)=>void
 nowRef?:Ref<HTMLDivElement>
}
export function DayTimeline({folderAxis='side',compactHistory=false,day,now,zoom,rows,childrenFor,hidden,available=isFreeTimeRow,renderCard,reminderStyle,onSelect,onSlot,nowRef}:Props){
 const stickyTitles=useStickyCalendarTitles()
 const [expanded,setExpanded]=useState<Set<string>>(()=>new Set())
 const root=useRef<HTMLDivElement>(null)
 useLayoutEffect(()=>{
  const slots=Array.from(root.current?.querySelectorAll<HTMLElement>('[data-heading-reminders]')||[])
  if(!slots.length)return
  let frame=0
  const clearHeadings=()=>{frame=0;for(const slot of slots){
   const heading=slot.querySelector<HTMLElement>('.day-clock-card-main');if(!heading)continue
   const headingHeight=heading.offsetHeight
   const offsets=JSON.parse(slot.dataset.headingReminders||'[]') as number[]
   let inset=0
   for(const offset of offsets.sort((a,b)=>a-b))if(inset+headingHeight>offset-12&&inset<offset+12){const next=offset+12;if(next+headingHeight>slot.clientHeight)break;inset=next}
   const value=Math.max(0,Math.min(slot.clientHeight-1,inset))+'px'
   if(slot.style.getPropertyValue('--clock-heading-inset')!==value)slot.style.setProperty('--clock-heading-inset',value)
  }}
  clearHeadings()
  const observer=new ResizeObserver(()=>{if(!frame)frame=requestAnimationFrame(clearHeadings)})
  for(const slot of slots){observer.observe(slot);const heading=slot.querySelector('.day-clock-card-main');if(heading)observer.observe(heading)}
  return()=>{observer.disconnect();if(frame)cancelAnimationFrame(frame)}
 })
 const pixelsPerMinute=96*zoom/60
 const toggle=(key:string)=>setExpanded(current=>{const next=new Set(current);if(next.has(key))next.delete(key);else next.add(key);return next})
 const line=(item:ScheduleRow,top?:number,col=0,cols=1)=><button key={item.event.id+item.start.toISOString()} type="button" data-calendar-tags={calendarTagTokens(item)} className={'day-clock-reminder'+(top===undefined?' is-all-day':top<9?' is-start-edge':top>1440*pixelsPerMinute-9?' is-end-edge':'')} style={{...reminderStyle(item),...(top===undefined?{}:{top,left:`${col/cols*100}%`,right:'auto',width:`${100/cols}%`}),background:undefined,border:undefined}} onClick={()=>onSelect(item)} title={item.event.title}><span>{item.event.allDay?'Reminder':formatTimeCompact(item.start)} · {item.event.title||'(No title)'}</span></button>
 function childCards(items:ScheduleRow[],rowHeight=64):ReactNode{
  return <div className="day-clock-child-list">{items.filter(item=>!item.event.allDay&&!hidden(item)).map(item=>{
   const folder=item.event.eventKind==='folder',key=folderOccurrenceKey(item),open=folder&&expanded.has(key)
   return <div key={key} data-timeline-event={item.event.id} className="day-clock-child-row">
    <div className="day-clock-child-card" style={{height:rowHeight}}>{renderCard(item,{folder,open,toggle:folder?()=>toggle(key):undefined,height:rowHeight})}</div>
    {open&&<div className="day-clock-nested-list">{childCards(childrenFor(item),rowHeight)}</div>}
   </div>
  })}</div>
 }
 const historyRow=(item:ScheduleRow)=>available(item)&&!item.freeTime&&item.event.title.trim().toLowerCase()!=='free time'
 const completedRows=rows.filter(item=>!item.event.allDay&&!hidden(item)&&historyRow(item))
 function cards(items:ScheduleRow[],origin=0):ReactNode{
  const shown=items.filter(item=>!item.event.allDay&&!hidden(item)&&!historyRow(item))
  // Reserve label space for columns, keeping each marker at its exact time.
  const reminders=shown.filter(item=>item.event.reminder).map(item=>{
   const markerTop=(timelineBounds(item,day).start-origin)*pixelsPerMinute
   const top=Math.max(0,Math.min(1440*pixelsPerMinute-18,markerTop-9))
   return {item,markerTop,top,bottom:top+18}
  })
  const timed=shown.filter(item=>!item.event.reminder).map(item=>{
   const bounds=timelineBounds(item,day)
   return {item,top:(bounds.start-origin)*pixelsPerMinute,bottom:(bounds.end-origin)*pixelsPerMinute,bounds}
  })
  const busy=timed.filter(row=>!available(row.item))
  // Available labels never paint beneath occupied intervals. Completed work
  // lives in its own collapsible history, retaining its restore controls.
  const free=timed.filter(row=>available(row.item)&&!busy.some(other=>row.top<other.bottom&&row.bottom>other.top))
  // Short folders cannot move their heading below a reminder. Give the marker
  // its own column instead of covering the folder's disclosure/title controls.
  const sharedReminders=reminders.filter(reminder=>busy.some(row=>row.item.event.eventKind==='folder'&&row.bottom-row.top<44&&reminder.top<row.bottom&&reminder.bottom>row.top))
  const sharedIds=new Set(sharedReminders.map(row=>row.item.event.id))
  const combined=layoutTimeCards([...busy,...sharedReminders.map(row=>({...row,bounds:timelineBounds(row.item,day)}))])
  const placed=[...free.map(row=>({...row,col:0,cols:1})),...combined.filter(row=>!row.item.event.reminder)]
  const placedReminders=[...layoutTimeCards(reminders.filter(row=>!sharedIds.has(row.item.event.id))),...combined.filter(row=>row.item.event.reminder).map(row=>({...row,markerTop:(timelineBounds(row.item,day).start-origin)*pixelsPerMinute}))]
  return <div className="day-clock-canvas">{placed.map(({item,top,bottom,col,cols,bounds})=>{
   const folder=item.event.eventKind==='folder',key=folderOccurrenceKey(item),open=folder&&expanded.has(key),inset=Math.min(Math.max(0,bottom-top-1),Math.max(0,...shown.filter(reminder=>reminder.event.reminder&&!sharedIds.has(reminder.event.id)).map(reminder=>(timelineBounds(reminder,day).start-bounds.start)*pixelsPerMinute).filter(offset=>offset>=-12&&offset<=32).map(offset=>offset+12))),height=Math.max(1,bottom-top)
   const reminderOffsets=shown.filter(reminder=>reminder.event.reminder&&!sharedIds.has(reminder.event.id)).map(reminder=>(timelineBounds(reminder,day).start-bounds.start)*pixelsPerMinute).filter(offset=>offset>=-12&&offset<=height+12)
   return <div key={key} data-timeline-event={item.event.id} data-minute-start={bounds.start} data-minute-end={bounds.end} className={'day-clock-item'+(available(item)?' is-available':'')+(folder?' is-folder':'')+(open?' is-open':'')+(folder&&open&&folderAxis==='below'?' is-below-folder':'')} style={{top,height,zIndex:open?7:available(item)?0:1,left:`calc(${col/cols*100}% + 3px)`,width:`calc(${100/cols}% - 6px)`}}>
    <div className="day-clock-card-slot" data-heading-reminders={reminderOffsets.length?JSON.stringify(reminderOffsets):undefined} style={{'--clock-heading-inset':inset+'px'} as CSSProperties}>{renderCard(item,{folder,open,toggle:folder?()=>toggle(key):undefined,height:Math.max(1,(folder&&open&&folderAxis==='below'?(height-4)/2:height)-inset)})}</div>
    {open&&<div className="day-clock-folder-contents" data-ignore-week-swipe role="region" aria-label={item.event.title+' contents'} tabIndex={0}>{childCards(childrenFor(item),Math.min(64,Math.max(1,(folderAxis==='below'?(height-4)/2:height)-10)))}</div>}
   </div>
  })}{placedReminders.map(({item,markerTop,col,cols})=>line(item,markerTop,col,cols))}</div>
 }
 const nowMinute=now.getHours()*60+now.getMinutes()+now.getSeconds()/60
 const history=completedRows.length>0?<details className="day-clock-history"><summary>Completed ({completedRows.length})</summary>{childCards(completedRows)}</details>:null
 return <div ref={root} className={'day-clock-layout'+(stickyTitles?'':' has-static-titles')}>
  {compactHistory?<div className="week-column-history-slot">{history}</div>:history}
  {rows.filter(item=>item.event.allDay&&!hidden(item)).map(item=>item.event.reminder?line(item):<div key={item.event.id} className="day-clock-all-day">{renderCard(item,{folder:false,open:false,height:40})}</div>)}
  <div className="day-clock" style={{height:1440*pixelsPerMinute,'--clock-hour-height':96*zoom} as CSSProperties}>
   {Array.from({length:24},(_,hour)=><div key={hour} className="day-clock-hour" style={{top:hour*60*pixelsPerMinute}}><span className="day-clock-hour-label">{formatHour(hour)}</span><button type="button" className="day-clock-slot" style={{height:60*pixelsPerMinute}} aria-label={'Add event at '+formatHour(hour)} onClick={()=>onSlot(hour*60)}/></div>)}
   <div className="day-clock-events">{cards([...rows.filter(item=>!available(item)),...freeTimeGaps(rows.filter(item=>!available(item)),day,addDays(day,1)).filter(item=>!hidden(item))])}</div>
   {isToday(day)&&<div ref={nowRef} className="day-clock-now" style={{top:nowMinute*pixelsPerMinute}} role="img" aria-label={'Current time '+formatTimeCompact(now)}><span>{formatTimeCompact(now)}</span></div>}
  </div>
 </div>
}
