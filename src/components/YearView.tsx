import {PlannerDate as Date,APP_TIME_ZONE} from '../lib/timezone.js'
import {memo,useEffect,useLayoutEffect,useMemo,useRef,useState,type Ref} from 'react'
import type {CalendarEvent,Tag} from '../types'
import {yearIndicatorEvents,yearColorIndex} from '../lib/yearCalendar'
import {getMonthGrid,isSameMonth,isToday,WEEKDAYS_SHORT} from '../lib/dates'

type YearViewProps={onVisibleDateChange?:(date:Date)=>void;cursor:Date;events:CalendarEvent[];tags:Tag[];hiddenTagIds:Set<string>;onMonthOpen:(date:Date)=>void;onDayOpen:(date:Date)=>void}
const dayFormat=new Intl.DateTimeFormat(undefined,{weekday:'long',month:'long',day:'numeric',year:'numeric',timeZone:APP_TIME_ZONE})
const monthFormat=new Intl.DateTimeFormat(undefined,{month:'long',year:'numeric',timeZone:APP_TIME_ZONE})
const empty={segments:[]}
const YearMonth=memo(function YearMonth({year,month,active,events,tags,hiddenTagIds,onMonthOpen,onDayOpen,monthRef}:{year:number;month:number;active:boolean;events:CalendarEvent[];tags:Tag[];hiddenTagIds:Set<string>;onMonthOpen:YearViewProps['onMonthOpen'];onDayOpen:YearViewProps['onDayOpen'];monthRef?:Ref<HTMLElement>}){
 const cursor=useMemo(()=>new Date(year,month,1),[year,month])
 const days=useMemo(()=>getMonthGrid(cursor),[cursor])
 const summaries=useMemo(()=>active?yearColorIndex(cursor,new Date(year,month+1,1),events,tags,hiddenTagIds):null,[active,cursor,year,month,events,tags,hiddenTagIds])
 return <section ref={monthRef} data-visible-year={year} data-month-key={year+'-'+month} data-colors-loaded={Boolean(summaries)} className="year-month">
  <button type="button" className="year-month-title" onClick={()=>onMonthOpen(cursor)}>{monthFormat.format(cursor)}</button>
  <div className="year-month-grid">{WEEKDAYS_SHORT.map((day,index)=><span key={index} className="year-dow">{day}</span>)}{days.map(day=>{
   const outside=!isSameMonth(day,cursor),today=isToday(day),summary=outside?empty:summaries?.get(+day)||empty
   const label=dayFormat.format(day)+(summary.segments.length?' — '+summary.segments.map(segment=>segment.label).join(', '):'')
   return <button key={+day} type="button" className={['year-day',outside?'is-outside':'',today?'is-today':'',summary.segments.length?'has-events':''].join(' ')} onClick={()=>onDayOpen(day)} aria-label={label} title={label}><span>{day.getDate()}</span>{summary.segments.length>0&&<span className="year-event-bar" aria-hidden="true">{summary.segments.map(segment=><span key={segment.color} style={{backgroundColor:segment.color}}/>)}</span>}</button>
  })}</div>
 </section>
})
export function YearView({onVisibleDateChange,cursor,events,tags,hiddenTagIds,onMonthOpen,onDayOpen}:YearViewProps){
 const year=cursor.getFullYear(),currentMonth=new Date().getMonth()
 const [years,setYears]=useState({start:year-1,end:year+1})
 const [active,setActive]=useState(()=>new Set([year+'-'+currentMonth]))
 const indicators=useMemo(()=>yearIndicatorEvents(events),[events])
 const months=useMemo(()=>Array.from({length:(years.end-years.start+1)*12},(_,index)=>({year:years.start+Math.floor(index/12),month:index%12})),[years])
 const viewRef=useRef<HTMLDivElement>(null),currentMonthRef=useRef<HTMLElement>(null),frame=useRef(0)
 const anchor=useRef<{key:string;top:number}|null>(null)
 useLayoutEffect(()=>{const view=viewRef.current,month=currentMonthRef.current;if(view&&month)view.scrollTop+=month.getBoundingClientRect().top-view.getBoundingClientRect().top},[year,currentMonth])
 useLayoutEffect(()=>{const view=viewRef.current,saved=anchor.current;if(!view||!saved)return;const month=view.querySelector<HTMLElement>(`[data-month-key="${saved.key}"]`);if(month)view.scrollTop+=month.getBoundingClientRect().top-view.getBoundingClientRect().top-saved.top;anchor.current=null},[years])
 useEffect(()=>{
  const view=viewRef.current;if(!view)return
  const observer=new IntersectionObserver(entries=>{const keys=entries.filter(entry=>entry.isIntersecting).map(entry=>(entry.target as HTMLElement).dataset.monthKey!);if(keys.length)setActive(previous=>keys.every(key=>previous.has(key))?previous:new Set([...previous,...keys]))},{root:view,rootMargin:'400px 0px'})
  view.querySelectorAll('[data-month-key]').forEach(node=>observer.observe(node));return()=>observer.disconnect()
 },[years])
 useEffect(()=>()=>{if(frame.current)cancelAnimationFrame(frame.current)},[])
 const scroll=()=>{if(frame.current)return;frame.current=requestAnimationFrame(()=>{
  frame.current=0;const view=viewRef.current;if(!view||anchor.current)return
  const top=view.getBoundingClientRect().top,month=Array.from(view.querySelectorAll<HTMLElement>('[data-month-key]')).find(node=>node.getBoundingClientRect().bottom>top+40)
  if(month?.dataset.visibleYear)onVisibleDateChange?.(new Date(Number(month.dataset.visibleYear),0,1))
  if(!month)return
  const direction=view.scrollTop<200?-1:view.scrollHeight-view.scrollTop-view.clientHeight<400?1:0
  if(direction){
   const nodes=Array.from(view.querySelectorAll<HTMLElement>('[data-month-key]'))
   const firstYearEnd=nodes.filter(node=>Number(node.dataset.visibleYear)===years.start).at(-1)?.getBoundingClientRect().bottom??top
   const lastYearStart=nodes.find(node=>Number(node.dataset.visibleYear)===years.end)?.getBoundingClientRect().top??view.getBoundingClientRect().bottom
   anchor.current={key:month.dataset.monthKey!,top:month.getBoundingClientRect().top-top}
   setYears(value=>direction>0?{start:value.start+(firstYearEnd<top?1:0),end:value.end+1}:{start:value.start-1,end:value.end-(lastYearStart>view.getBoundingClientRect().bottom?1:0)})
  }
 })}
 return <div className="year-view" ref={viewRef} onScroll={scroll}>{months.map(value=><YearMonth key={value.year+'-'+value.month} {...value} active={active.has(value.year+'-'+value.month)} events={indicators} tags={tags} hiddenTagIds={hiddenTagIds} onMonthOpen={onMonthOpen} onDayOpen={onDayOpen} monthRef={value.year===year&&value.month===currentMonth?currentMonthRef:undefined}/>)}</div>
}
