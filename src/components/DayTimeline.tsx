import {ReminderLabel} from './ReminderLabel'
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
 const [splitReminders,setSplitReminders]=useState<Set<string>>(()=>new Set())
 const root=useRef<HTMLDivElement>(null)
 useLayoutEffect(()=>{
  const slots=Array.from(root.current?.querySelectorAll<HTMLElement>('[data-heading-reminders]')||[])
  for(const card of root.current?.querySelectorAll<HTMLElement>('[data-reminder-title-fit]')||[]){if(!card.closest<HTMLElement>('[data-heading-reminders]')){delete card.dataset.reminderTitleFit;delete card.dataset.reminderHideTime;card.style.removeProperty('--clock-reminder-title-lines')}}
  if(!slots.length)return
  let frame=0
  const clearHeadings=()=>{frame=0;const needed=new Set<string>();for(const slot of slots){
   const heading=slot.querySelector<HTMLElement>('.day-clock-card-main');if(!heading)continue
   const markers=JSON.parse(slot.dataset.headingReminders||'[]') as {id:string;offset:number}[]
   // Measure at the width the event would have without reminder columns, so
   // narrowing a split card cannot make the split decision oscillate.
   const card=heading.parentElement!,canvas=slot.closest('.day-clock-events') as HTMLElement|null
   const siblings=Array.from(card.children).filter(child=>child!==heading&&getComputedStyle(child).position!=='absolute') as HTMLElement[]
   const width=(canvas?.clientWidth||slot.clientWidth)/Number(slot.dataset.baseColumns||1)-9-siblings.reduce((sum,child)=>sum+child.getBoundingClientRect().width,0)
   const probe=heading.cloneNode(true) as HTMLElement
   Object.assign(probe.style,{position:'fixed',visibility:'hidden',pointerEvents:'none',width:Math.max(1,width)+'px',height:'auto',maxHeight:'none',top:'0',left:'0'})
   probe.dataset.headingProbe='true';probe.removeAttribute('id');probe.setAttribute('aria-hidden','true');card.append(probe)
   const headingHeight=probe.getBoundingClientRect().height;probe.remove()
   const eventKey=slot.dataset.headingKey||'',cardHeight=Number(slot.dataset.headingHeight)||slot.clientHeight
   const firstMarker=Math.min(...markers.map(marker=>marker.offset)),headingStyle=getComputedStyle(heading),titleStyle=getComputedStyle(heading.querySelector('strong')!),lineHeight=parseFloat(titleStyle.lineHeight)||14
   const padding=parseFloat(headingStyle.paddingTop)+parseFloat(headingStyle.paddingBottom),room=Math.min(cardHeight,firstMarker-12),inline=card.classList.contains('is-inline-time')
   const time=heading.querySelector('small'),timeHeight=time?parseFloat(getComputedStyle(time).lineHeight)||12:0,gap=parseFloat(headingStyle.rowGap)||0
   const fitsAbove=room>=lineHeight+padding
   if(fitsAbove){
    const showTime=inline||room>=lineHeight+padding+timeHeight+gap
    card.dataset.reminderTitleFit='true';card.dataset.reminderHideTime=String(!showTime)
    card.style.setProperty('--clock-reminder-title-lines',String(Math.max(1,Math.floor((room-padding-(inline||!showTime?0:timeHeight+gap))/lineHeight))))
    if(slot.style.getPropertyValue('--clock-heading-inset')!=='0px')slot.style.setProperty('--clock-heading-inset','0px')
    continue
   }
   delete card.dataset.reminderTitleFit;delete card.dataset.reminderHideTime;card.style.removeProperty('--clock-reminder-title-lines')
   let inset=0
   for(const {id,offset} of markers.sort((a,b)=>a.offset-b.offset))if(inset+headingHeight>offset-12&&inset<offset+12){const next=offset+12;if(next+headingHeight>cardHeight){needed.add(eventKey+'|'+id);continue}inset=next}
   // Shared markers no longer need vertical clearance.
   inset=0
   for(const {id,offset} of markers)if(!splitReminders.has(eventKey+'|'+id)&&inset+headingHeight>offset-12&&inset<offset+12){const next=offset+12;if(next+headingHeight<=cardHeight)inset=next}
   const value=Math.max(0,Math.min(slot.clientHeight-1,inset))+'px'
   if(slot.style.getPropertyValue('--clock-heading-inset')!==value)slot.style.setProperty('--clock-heading-inset',value)
  }
  setSplitReminders(current=>current.size===needed.size&&[...needed].every(id=>current.has(id))?current:needed)
  }
  clearHeadings()
  const observer=new ResizeObserver(()=>{if(!frame)frame=requestAnimationFrame(clearHeadings)})
  for(const slot of slots){observer.observe(slot);const heading=slot.querySelector('.day-clock-card-main');if(heading)observer.observe(heading)}
  return()=>{observer.disconnect();if(frame)cancelAnimationFrame(frame)}
 })
 const pixelsPerMinute=96*zoom/60
 const toggle=(key:string)=>setExpanded(current=>{const next=new Set(current);if(next.has(key))next.delete(key);else next.add(key);return next})
 const line=(item:ScheduleRow,top?:number,col=0,cols=1)=><button key={item.event.id+item.start.toISOString()} type="button" data-calendar-tags={calendarTagTokens(item)} className={'day-clock-reminder'+(top===undefined?' is-all-day':top<9?' is-start-edge':top>1440*pixelsPerMinute-9?' is-end-edge':'')} style={{...reminderStyle(item),...(top===undefined?{}:{top,left:`${col/cols*100}%`,right:'auto',width:`${100/cols}%`}),background:undefined,border:undefined}} onClick={()=>onSelect(item)} title={item.event.title}><ReminderLabel time={item.event.allDay?'Reminder':formatTimeCompact(item.start)} title={item.event.title}/></button>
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
  const base=layoutTimeCards(busy)
  const baseColumns=new Map(base.map(row=>[folderOccurrenceKey(row.item),row.cols]))
  const markersFor=(row:typeof base[number])=>reminders.filter(marker=>splitReminders.has(folderOccurrenceKey(row.item)+'|'+marker.item.event.id))
  // Reminder columns belong only to the affected card, not its whole connected
  // overlap group. A marker near a folder boundary must not narrow its neighbor.
  const placed=[...free.map(row=>({...row,col:0,cols:1})),...base.map(row=>markersFor(row).length?{...row,col:row.col*2,cols:row.cols*2}:row)]
  const sharedIds=new Set<string>()
  const sharedMarkers:ReturnType<typeof layoutTimeCards<typeof reminders[number]>>=[]
  for(const row of base){
   const markers=layoutTimeCards(markersFor(row))
   for(const marker of markers){if(sharedIds.has(marker.item.event.id))continue;sharedIds.add(marker.item.event.id)
    const width=.5/row.cols/marker.cols,left=(row.col+.5+.5*marker.col/marker.cols)/row.cols
    sharedMarkers.push({...marker,col:left/width,cols:1/width})
   }
  }
  const placedReminders=[...layoutTimeCards(reminders.filter(row=>!sharedIds.has(row.item.event.id))),...sharedMarkers]
  return <div className="day-clock-canvas">{placed.map(({item,top,bottom,col,cols,bounds})=>{
   const folder=item.event.eventKind==='folder',key=folderOccurrenceKey(item),open=folder&&expanded.has(key),height=Math.max(1,bottom-top)
   const reminderOffsets=shown.filter(reminder=>reminder.event.reminder).map(reminder=>({id:reminder.event.id,offset:(timelineBounds(reminder,day).start-bounds.start)*pixelsPerMinute})).filter(marker=>marker.offset>=-12&&marker.offset<=height+12)
   return <div key={key} data-timeline-event={item.event.id} data-minute-start={bounds.start} data-minute-end={bounds.end} className={'day-clock-item'+(available(item)?' is-available':'')+(folder?' is-folder':'')+(open?' is-open':'')+(folder&&open&&folderAxis==='below'?' is-below-folder':'')} style={{top,height,zIndex:open?7:available(item)?0:1,left:`calc(${col/cols*100}% + 3px)`,width:`calc(${100/cols}% - 6px)`}}>
    <div className="day-clock-card-slot" data-heading-key={key} data-heading-height={height} data-base-columns={baseColumns.get(key)||1} data-heading-reminders={reminderOffsets.length?JSON.stringify(reminderOffsets):undefined} style={{'--clock-heading-inset':'0px'} as CSSProperties}>{renderCard(item,{folder,open,toggle:folder?()=>toggle(key):undefined,height})}</div>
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
