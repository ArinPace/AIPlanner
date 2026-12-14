import {shortListEvent} from '../lib/shortListEvent'
import {calendarTagTokens} from '../lib/tagHighlight'
import {useWeekColumns} from '../lib/weekColumns'
import {WeekColumnsView} from './WeekColumnsView'
import {useDesktopWeekScale} from '../lib/desktopWeekScale'
import {WeekTimeScaleDay} from './WeekTimeScaleDay'
import {FolderReveal} from './FolderReveal'
import {useRef,useState,useLayoutEffect,Fragment,type CSSProperties} from 'react'
import type {CalendarEvent,Occurrence,Tag} from '../types'
import {addDays,startOfDay,isToday,formatTimeCompact,toDateInput} from '../lib/dates'
import {occurrenceFolderGroups,folderOccurrenceKey} from '../lib/eventFolders'
import {eventAppearance} from '../lib/eventAppearance'
import {eventColor,eventTranslucent} from '../lib/colors'
import {occurrenceChecked} from '../lib/eventChecklist'
import {freeTimeAppearance,isFreeTimeRow} from '../lib/freeTime'
import {useWeekSwipe} from '../lib/useWeekSwipe'
function duration(minutes:number){const rounded=Math.round(minutes),h=Math.floor(rounded/60),m=rounded%60;return h&&m?`${h}h ${m}m`:h?`${h}h`:`${m}m`}
export function WeekCardsView({showFreeTime=true,visibleEventIds,cursor,occurrences,tags,zoom,listMode=false,onEventDone,onEventClick,onFreeTimeClick,onDayOpen,onNavigate,active}:{showFreeTime?:boolean;visibleEventIds?:ReadonlySet<string>;cursor:Date;occurrences:Occurrence[];tags:Tag[];zoom:number;listMode?:boolean;onEventDone?:(event:CalendarEvent,start:Date,checked?:boolean)=>Promise<string>;onEventClick:(event:CalendarEvent,start:Date)=>void;onFreeTimeClick?:(item:Occurrence)=>void;onDayOpen:(date:Date)=>void;onNavigate:(direction:-1|1)=>void;active:boolean}){
 const columns=useWeekColumns()
 const timeScale=useDesktopWeekScale().enabled&&!listMode
 const ref=useRef<HTMLDivElement>(null)
 const scrollLeader=useRef<{node:HTMLElement;time:number}|null>(null)
 const lead=(target:EventTarget|null)=>{const node=target instanceof Element?target.closest<HTMLElement>('.week-scale-scroll'):null;if(node)scrollLeader.current={node,time:performance.now()}}
 const scaleZoom=useRef(zoom);scaleZoom.current=zoom
 useLayoutEffect(()=>{if(timeScale&&!columns)ref.current?.querySelectorAll<HTMLElement>('.week-scale-scroll').forEach(node=>{node.scrollLeft=8*180*scaleZoom.current})},[timeScale,columns,cursor.getTime()])
 const [opened,setOpened]=useState<Set<string>>(()=>new Set())
 useWeekSwipe(ref,active&&!columns,onNavigate)
 if(columns)return <WeekColumnsView timeScale={!listMode} {...{cursor,occurrences,tags,zoom,visibleEventIds,showFreeTime,active,onEventDone,onEventClick,onFreeTimeClick,onDayOpen}}/>
 return <div ref={ref} className="week-card-view" onWheelCapture={event=>lead(event.target)} onTouchStartCapture={event=>lead(event.target)} onScrollCapture={event=>{const source=event.target;if(!(source instanceof HTMLElement)||!source.classList.contains('week-scale-scroll'))return;const previous=scrollLeader.current,now=performance.now();if(previous&&previous.node!==source&&now-previous.time<120)return;scrollLeader.current={node:source,time:now};ref.current?.querySelectorAll<HTMLElement>('.week-scale-scroll').forEach(node=>{if(node!==source&&Math.abs(node.scrollLeft-source.scrollLeft)>1)node.scrollLeft=source.scrollLeft})}} aria-label="Week calendar" style={{fontSize:14,'--week-density':zoom} as CSSProperties}>{Array.from({length:7},(_,i)=>addDays(startOfDay(cursor),i)).map(day=>{
  const next=addDays(day,1)
  const items=occurrences.filter(item=>item.start<next&&item.end>day).sort((a,b)=>Number(Boolean(b.event.allDay))-Number(Boolean(a.event.allDay))||a.start.getTime()-b.start.getTime()||a.event.title.localeCompare(b.event.title))
  const groups=occurrenceFolderGroups(items.filter(item=>item.event.eventKind!=='folder'||visibleEventIds===undefined||visibleEventIds.has(item.event.id)))
  function visibleCount(items:Occurrence[]):number{return items.reduce((sum,item)=>sum+1+(item.event.eventKind==='folder'&&opened.has(folderOccurrenceKey(item))?visibleCount(groups.children.get(folderOccurrenceKey(item))||[]):0),0)}
  const renderCard=(item:Occurrence,depth=0,includeChildren=true):React.ReactNode=>{
   const folder=item.event.eventKind==='folder',key=folderOccurrenceKey(item),expanded=folder&&opened.has(key),children=groups.children.get(key)||[]
   const filtered=(!showFreeTime&&isFreeTimeRow(item))||(visibleEventIds!==undefined&&!visibleEventIds.has(item.event.id)&&!item.event.id.startsWith('free-time:'))
   const done=!folder&&occurrenceChecked(item.event,item.start),from=item.start<day?day:item.start,to=item.end>next?next:item.end
   const cardStyle:CSSProperties&{'--week-folder-depth':number}={...(isFreeTimeRow(item)?freeTimeAppearance:eventAppearance(eventColor(item.event,tags),item.event.reminder,eventTranslucent(item.event,tags))),'--week-folder-depth':Math.min(depth,3)}
   return <Fragment key={item.event.id+'/'+item.start.toISOString()}><button type="button" key={item.event.id+'/'+item.start.toISOString()} data-calendar-tags={calendarTagTokens(item)} className={'week-event-card'+(!timeScale&&shortListEvent(item)?' is-list-slice':'')+(done?' is-completed':'')+(item.event.reminder?' is-reminder':'')+(filtered?' is-filtered':'')+(folder?' is-folder':'')+(depth?' is-nested':'')} aria-expanded={folder?expanded:undefined} aria-label={folder?(expanded?'Collapse folder ':'Expand folder ')+item.event.title:undefined} inert={filtered} aria-hidden={filtered?true:undefined} style={cardStyle} title={item.event.title} onClick={()=>{if(folder)setOpened(current=>{const next=new Set(current);if(next.has(key))next.delete(key);else next.add(key);return next});else if(item.event.id.startsWith('free-time:'))onFreeTimeClick?.(item);else onEventClick(item.event,item.start)}}><strong className="week-card-title">{folder&&<span className="week-folder-indicator" aria-hidden="true">{expanded?'▾':'▸'} <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M3 6h7l2 3h9v12H3V6Z"/></svg> </span>}{done&&<span>Free time · </span>}<span className={done?'completed-original-title':undefined}>{item.event.title||'(No title)'}</span></strong><span className="week-card-meta">{folder&&<span>{children.length} {children.length===1?'item':'items'}</span>}<span>{item.event.allDay?'All day':formatTimeCompact(from)+(item.event.reminder?'':'–'+formatTimeCompact(to))}</span>{!item.event.allDay&&<span>{item.event.reminder?'Reminder':duration(Math.max(1,(to.getTime()-from.getTime())/60000))}</span>}</span></button>{folder&&includeChildren&&<FolderReveal open={expanded} axis="horizontal" style={{'--week-folder-count':visibleCount(children)} as CSSProperties&{'--week-folder-count':number}}>{()=>children.map(child=>renderCard(child,depth+1))}</FolderReveal>}</Fragment>
  }
  return <section className={'week-card-day'+(isToday(day)?' is-today':'')} key={toDateInput(day)} data-week-day={toDateInput(day)}><button type="button" className="week-card-date" aria-label={'Open '+day.toLocaleDateString('en-US',{weekday:'long',month:'long',day:'numeric',year:'numeric'})} onClick={()=>onDayOpen(day)}><span>{day.toLocaleDateString('en-US',{weekday:'short'})}</span><strong>{day.getDate()}</strong></button>{timeScale?<WeekTimeScaleDay day={day} items={groups.top} zoom={zoom} showFreeTime={showFreeTime} hidden={item=>(!showFreeTime&&isFreeTimeRow(item))||(visibleEventIds!==undefined&&!visibleEventIds.has(item.event.id)&&!item.event.id.startsWith('free-time:'))} open={item=>opened.has(folderOccurrenceKey(item))} childrenFor={item=>groups.children.get(folderOccurrenceKey(item))||[]} renderCard={(item,nested)=>renderCard(item,nested?1:0,false)} onSelect={item=>item.event.id.startsWith('free-time:')?onFreeTimeClick?.(item):onEventClick(item.event,item.start)}/>:<div className="week-event-strip" data-ignore-week-swipe tabIndex={0} aria-label={'Events on '+day.toLocaleDateString('en-US',{month:'long',day:'numeric'})}>{groups.top.length?groups.top.map(item=>renderCard(item)):<span className="week-no-events">No events</span>}</div>}</section>
 })}{timeScale&&<div className="week-shared-scrollbar week-scale-scroll" data-ignore-week-swipe tabIndex={0} aria-label="Scroll all weekdays"><div style={{width:1440*3*zoom,height:1}}/></div>}</div>
}
