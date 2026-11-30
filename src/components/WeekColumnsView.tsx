import {PlannerDate as Date} from '../lib/timezone'
import {useEffect,useLayoutEffect,useMemo,useRef,useState,type CSSProperties} from 'react'
import type {CalendarEvent,Occurrence,Tag} from '../types'
import {DayTimeline,type TimelineCardOptions} from './DayTimeline'
import {FolderChevron} from './FolderChevron'
import {addDays,startOfDay,isToday,formatHour,formatTimeCompact,toDateInput} from '../lib/dates'
import {occurrenceFolderGroups,folderOccurrenceKey} from '../lib/eventFolders'
import {eventAppearance} from '../lib/eventAppearance'
import {eventColor} from '../lib/colors'
import {isFreeTimeRow,freeTimeAppearance,withFreeTime} from '../lib/freeTime'
import {occurrenceChecked} from '../lib/eventChecklist'
export function WeekColumnsView({cursor,occurrences,tags,zoom,visibleEventIds,showFreeTime,active,onEventClick,onFreeTimeClick,onDayOpen}:{cursor:Date;occurrences:Occurrence[];tags:Tag[];zoom:number;visibleEventIds?:ReadonlySet<string>;showFreeTime:boolean;active:boolean;onEventClick:(event:CalendarEvent,start:Date)=>void;onFreeTimeClick?:(item:Occurrence)=>void;onDayOpen:(date:Date)=>void}){
 const ref=useRef<HTMLDivElement>(null),scale=useRef(zoom);scale.current=zoom
 const [now,setNow]=useState(()=>new Date())
 useEffect(()=>{if(!active)return;const timer=setInterval(()=>setNow(new Date()),30000);return()=>clearInterval(timer)},[active])
 const days=useMemo(()=>Array.from({length:7},(_,i)=>{const day=addDays(startOfDay(cursor),i),end=addDays(day,1);const rows=occurrences.filter(item=>item.start<end&&item.end>day);return {day,groups:occurrenceFolderGroups(rows)}}),[cursor,occurrences])
 const history=days.some(({groups})=>groups.top.some(item=>!item.event.allDay&&isFreeTimeRow(item)&&item.event.title.toLowerCase()!=='free time'))
 useLayoutEffect(()=>{if(ref.current){ref.current.scrollTop=8*96*scale.current;ref.current.scrollLeft=0}},[cursor.getTime()])
 const hidden=(item:Occurrence)=>(!showFreeTime&&isFreeTimeRow(item))||(visibleEventIds!==undefined&&!visibleEventIds.has(item.event.id)&&!item.event.id.startsWith('free-time:'))
 const select=(item:Occurrence)=>item.event.id.startsWith('free-time:')?onFreeTimeClick?.(item):onEventClick(item.event,item.start)
 const renderCard=(item:Occurrence,{folder,open,toggle,height}:TimelineCardOptions)=>{
  const done=occurrenceChecked(item.event,item.start),inline=height<44
  return <div className={'day-clock-card'+(inline?' is-inline-time':'')+(height<30?' is-short':'')+(isFreeTimeRow(item)?' is-free-slot':'')+(done?' is-completed-free-time':'')} style={{...(isFreeTimeRow(item)?freeTimeAppearance:eventAppearance(eventColor(item.event,tags),item.event.reminder)),'--clock-small-font':Math.max(1,Math.min(10,height-2))+'px','--clock-small-line':Math.max(1,Math.min(12,height))+'px','--clock-title-lines':Math.max(1,Math.floor((height-(inline?10:26))/14))} as CSSProperties & Record<`--${string}`,string|number>}>
   {folder&&<button className="day-clock-disclosure" aria-label={(open?'Collapse folder ':'Expand folder ')+item.event.title} aria-expanded={open} onClick={toggle}><FolderChevron open={open}/></button>}
   <button className="day-clock-card-main" title={item.event.title+' · '+formatTimeCompact(item.start)+'–'+formatTimeCompact(item.end)} onClick={()=>folder?toggle?.():select(item)}><strong><span className="event-original-title">{item.event.title}</span></strong><small>{formatTimeCompact(item.start)}–{formatTimeCompact(item.end)}</small></button>
  </div>
 }
 return <div ref={ref} className="week-columns-view" data-ignore-week-swipe aria-label="Week calendar, days side by side"><div className="week-columns-grid">
  <aside className="week-shared-ruler" aria-label="Week hours"><div className="week-shared-ruler-header"/>{history&&<div className="week-column-history-slot"/>}<div style={{height:24*96*zoom,position:'relative'}}>{Array.from({length:24},(_,hour)=><span key={hour} style={{top:hour*96*zoom}}>{formatHour(hour)}</span>)}</div></aside>
  {days.map(({day,groups})=><section className="week-column" data-week-column={toDateInput(day)} key={toDateInput(day)}>
   <header className="week-column-header"><button className={isToday(day)?'is-today':''} aria-label={'Open '+day.toDateString()} onClick={()=>onDayOpen(day)}><span>{day.toLocaleDateString('en-US',{weekday:'short'})}</span><strong>{day.getDate()}</strong></button>{groups.top.some(item=>item.event.allDay&&!hidden(item))&&<details className="week-column-all-day"><summary>All day</summary><div>{groups.top.filter(item=>item.event.allDay&&!hidden(item)).map(item=><button key={item.event.id} onClick={()=>select(item)}>{item.event.title}</button>)}</div></details>}</header>
   <DayTimeline folderAxis="below" compactHistory={history} day={day} now={now} zoom={zoom} rows={groups.top.filter(item=>!item.event.allDay)} hidden={hidden} childrenFor={item=>{const children=groups.children.get(folderOccurrenceKey(item))||[];return withFreeTime(children,children,item.start<day?day:item.start,item.end>addDays(day,1)?addDays(day,1):item.end)}} renderCard={renderCard} reminderStyle={item=>eventAppearance(eventColor(item.event,tags),true)} onSelect={select} onSlot={minute=>{const start=new Date(day.getFullYear(),day.getMonth(),day.getDate(),Math.floor(minute/60),minute%60),end=new Date(+start+30*60000);onFreeTimeClick?.({event:{id:'free-time:'+minute,title:'Free time',description:'',allDay:false,tagIds:[],start:start.toISOString(),end:end.toISOString(),recurrence:{frequency:'none',interval:1,until:null}},start,end})}}/>
  </section>)}
 </div></div>
}
