import {shortListEvent} from '../lib/shortListEvent'
import {BufferedDay} from './BufferedDay'
import {DayScrollAnchor} from './DayScrollAnchor'
import {CompactEventTime} from './CompactEventTime'
import {FreeTimeBlock} from './FreeTimeBlock'
import {calendarTagTokens} from '../lib/tagHighlight'
import {DayTimeline,type TimelineCardOptions} from './DayTimeline'
import {useMultiDayCount} from '../lib/useMultiDayCount'
import {useFolderItemCounts} from '../lib/folderItemCounts'
import {EditIcon} from './Icons'
import {useCalendarRowControls} from '../lib/calendarRowControls'
import {useFolderAnimations} from '../lib/folderAnimations'
import {FolderReveal} from './FolderReveal'
import {FolderChevron} from './FolderChevron'
import {useWeekSwipe} from '../lib/useWeekSwipe'
import {calendarIntensity} from '../lib/dayIntensity'
import {occurrenceChecked,repeatsWithAncestors} from '../lib/eventChecklist'
import {CalendarDoneButton} from './CalendarDoneButton'
import {durationHeight} from '../lib/calendarDisplay'
import { freeTimeAppearance, withFreeTime, isFreeTimeRow, type ScheduleRow } from '../lib/freeTime'
import { eventAppearance } from '../lib/eventAppearance'
import { PlannerDate as Date } from '../lib/timezone.js'
import { urgencyColor } from '../lib/urgencyColor'
import { memo,Fragment,useEffect,useLayoutEffect, useRef,useState,useMemo,type ReactNode,type CSSProperties } from 'react'
import {occurrenceFolderGroups,folderExpanded,folderOccurrenceKey} from '../lib/eventFolders'
import type { CalendarEvent, CalendarView, Occurrence, Tag } from '../types'
import { eventColor,eventTranslucent } from '../lib/colors'
import {
  addDays,
  endOfDay,
  formatHour,
  formatTimeCompact,
  getWeekDays,
  isToday,
  overlaps,
  startOfDay,
} from '../lib/dates'
import {layoutTimeCards} from '../lib/timeLayout'
import {PlanningButton} from './PlanningSettings'
import {toDateInput} from '../lib/dates'

type TimeGridViewProps = {
 intensityCalibration?: Partial<import('../lib/intensityCalibrationModel').IntensityCalibration>;
  visibleEventIds?:ReadonlySet<string>
  onFreeTimeClick?: (item:Occurrence)=>void
  showFreeTime?: boolean
  onVisibleDateChange?: (date: Date) => void
  agendaRange?:{start:Date;end:Date}
  onAgendaExtend?:(direction:-1|1)=>void
  onMultiDayDate?: (date: Date) => void
  onWeekNavigate?: (direction: -1 | 1) => void
  weekLayout?: 'list' | 'grid'
  showTimeMarkers?:boolean
  scaleToDuration?:boolean
  active?:boolean
  cursor: Date
  view: Extract<CalendarView, 'week' | 'day'>
  zoom: number
  busyOccurrences: Occurrence[]
  occurrences: Occurrence[]
  tags: Tag[]
  onSlotClick: (date: Date, allDay?: boolean) => void
  onEventDone: (event:CalendarEvent,start:Date,checked?:boolean)=>Promise<string>
  onEventClick: (event: CalendarEvent, occurrenceStart: Date) => void
}

const BASE_HOUR_HEIGHT = 48
const HOURS = Array.from({ length: 24 }, (_, index) => index)

function clipToDay(item: Occurrence, day: Date): { start: Date; end: Date } | null {
  const dayStart = startOfDay(day)
  const dayEnd = endOfDay(day)
  if (!overlaps(item.start, item.end, dayStart, dayEnd)) return null
  return {
    start: item.start < dayStart ? dayStart : item.start,
    end: item.end > dayEnd ? dayEnd : item.end,
  }
}

function TimeGridViewImplementation({ intensityCalibration,visibleEventIds, onFreeTimeClick, showFreeTime=true, onVisibleDateChange, agendaRange, onAgendaExtend, onMultiDayDate, onWeekNavigate, weekLayout = 'list', showTimeMarkers=false, scaleToDuration=false, active=true,cursor, view, zoom, occurrences, busyOccurrences, tags, onSlotClick, onEventClick, onEventDone }: TimeGridViewProps) {
  const multiDayCount=useMultiDayCount()
  const showItemCounts=useFolderItemCounts()
  const rowControls=useCalendarRowControls()
  const folderAnimations=useFolderAnimations()
  const continuousDay=view==='day'&&Boolean(agendaRange)
  const days=useMemo(()=>{
    if(agendaRange){const result:Date[]=[];for(let day=startOfDay(agendaRange.start);day<=agendaRange.end;day=addDays(day,1))result.push(day);return result}
    if(view==='day')return [startOfDay(cursor)]
    return weekLayout==='grid'?Array.from({length:multiDayCount},(_,index)=>addDays(startOfDay(cursor),index)):getWeekDays(cursor)
  },[agendaRange,cursor,view,weekLayout,multiDayCount])
  const intensityByDay=useMemo(()=>new Map(days.map(day=>[toDateInput(day),calendarIntensity(busyOccurrences,tags,startOfDay(day).getTime(),addDays(startOfDay(day),1).getTime(),intensityCalibration)])),[days,busyOccurrences,tags,intensityCalibration])
  const dayIntensity=(day:Date)=>intensityByDay.get(toDateInput(day))!
  const scrollRef = useRef<HTMLDivElement>(null)
  const weekScrollRef=useRef<HTMLDivElement>(null)
  useWeekSwipe(weekScrollRef, active && view === 'week' && !agendaRange && Boolean(onWeekNavigate), onWeekNavigate)
  const mobileNowRef=useRef<HTMLDivElement>(null)
  const [,setClockTick]=useState(0)
  useEffect(()=>{
    if(!active)return
    const timer=window.setInterval(()=>setClockTick(tick=>tick+1),30000)
    return()=>window.clearInterval(timer)
  },[active])
  const previousLayout = useRef<{key:string;hourHeight:number;gridWeek:boolean}|null>(null)
  const [optimisticDone,setOptimisticDone]=useState<Map<string,boolean>>(()=>new Map())
  const [completing,setCompleting]=useState<Set<string>>(()=>new Set())
  const completingTimers=useRef<ReturnType<typeof setTimeout>[]>([]),pendingCompletion=useRef(new Set<string>())
  useEffect(()=>()=>completingTimers.current.forEach(clearTimeout),[])
  const completionKey=(item:Occurrence)=>item.event.id+'/'+item.start.toISOString()
  const leafCompleted=(item:Occurrence)=>optimisticDone.get(completionKey(item))??occurrenceChecked(item.event,item.start)
  useEffect(()=>{
    setOptimisticDone(current=>{const next=new Map(current);for(const item of busyOccurrences){const key=completionKey(item);if(next.get(key)===occurrenceChecked(item.event,item.start))next.delete(key)}return next.size===current.size?current:next})
  },[busyOccurrences])
  const bodyRef=useRef<HTMLDivElement>(null)
  const [openedFolders,setOpenedFolders]=useState<Set<string>>(()=>new Set())
  const now=new Date(),grouped=useMemo(()=>occurrenceFolderGroups(continuousDay||(view==='week'&&weekLayout!=='grid')?busyOccurrences:occurrences),[continuousDay,view,weekLayout,busyOccurrences,occurrences]),busyGrouped=useMemo(()=>occurrenceFolderGroups(busyOccurrences),[busyOccurrences])
  const folderOpen=(item:Occurrence)=>folderExpanded(item,now.getTime(),openedFolders)
  const hiddenRow=(item:ScheduleRow)=>(!showFreeTime&&isFreeTimeRow(item))||(!item.freeTime&&visibleEventIds!==undefined&&!visibleEventIds.has(item.event.id))
  function folderChildren(item:Occurrence,day?:Date):ScheduleRow[]{
    const start=day&&startOfDay(day)>item.start?startOfDay(day):item.start
    const end=day&&addDays(startOfDay(day),1)<item.end?addDays(startOfDay(day),1):item.end
    const children=grouped.children.get(folderOccurrenceKey(item))||[]
    return withFreeTime(day?children.filter(child=>clipToDay(child,day)):children,busyGrouped.children.get(folderOccurrenceKey(item))||[],start,end)
  }
  function folderRows(item:Occurrence):number{return 1+(folderOpen(item)?folderChildren(item).reduce((count,child)=>count+(child.event.eventKind==='folder'?folderRows(child):1),0):0)}
  const toggleFolder=(item:Occurrence)=>setOpenedFolders(current=>{const next=new Set(current);if(next.has(folderOccurrenceKey(item)))next.delete(folderOccurrenceKey(item));else next.add(folderOccurrenceKey(item));return next})
  // Give short activities a readable row without expanding cards past their time bounds.
  const regularWeek = view === 'week' && weekLayout === 'grid'
  const agendaLayout=continuousDay||(view==='week'&&!regularWeek)||(view==='day'&&showTimeMarkers)
  const visibleDurations=agendaLayout||regularWeek?[]:grouped.top.filter(item=>item.event.eventKind!=='folder'&&!item.event.allDay&&!item.event.reminder&&days.some(day=>clipToDay(item,day))).map(item=>(item.end.getTime()-item.start.getTime())/60000).filter(minutes=>minutes>=1)
  const shortest=Math.min(30,...visibleDurations)
  const folderHeight=agendaLayout||regularWeek?0:Math.max(0,...grouped.top.filter(item=>item.event.eventKind==='folder').map(item=>folderRows(item)*36*3600000/Math.max(60000,item.end.getTime()-item.start.getTime())))
  const hourHeight = Math.round((regularWeek ? BASE_HOUR_HEIGHT : Math.max(BASE_HOUR_HEIGHT,Math.ceil(22*60/shortest),Math.ceil(folderHeight))) * zoom)

  const dayKey=toDateInput(cursor)
  const todayKey=toDateInput(now),mobileWeek=agendaLayout
  const containsToday=days.some(day=>toDateInput(day)===todayKey)
  useLayoutEffect(() => {
    if(!active)return
    const node = mobileWeek?weekScrollRef.current:scrollRef.current
    if (!node) return
    const key=[view,cursor.getTime(),dayKey,mobileWeek?'agenda':'grid',mobileWeek&&scaleToDuration,showTimeMarkers].join('/'),previous=previousLayout.current
    const keepGridPosition = regularWeek && previous?.gridWeek
    if(previous?.key!==key && !keepGridPosition){
      if(mobileWeek){
        const dayHeader=node.querySelector<HTMLElement>('[data-calendar-day="'+dayKey+'"]')
        const target=dayKey===todayKey?(mobileNowRef.current??dayHeader):dayHeader
        node.scrollTop=target?Math.max(0,node.scrollTop+target.getBoundingClientRect().top-node.getBoundingClientRect().top-(dayKey===todayKey?node.clientHeight*.25:0)):0
      }else{
        const current=new Date(),showNow=containsToday
        const target=showNow?(current.getHours()+current.getMinutes()/60)*hourHeight:8*hourHeight
        node.scrollTop=Math.max(0,target-(showNow?node.clientHeight*.25:16))
      }
    }else if(previous && !mobileWeek&&previous.hourHeight!==hourHeight){
      const midpoint=node.scrollTop+node.clientHeight/2
      node.scrollTop=midpoint/previous.hourHeight*hourHeight-node.clientHeight/2
    }
    previousLayout.current={key,hourHeight,gridWeek:regularWeek}
  }, [active,view,cursor,dayKey,todayKey,mobileWeek,hourHeight,containsToday,scaleToDuration,regularWeek,showTimeMarkers])

  const extensionRef=useRef(onAgendaExtend);extensionRef.current=onAgendaExtend
  const pendingExtension=useRef<boolean>(false)
  const agendaScrollIntent=useRef(false)
  const agendaMotion=useRef({top:0,time:0,speed:0})
  useEffect(()=>{agendaScrollIntent.current=false},[cursor,view])
  const rangeKey=days[0]?.toISOString()+'/'+days[days.length-1]?.toISOString()
  useLayoutEffect(()=>{
    const node=weekScrollRef.current
    if(!node)return
    agendaMotion.current={top:node.scrollTop,time:performance.now(),speed:0}
    pendingExtension.current=false
  },[rangeKey,cursor])
  const visibleDateCallback=useRef(onVisibleDateChange)
  visibleDateCallback.current=onVisibleDateChange
  useEffect(()=>{
    const node=weekScrollRef.current
    if(!active||!mobileWeek||!node)return
    let frame=0,last=''
    agendaMotion.current={top:node.scrollTop,time:performance.now(),speed:0}
    const sections=Array.from(node.querySelectorAll<HTMLElement>('[data-calendar-day]'))
    const report=()=>{
      frame=0
      const top=node.getBoundingClientRect().top+1
      let left=0,right=sections.length
      while(left<right){const middle=(left+right)>>>1;if(sections[middle].getBoundingClientRect().bottom<=top)left=middle+1;else right=middle}
      const section=sections[left]
      const key=section?.dataset.calendarDay
      if(key&&key!==last){last=key;visibleDateCallback.current?.(new Date(key+'T12:00:00'))}
      if(extensionRef.current&&agendaScrollIntent.current&&!pendingExtension.current){const dayHeight=sections[Math.min(left,sections.length-1)]?.offsetHeight||node.clientHeight,buffer=Math.max(node.clientHeight*6,dayHeight*3,Math.min(dayHeight*7,agendaMotion.current.speed*1800)),prepend=top-(sections[0]?.getBoundingClientRect().top??top)<buffer;if(prepend||(sections[sections.length-1]?.getBoundingClientRect().bottom??top)-(top+node.clientHeight)<buffer){pendingExtension.current=true;extensionRef.current(prepend?-1:1)}}
    }
    const scroll=()=>{const now=performance.now(),motion=agendaMotion.current,elapsed=now-motion.time;if(elapsed>0)motion.speed=Math.abs(node.scrollTop-motion.top)/elapsed;motion.top=node.scrollTop;motion.time=now;if(!frame)frame=requestAnimationFrame(report)}
    const touch=(event:TouchEvent)=>{agendaScrollIntent.current=event.touches.length===1}
    const wheel=(event:WheelEvent)=>{if(!event.ctrlKey&&!event.metaKey&&Math.abs(event.deltaY)>Math.abs(event.deltaX)){agendaScrollIntent.current=true}}
    node.addEventListener('touchstart',touch,{passive:true});node.addEventListener('wheel',wheel,{passive:true});node.addEventListener('scroll',scroll,{passive:true});frame=requestAnimationFrame(report)
    return()=>{node.removeEventListener('touchstart',touch);node.removeEventListener('wheel',wheel);node.removeEventListener('scroll',scroll);cancelAnimationFrame(frame)}
  },[active,mobileWeek,dayKey,rangeKey,cursor])

  const nowTop = ((now.getHours() * 60 + now.getMinutes()) / 60) * hourHeight
  const busyEvents = busyOccurrences.map(item => item.event)
  function completionLeaves(item: Occurrence, insideFolder = false): Occurrence[] {
    if (item.event.eventKind === 'folder') {
      const children = busyGrouped.children.get(folderOccurrenceKey(item)) || []
      const leaves = children.flatMap(child => completionLeaves(child, true))
      return insideFolder || leaves.some(leaf => leaf.event.checklistLinks?.length) ? leaves : []
    }
    return !repeatsWithAncestors(item.event, busyEvents) && (insideFolder || item.event.checklistLinks?.length) ? [item] : []
  }
  function completed(item: Occurrence): boolean {
    if (leafCompleted(item)) return true
    if (item.event.eventKind !== 'folder') return false
    const leaves = completionLeaves(item)
    return leaves.length > 0 && leaves.every(leafCompleted)
  }
  const appearance = (item: Occurrence) => {
    const original=eventAppearance(eventColor(item.event,tags),item.event.reminder,eventTranslucent(item.event,tags))
    return {...(completed(item)||('freeTime' in item&&item.freeTime)?freeTimeAppearance:original),'--completion-original-bg':original.background,'--completion-original-color':original.color} as CSSProperties & Record<`--${string}`,string>
  }
  const completionClass = (item: Occurrence) => (completed(item)?' is-completed-free-time':'')+(completing.has(completionKey(item))?' is-completing':'')
  async function saveCompletion(item:Occurrence,checked:boolean){
    const leaves=completionLeaves(item),keys=leaves.map(completionKey),key=completionKey(item)
    if(pendingCompletion.current.has(key))return 'Saving…'
    pendingCompletion.current.add(key)
    setOptimisticDone(current=>{const next=new Map(current);keys.forEach(key=>next.set(key,checked));return next})
    setCompleting(current=>{const next=new Set(current);if(checked)next.add(key);else next.delete(key);return next})
    completingTimers.current.push(setTimeout(()=>setCompleting(current=>{const next=new Set(current);next.delete(key);return next}),1600))
    try{return await onEventDone(item.event,item.start,checked)}catch(error){setOptimisticDone(current=>{const next=new Map(current);keys.forEach(key=>next.delete(key));return next});setCompleting(current=>{const next=new Set(current);next.delete(key);return next});throw error}finally{pendingCompletion.current.delete(key)}
  }
  const selectEvent=(item:ScheduleRow)=>completed(item)&&item.event.eventKind!=='folder'?void saveCompletion(item,false).catch(error=>window.alert(error instanceof Error?error.message:'Could not restore event.')):item.freeTime?(onFreeTimeClick?onFreeTimeClick(item):onSlotClick(item.start)):onEventClick(item.event,item.start)
  const titleContent=(item:Occurrence)=><><span className="event-free-label" aria-hidden={!completed(item)}>Free time · </span><span className="event-original-title">{item.event.title||'(No title)'}</span></>
  const doneButton=(item:Occurrence,checkbox=false)=>{
    const leaves=completionLeaves(item)
    const shown=leaves.map(leaf=>({...leaf,event:{...leaf.event,completedStarts:leafCompleted(leaf)?[...(leaf.event.completedStarts||[]),leaf.start.toISOString()]:(leaf.event.completedStarts||[]).filter(value=>Date.parse(value)!==leaf.start.getTime())}}))
    return <CalendarDoneButton checkbox={checkbox} item={item} leaves={shown} onDone={async(_event,_start,checked)=>saveCompletion(item,checked!==false)}/>
  }
  function dayFolderBody(item:Occurrence,day:Date):ReactNode{
    const open=folderOpen(item),children=(grouped.children.get(folderOccurrenceKey(item))||[]).filter(child=>clipToDay(child,day))
    return <><div className="folder-event-header"><button type="button" className="agenda-disclosure grid-folder-disclosure" aria-label={(open?'Collapse folder ':'Expand folder ')+item.event.title} aria-expanded={open} onClick={()=>toggleFolder(item)}><FolderChevron open={open}/></button><button type="button" className={"folder-grid-toggle"+completionClass(item)} onClick={()=>toggleFolder(item)} aria-expanded={open} style={appearance(item)}> {item.event.title}<small>{formatTimeCompact(item.start)}–{formatTimeCompact(item.end)}{showItemCounts&&<> · {children.length} {children.length===1?'item':'items'}</>}</small></button><button type="button" className="folder-pencil" style={appearance(item)} aria-label={'Edit folder '+item.event.title} onClick={()=>onEventClick(item.event,item.start)}><EditIcon size={18}/></button></div><FolderReveal open={open}>{()=><div className="folder-day-children">{folderChildren(item,day).map(child=>child.event.eventKind==='folder'?<div className="nested-day-folder" key={child.event.id}>{dayFolderBody(child,day)}</div>:<div key={child.event.id} className="calendar-task-with-actions"><button type="button" className={"event-chip folder-child-event"+completionClass(child)} onClick={()=>selectEvent(child)} style={appearance(child)}><span>{formatTimeCompact(child.start)}–{formatTimeCompact(child.end)}</span><strong className="event-title">{titleContent(child)}</strong></button>{!child.freeTime&&doneButton(child)}</div>)}</div>}</FolderReveal></>
  }
  function agendaRows(allItems:ScheduleRow[],day:Date,showNow:boolean,depth=0):ReactNode{
    const items=scaleToDuration?allItems:allItems.filter(item=>!hiddenRow(item))
    const currentFolder=items.find(item=>item.event.eventKind==='folder'&&item.start<=now&&now<item.end)
    const next=items.findIndex(item=>!item.event.allDay&&item.end>now)
    const marker=<div ref={mobileNowRef} className="mobile-week-now" role="img" aria-label={'Current time '+formatTimeCompact(now)}><span>Now · {formatTimeCompact(now)}</span></div>
    return <>{items.map((item,index)=>{
      const folder=item.event.eventKind==='folder',children=(grouped.children.get(folderOccurrenceKey(item))||[]).filter(child=>clipToDay(child,day)),open=folder&&folderOpen(item)
      const rowAppearance=appearance(item),slice=shortListEvent(item)
      const filtered=hiddenRow(item)
      const eligible=!folder&&!item.freeTime&&completionLeaves(item).length>0
      const row=item.freeTime?<div className="agenda-free-gap"><FreeTimeBlock item={item} onClick={()=>selectEvent(item)}/></div>:<div data-calendar-tags={calendarTagTokens(item)} className={'agenda-grid-row'+(slice?' is-list-slice':'')+completionClass(item)+(eligible?' has-completion':'')+(folder?' is-folder-row':'')+(depth?' is-nested':'')+(filtered?' is-filtered':'')+(rowControls==='left'?' has-left-controls':'')} style={{...rowAppearance,background:depth?'transparent':rowAppearance.background,'--agenda-row-border':('border' in rowAppearance?rowAppearance.border:'none'),'--agenda-row-fill':rowAppearance.background==='transparent'?'var(--bg)':rowAppearance.background} as CSSProperties & {[key:`--${string}`]:string|number|undefined}} data-depth={depth} inert={filtered} aria-hidden={filtered?true:undefined}>
        <div className="agenda-indent">{depth>0&&<span className="agenda-tree-line" aria-hidden="true"/>}{folder?<button type="button" className="agenda-disclosure" aria-label={(open?'Collapse folder ':'Expand folder ')+item.event.title} aria-expanded={Boolean(open)} onClick={()=>toggleFolder(item)}><FolderChevron open={Boolean(open)}/></button>:rowControls==='left'?(eligible?doneButton(item,true):<span className="agenda-event-bullet" aria-hidden="true"/>):null}</div>
        <button type="button" className={'event-chip mobile-week-event'+(slice?' is-list-slice':'')+(folder?' is-folder':'')+completionClass(item)} style={{...(depth?rowAppearance:{}),...(scaleToDuration&&(view==='week'||continuousDay)&&depth===0?{height:folder&&open&&!item.event.allDay&&!item.event.reminder?Math.max(40,40*zoom):durationHeight(item,'week',zoom,startOfDay(day).getTime(),addDays(startOfDay(day),1).getTime())}:{}),...(slice?{height:24*zoom}:{}),...(folder?{transition:folderAnimations?'height 480ms cubic-bezier(.25,.1,.25,1)':'none'}:{})}} title={item.event.title} aria-expanded={folder?Boolean(open):undefined} onClick={()=>folder?toggleFolder(item):selectEvent(item)}>
          {!slice&&<span className="mobile-week-time">{item.event.allDay?(item.event.reminder?'Reminder':'All day'):item.event.reminder?formatTimeCompact(item.start):formatTimeCompact(item.start)+'–'+formatTimeCompact(item.end)}</span>}
          <span className="event-title">{item.event.urgency!=null&&<span className="event-urgency-badge" style={urgencyColor(item.event.urgency)}>{item.event.urgency}</span>}{titleContent(item)}</span>
          {folder&&showItemCounts&&<small className="folder-event-count">{children.length} {children.length===1?'item':'items'}</small>}
        </button>
        {folder&&<button type="button" className="folder-pencil" style={rowAppearance} aria-label={'Edit folder '+item.event.title} onClick={()=>onEventClick(item.event,item.start)}><EditIcon size={18}/></button>}
        {eligible&&rowControls==='right'&&<div className="agenda-primary-action">{doneButton(item)}</div>}
      </div>
      return <Fragment key={item.event.id+item.start.toISOString()}>{showNow&&!currentFolder&&index===next&&marker}{folder?<div className={'agenda-event-folder'+(filtered?' is-filtered-folder':'')} inert={filtered} aria-hidden={filtered?true:undefined}>{row}<FolderReveal open={Boolean(open)}>{()=><div className="folder-agenda-children">{children.length?agendaRows(folderChildren(item,day),day,showNow&&currentFolder===item,depth+1):<><p className="quiet">No visible events in this folder.</p>{showNow&&currentFolder===item&&marker}</>}</div>}</FolderReveal></div>:row}</Fragment>
    })}{showNow&&!currentFolder&&next===-1&&marker}</>
  }

  function clockCard(item:ScheduleRow,{folder,open,toggle,height}:TimelineCardOptions){
    if(item.freeTime)return <FreeTimeBlock item={item} onClick={()=>selectEvent(item)}/>
    return <div data-calendar-tags={calendarTagTokens(item)} className={'day-clock-card'+(completed(item)||isFreeTimeRow(item)?' is-free-slot':'')+completionClass(item)+(height<30?' is-short':'')+(height<44?' is-inline-time':'')} style={{...appearance(item),'--clock-small-font':Math.max(1,Math.min(10,height-2))+'px','--clock-small-line':Math.max(1,Math.min(12,height))+'px','--clock-title-lines':Math.max(1,Math.floor((height-(height>=44?26:height<30?0:10))/(height<30?12:14))) } as CSSProperties}>
      {folder&&<button type="button" className="day-clock-disclosure" aria-label={(open?'Collapse folder ':'Expand folder ')+item.event.title} aria-expanded={open} onClick={toggle}><FolderChevron open={open}/></button>}
      <button type="button" className="day-clock-card-main" title={item.event.title+' · '+formatTimeCompact(item.start)+'–'+formatTimeCompact(item.end)} onClick={()=>folder?toggle?.():selectEvent(item)}>
        <strong title={item.event.title}>{item.event.urgency!=null&&<span className="event-urgency-badge" style={urgencyColor(item.event.urgency)}>{item.event.urgency}</span>}{titleContent(item)}</strong>{item.event.allDay?<small>All day</small>:<CompactEventTime start={item.start} end={item.end} title={item.event.title}/>}
      </button>
      {folder&&height>=24?<button type="button" className="day-clock-edit" aria-label={'Edit folder '+item.event.title} onClick={()=>onEventClick(item.event,item.start)}><EditIcon size={16}/></button>:!item.freeTime&&!item.event.reminder&&height>=36?doneButton(item):null}
    </div>
  }

  return (
    <div ref={weekScrollRef} data-calendar-mode={view} data-layout={mobileWeek?'agenda':'grid'} className={`time-view-scroll ${mobileWeek ? 'has-mobile-week' : regularWeek ? 'week-time-grid' : ''}`}>
      {mobileWeek && <DayScrollAnchor scrollRef={weekScrollRef} navigationKey={view+'/'+cursor.getTime()} rangeKey={rangeKey} className={'mobile-week'+(scaleToDuration?' is-duration-scaled':'')}>
        {days.map(day => {
          const items = withFreeTime(grouped.top.filter(item => clipToDay(item, day)), busyGrouped.top, startOfDay(day), addDays(startOfDay(day),1))
          return <section className="mobile-week-day" data-calendar-day={toDateInput(day)} key={day.toISOString()}>
            <div className="mobile-week-heading">
              <h3 className={isToday(day) ? 'is-today' : ''}>{day.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })}</h3>
              <PlanningButton date={toDateInput(day)} intensity={dayIntensity(day).score} summary={dayIntensity(day).summary}/>
              <button type="button" className="text-btn" aria-label={'Add event on ' + day.toDateString()} onClick={() => onSlotClick(startOfDay(day), true)}>+</button>
            </div>
            {items.length === 0 && <p className="mobile-week-empty">No events</p>}
            {showTimeMarkers?<BufferedDay height={24*96*zoom+40+items.filter(item=>item.event.allDay&&!item.event.reminder&&!hiddenRow(item)).length*44} initiallyVisible={Math.abs(day.getTime()-cursor.getTime())<3*86400000}>{()=> <DayTimeline day={day} now={now} zoom={zoom} rows={items} hidden={hiddenRow} available={item=>completed(item)||isFreeTimeRow(item)} childrenFor={item=>folderChildren(item,day)} renderCard={clockCard} reminderStyle={appearance} onSelect={selectEvent} onSlot={minute=>onSlotClick(new Date(day.getFullYear(),day.getMonth(),day.getDate(),Math.floor(minute/60),minute%60))} nowRef={mobileNowRef}/>}</BufferedDay>:agendaRows(items,day,isToday(day))}
          </section>
        })}
      </DayScrollAnchor>}
      {regularWeek&&onMultiDayDate&&<nav className="multi-day-strip" aria-label="Choose multi-day start">{Array.from({length:7},(_,index)=>addDays(startOfDay(cursor),index-2)).map(day=><button type="button" key={toDateInput(day)} aria-label={day.toLocaleDateString('en-US',{weekday:'long',month:'long',day:'numeric',year:'numeric'})} aria-pressed={toDateInput(day)===toDateInput(cursor)} className={days.some(shown=>toDateInput(shown)===toDateInput(day))?'in-range':''} onClick={()=>onMultiDayDate(day)}><small>{day.toLocaleDateString('en-US',{weekday:'narrow'})}</small><span>{day.getDate()}</span></button>)}</nav>}
      {!mobileWeek&&<div className={`time-view is-${view}`}>
      {!regularWeek&&<div className={`time-header days-${days.length}`}>
        <div className="gutter" />
        {days.map((day) => (
          <div key={day.toISOString()} className={`time-day-head ${isToday(day) ? 'is-today' : ''}`}>
            <span className="dow">{day.toLocaleDateString(undefined, { weekday: 'short' }).toUpperCase()}</span>
            {view==='week'?<PlanningButton date={toDateInput(day)} dayNumber={day.getDate()} intensity={dayIntensity(day).score} summary={dayIntensity(day).summary}/>:<><span className="num">{day.getDate()}</span><PlanningButton date={toDateInput(day)} intensity={dayIntensity(day).score} summary={dayIntensity(day).summary}/></>}
          </div>
        ))}
      </div>}

      <div className={`all-day-row days-${days.length}`}>
        <div className="gutter">All day</div>
        {days.map((day) => {
          const items = occurrences.filter((item) => item.event.allDay && (!regularWeek||item.event.eventKind!=='folder') && clipToDay(item, day))
          return (
            <div key={day.toISOString()} className="all-day-cell" onClick={() => onSlotClick(startOfDay(day), true)}>
              {items.map((item) => {
                const color = eventColor(item.event, tags)
                return (
                  <button
                    key={`${item.event.id}-${item.start.toISOString()}`}
                    type="button"
                    className={`event-chip ${item.event.reminder?'reminder-event':''}`}
                    style={eventAppearance(color,item.event.reminder,eventTranslucent(item.event,tags))}
                    onClick={(event) => {
                      event.stopPropagation()
                      onEventClick(item.event, item.start)
                    }}
                  >
                    <span className="event-title">{item.event.urgency!=null && <span className="event-urgency-badge" style={urgencyColor(item.event.urgency)} aria-label={'Urgency '+item.event.urgency}>{item.event.urgency}</span>}{titleContent(item)}</span>
                  </button>
                )
              })}
            </div>
          )
        })}
      </div>

      <div className="time-scroll" ref={scrollRef}>
        <div ref={bodyRef} className={`time-body days-${days.length}`} style={{ height: 24 * hourHeight, marginBottom: regularWeek?0:90 }}>
          <div className="hours">
            {HOURS.map((hour) => (
              <div key={hour} className="hour-label" style={{ height: hourHeight }}>
                {hour === 0 ? '' : formatHour(hour)}
              </div>
            ))}
          </div>

          {days.map((day) => {
            const dayEvents = (regularWeek?occurrences.filter(item=>item.event.eventKind!=='folder'):grouped.top).filter(item => !item.event.allDay && clipToDay(item, day))
            const timed: ScheduleRow[] = regularWeek ? dayEvents : withFreeTime(dayEvents, busyGrouped.top, startOfDay(day), addDays(startOfDay(day),1))
            const laidOut = layoutTimeCards(timed.map(item=>{
              const clipped=clipToDay(item,day)!
              const top=(clipped.start.getHours()*60+clipped.start.getMinutes()+clipped.start.getSeconds()/60)/60*hourHeight
              const endMinutes=clipped.end.getTime()===addDays(startOfDay(day),1).getTime()?1440:clipped.end.getHours()*60+clipped.end.getMinutes()+clipped.end.getSeconds()/60
              const startMinutes=clipped.start.getHours()*60+clipped.start.getMinutes()+clipped.start.getSeconds()/60
              const height=Math.max((endMinutes-startMinutes)/60*hourHeight,regularWeek?14:1)
              const key=day.toDateString()+'/'+item.event.id+'/'+item.start.toISOString()
              return {item,key,top,height,bottom:top+height}
            }))
            const showNow = isToday(day)

            return (
              <div key={day.toISOString()} className="day-col">
                {HOURS.map((hour) => (
                  <button
                    key={hour}
                    type="button"
                    className="hour-slot"
                    style={{ height: hourHeight }}
                    aria-label={`${formatHour(hour)} on ${day.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })}`}
                    onClick={() =>
                      onSlotClick(new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour, 0, 0, 0))
                    }
                  />
                ))}

                {showNow && <div className="now-line" style={{ top: nowTop }} />}

                {laidOut.map(({item,key,top,height,col,cols}) => {
                  const width = `calc((100% - 8px) / ${cols})`
                  const left = `calc(4px + ${col} * (100% - 8px) / ${cols})`
                  const color = completed(item) ? '#000' : eventColor(item.event, tags)

                  if(item.event.eventKind==='folder'){
                    return <div key={key} className={'timed-event-folder'+(folderOpen(item)?' is-expanded':' is-collapsed')} style={{top,height,width,left,...appearance(item),borderColor:completed(item)?'var(--calendar-free-border, #000)':eventAppearance(color,false,eventTranslucent(item.event,tags)).background}}>{dayFolderBody(item,day)}</div>
                  }

                  return (
                    <div key={`${item.event.id}-${item.start.toISOString()}`} className="timed-event-with-actions" style={{top,height,width,left}}><button
                      type="button"
                      className={`timed-event ${item.event.reminder?'reminder-event':''} ${height<32?'is-short':''} ${height<14?'is-tiny':''}`+completionClass(item)}
                      data-layout-key={key}
                      title={`${item.event.reminder?'Reminder: ':''}${item.event.title} - ${formatTimeCompact(item.start)}${item.event.reminder?'':' - '+formatTimeCompact(item.end)}`}
                      style={{
                        top:0,
                        height,
                        minHeight:0,
                        maxHeight:height,
                        width:'100%',
                        left:0,
                        ...appearance(item),
                      }}
                      onClick={() => selectEvent(item)}
                    >
                      <span className="event-title">
                        {item.event.urgency!=null && <span className="event-urgency-badge" style={urgencyColor(item.event.urgency)} aria-label={'Urgency '+item.event.urgency}>{item.event.urgency}</span>}
                        {titleContent(item)}
                      </span>
                      <span className="event-time">{item.event.reminder?'Reminder \u00b7 '+formatTimeCompact(item.start):formatTimeCompact(item.start)+' \u2013 '+formatTimeCompact(item.end)}</span>
                    </button>{!regularWeek&&!item.freeTime&&!item.event.reminder&&doneButton(item)}</div>
                  )
                })}
              </div>
            )
          })}
        </div>
      </div>
    </div>}</div>
  )
}

export const TimeGridView=memo(TimeGridViewImplementation)
