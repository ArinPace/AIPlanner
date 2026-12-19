import {ListCurrentTime} from './ListCurrentTime'
import {shortListEvent} from '../lib/shortListEvent'
import {CalendarDoneButton} from './CalendarDoneButton'
import {EditIcon} from './Icons'
import {CompactEventTime} from './CompactEventTime'
import {FreeTimeBlock} from './FreeTimeBlock'
import {useScrollAxisLock} from '../lib/useScrollAxisLock'
import {calendarTagTokens} from '../lib/tagHighlight'
import {PlannerDate as Date} from '../lib/timezone'
import {useEffect,useLayoutEffect,useMemo,useRef,useState,type CSSProperties} from 'react'
import type {CalendarEvent,Occurrence,Tag} from '../types'
import {DayTimeline,type TimelineCardOptions} from './DayTimeline'
import {FolderChevron} from './FolderChevron'
import {addDays,startOfDay,isToday,formatHour,formatTimeCompact,toDateInput} from '../lib/dates'
import {occurrenceFolderGroups,folderOccurrenceKey} from '../lib/eventFolders'
import {eventAppearance} from '../lib/eventAppearance'
import {eventColor,eventTranslucent} from '../lib/colors'
import {isActualFreeTime,isFreeTimeRow,freeTimeAppearance,withFreeTime} from '../lib/freeTime'
import {repeatsWithAncestors,occurrenceChecked} from '../lib/eventChecklist'
export function WeekColumnsView({cursor,occurrences,tags,zoom,timeScale=true,visibleEventIds,showFreeTime,active,onEventDone,onEventClick,onFreeTimeClick,onDayOpen}:{cursor:Date;occurrences:Occurrence[];tags:Tag[];zoom:number;timeScale?:boolean;visibleEventIds?:ReadonlySet<string>;showFreeTime:boolean;active:boolean;onEventDone?:(event:CalendarEvent,start:Date,checked?:boolean)=>Promise<string>;onEventClick:(event:CalendarEvent,start:Date)=>void;onFreeTimeClick?:(item:Occurrence)=>void;onDayOpen:(date:Date)=>void}){
 const [opened,setOpened]=useState<Set<string>>(()=>new Set())
 const ref=useRef<HTMLDivElement>(null),scale=useRef(zoom);scale.current=zoom
 useScrollAxisLock(ref)
 const [now,setNow]=useState(()=>new Date())
 useEffect(()=>{if(!active)return;setNow(new Date());const timer=setInterval(()=>setNow(new Date()),30000);return()=>clearInterval(timer)},[active])
 const days=useMemo(()=>Array.from({length:7},(_,i)=>{const day=addDays(startOfDay(cursor),i),end=addDays(day,1);const rows=occurrences.filter(item=>item.start<end&&item.end>day);return {day,groups:occurrenceFolderGroups(rows)}}),[cursor,occurrences])
 const events=useMemo(()=>[...new Map(occurrences.map(item=>[item.event.id,item.event])).values()],[occurrences])
 const history=days.some(({groups})=>groups.top.some(item=>!item.event.allDay&&isFreeTimeRow(item)&&item.event.title.toLowerCase()!=='free time'))
 useLayoutEffect(()=>{if(ref.current){ref.current.scrollTop=timeScale?8*96*scale.current:0;ref.current.scrollLeft=0}},[cursor.getTime(),timeScale])
 const hidden=(item:Occurrence)=>(!showFreeTime&&isFreeTimeRow(item))||(visibleEventIds!==undefined&&!visibleEventIds.has(item.event.id)&&!item.event.id.startsWith('free-time:'))
 const select=(item:Occurrence)=>item.event.id.startsWith('free-time:')?onFreeTimeClick?.(item):onEventClick(item.event,item.start)
 const renderCard=(item:Occurrence,{folder,open,toggle,height}:TimelineCardOptions)=>{
  if(item.event.id.startsWith('free-time:'))return <FreeTimeBlock item={item} onClick={()=>select(item)}/>
  const slice=!timeScale&&shortListEvent(item)
  if(slice)height=24*zoom
  const done=occurrenceChecked(item.event,item.start),inline=height<44
  if(done&&item.event.eventKind!=='folder')return <FreeTimeBlock item={item} onClick={()=>onFreeTimeClick?.({...item,event:{...item.event,id:'free-time:'+item.start.getTime()+':'+item.end.getTime(),title:'Free time',checklistLinks:[],completedStarts:[]}})}/>
  const actionSize=Math.max(2,Math.min(30*zoom,height-4)),actionInset=Math.min(2,Math.max(0,(height-actionSize)/2))
  const eligible=onEventDone&&!folder&&!item.event.reminder&&!isActualFreeTime(item)&&Boolean(item.event.checklistLinks?.length)&&!repeatsWithAncestors(item.event,events)
  return <div data-calendar-tags={calendarTagTokens(item)} className={'day-clock-card'+(slice?' is-list-slice':'')+(inline?' is-inline-time':'')+(height<30?' is-short':'')+(isFreeTimeRow(item)?' is-free-slot':'')+(done?' is-completed-free-time':'')} style={{...(isFreeTimeRow(item)?freeTimeAppearance:eventAppearance(eventColor(item.event,tags),item.event.reminder,eventTranslucent(item.event,tags))),'--week-action-size':actionSize+'px','--week-action-inset':actionInset+'px','--clock-small-font':Math.max(1,Math.min(10,height-2))+'px','--clock-small-line':Math.max(1,Math.min(12,height))+'px','--clock-title-lines':Math.max(1,Math.floor((height-(inline?10:26))/14))} as CSSProperties & Record<`--${string}`,string|number>}>
   {folder&&<button className="day-clock-disclosure" aria-label={(open?'Collapse folder ':'Expand folder ')+item.event.title} aria-expanded={open} onClick={toggle}><FolderChevron open={open}/></button>}
   <button className="day-clock-card-main" title={item.event.title+' · '+formatTimeCompact(item.start)+'–'+formatTimeCompact(item.end)} onClick={()=>folder?toggle?.():select(item)}><strong><span className="event-original-title">{item.event.title}</span></strong>{!slice&&<CompactEventTime start={item.start} end={item.end} title={item.event.title}/>}</button>
   {folder?<button type="button" className="day-clock-edit" aria-label={'Edit folder '+item.event.title} onClick={()=>onEventClick(item.event,item.start)}><EditIcon size={18}/></button>:eligible&&<CalendarDoneButton item={item} leaves={[item]} onDone={onEventDone!}/>}
  </div>
 }
 return <div ref={ref} className={'week-columns-view'+(!timeScale?' is-list':'')} data-ignore-week-swipe aria-label="Week calendar, days side by side"><div className="week-columns-grid week-columns-header">{timeScale&&<div className="week-shared-ruler-header"/>}{days.map(({day,groups})=><header key={toDateInput(day)} className="week-column-header"><button className={isToday(day)?'is-today':''} aria-label={'Open '+day.toDateString()} onClick={()=>onDayOpen(day)}><span>{day.toLocaleDateString('en-US',{weekday:'short'})}</span><strong>{day.getDate()}</strong></button>{groups.top.some(item=>item.event.allDay&&!hidden(item))&&<details className="week-column-all-day"><summary>All day</summary><div>{groups.top.filter(item=>item.event.allDay&&!hidden(item)).map(item=><button key={item.event.id} onClick={()=>select(item)}>{item.event.title}</button>)}</div></details>}</header>)}</div><div className="week-columns-grid">
  {timeScale&&<aside className="week-shared-ruler" aria-label="Week hours">{history&&<div className="week-column-history-slot"/>}<div style={{height:24*96*zoom,position:'relative'}}>{Array.from({length:24},(_,hour)=><span key={hour} style={{top:hour*96*zoom}}>{formatHour(hour)}</span>)}</div></aside>}
  {days.map(({day,groups})=><section className="week-column" data-week-column={toDateInput(day)} key={toDateInput(day)}>

   {timeScale?<DayTimeline folderAxis="below" compactHistory={history} day={day} now={now} zoom={zoom} rows={groups.top.filter(item=>!item.event.allDay)} hidden={hidden} childrenFor={item=>{const children=groups.children.get(folderOccurrenceKey(item))||[];return withFreeTime(children,children,item.start<day?day:item.start,item.end>addDays(day,1)?addDays(day,1):item.end)}} renderCard={renderCard} reminderStyle={item=>eventAppearance(eventColor(item.event,tags),true,eventTranslucent(item.event,tags))} onSelect={select} onSlot={minute=>{const start=new Date(day.getFullYear(),day.getMonth(),day.getDate(),Math.floor(minute/60),minute%60),end=new Date(+start+30*60000);onFreeTimeClick?.({event:{id:'free-time:'+minute,title:'Free time',description:'',allDay:false,tagIds:[],start:start.toISOString(),end:end.toISOString(),recurrence:{frequency:'none',interval:1,until:null}},start,end})}}/>:<div className="week-column-list">{withFreeTime(groups.top.filter(item=>!item.event.allDay),groups.top.filter(item=>!item.event.allDay),day,addDays(day,1)).filter(item=>!hidden(item)).map(item=>{const key=folderOccurrenceKey(item),folder=item.event.eventKind==='folder',open=opened.has(key),toggle=()=>setOpened(current=>{const next=new Set(current);if(next.has(key))next.delete(key);else next.add(key);return next});return <div key={key} className="week-column-list-item" data-list-start={item.start.getTime()} data-list-end={item.end.getTime()} style={{'--week-density':zoom} as CSSProperties}>{renderCard(item,{folder,open,toggle:folder?toggle:undefined,height:96*zoom})}{folder&&open&&<div className="week-column-list-contents" role="region" aria-label={item.event.title+' contents'}>{(groups.children.get(key)||[]).filter(child=>!hidden(child)).map(child=><div key={folderOccurrenceKey(child)} data-list-start={child.start.getTime()} data-list-end={child.end.getTime()}>{renderCard(child,{folder:false,open:false,height:64})}</div>)}</div>}</div>})}{toDateInput(day)===toDateInput(now)&&<ListCurrentTime day={day} now={now}/>}</div>}
  </section>)}
 </div></div>
}
