import {useLaptopLayout} from '../lib/useLaptopLayout'
import {ApiConnections} from './ApiConnections'
import {CalendarHistory} from './CalendarHistory'
import {NoteIcon} from './NoteIcons'
import {createPortal} from 'react-dom'
import {MiniCalendar} from './MiniCalendar'
import {isToday,isSameMonth,isSameYear,addDays} from '../lib/dates'
import {PlannerDate as Date} from '../lib/timezone'
import type {useCalendarDisplay} from '../lib/useCalendarDisplay'
import { useEffect, useRef, useState } from 'react'
import type { CalendarView } from '../types'
import { formatRangeLabel } from '../lib/dates'
import { SettingsPanel } from './SettingsPanel'
import { CalendarMark, ChevronIcon, MenuIcon, PlusIcon, SettingsIcon } from './Icons'

type HeaderProps = {
  blocked?:boolean
  calendarActive:boolean
  onCalendar:()=>void
  hideAgent?:boolean
  calendarDisplay:ReturnType<typeof useCalendarDisplay>
  tab: 'calendar' | 'files' | 'todo' | 'work' | 'agent' | 'screentime' | 'chat'
  onTabChange: (tab: 'calendar' | 'files' | 'todo' | 'work' | 'agent' | 'screentime' | 'chat') => void
  cursor: Date
  view: CalendarView
  zoom: number
  username: string
  onNavigate: (direction: -1 | 1) => void
  onDateChange: (date:Date)=>void
  onHome: () => void
  onToday: () => void
  onToggleSidebar: () => void
  onCreate: () => void
  onVisualZoomChange: (zoom: number) => void
  onLogout: () => void
}

export function Header({
  hideAgent=false,
  blocked=false,
  calendarActive,
  onCalendar,
  tab,
  onTabChange,
  cursor,
  view,
  zoom,
  username,
  onNavigate,
  onToday,
  onHome,
  onDateChange,
  onToggleSidebar,
  onCreate,
  onVisualZoomChange,
  onLogout,
  calendarDisplay,
}: HeaderProps) {
  const laptop=useLaptopLayout()
  const now=new Date()
  const weekStart=cursor,weekEnd=addDays(cursor,6)
  const currentPeriod=view==='day'?isToday(cursor):view==='week'?(now>=new Date(cursor.getFullYear(),cursor.getMonth(),cursor.getDate())&&now<new Date(weekEnd.getFullYear(),weekEnd.getMonth(),weekEnd.getDate()+1)):view==='month'?isSameMonth(cursor,now):isSameYear(cursor,now)
  const weekLabel=weekStart.toLocaleDateString('en-US',{month:'short',day:'numeric'})+'–'+weekEnd.toLocaleDateString('en-US',isSameMonth(weekStart,weekEnd)?{day:'numeric'}:{month:'short',day:'numeric'})
  const periodLabel=view==='day'?cursor.toLocaleDateString('en-US',{month:'short',day:'numeric'}):view==='month'?cursor.toLocaleDateString('en-US',{month:'short',year:'numeric'}):view==='year'?String(cursor.getFullYear()):weekLabel
  const [historyOpen,setHistoryOpen]=useState(false)
  const [apiConnectionsOpen,setApiConnectionsOpen]=useState(false)
  const pickerRef=useRef<HTMLDialogElement>(null)
  const dateButton=useRef<HTMLButtonElement>(null)
  const [pickerMonth,setPickerMonth]=useState(cursor)
  function positionDatePicker(){
    const picker=pickerRef.current,button=dateButton.current
    if(!picker?.open||!button)return
    const rect=button.getBoundingClientRect(),width=picker.getBoundingClientRect().width
    picker.style.left=Math.max(12,Math.min(rect.left,window.innerWidth-width-12))+'px'
    picker.style.top=rect.bottom+8+'px'
    picker.style.maxHeight=Math.max(80,window.innerHeight-rect.bottom-20)+'px'
  }
  function openDatePicker(){setPickerMonth(cursor);pickerRef.current?.showModal();pickerRef.current?.querySelector<HTMLButtonElement>('.mini-cal-day.is-selected')?.focus();positionDatePicker()}
  useEffect(()=>{
    let frame=0
    const resize=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(positionDatePicker)}
    window.addEventListener('resize',resize)
    return()=>{window.removeEventListener('resize',resize);cancelAnimationFrame(frame)}
  },[])
  function closeDatePicker(){pickerRef.current?.close();dateButton.current?.focus()}
  const [settingsOpen, setSettingsOpen] = useState(false)
  const settingsRef = useRef<HTMLDivElement>(null)
  useEffect(()=>{const handle=(event:Event)=>{const open=(event as CustomEvent).detail?.open;if(typeof open==='boolean')setSettingsOpen(open)};window.addEventListener('planner-client-settings',handle);return()=>window.removeEventListener('planner-client-settings',handle)},[])


  useEffect(() => {
    if (!settingsOpen) return
    function onPointer(event: MouseEvent) {
      if (settingsRef.current && !settingsRef.current.contains(event.target as Node) && !(event.target instanceof Element && event.target.closest('.settings-panel'))) {
        setSettingsOpen(false)
      }
    }
    document.addEventListener('mousedown', onPointer)
    return () => document.removeEventListener('mousedown', onPointer)
  }, [settingsOpen])

  return (
    <header inert={blocked} className={'app-header'+(tab === 'calendar' ? ' is-calendar' : ' is-workspace-header')+(!calendarActive?' has-calendar-return':'')}>
      <div className="header-left">
        <button type="button" className="desktop-home" aria-label="Flow home" onClick={onHome}><span className="flow-chat-logo desktop-brand-mark" aria-hidden="true"/></button>
        <button type="button" hidden={tab==='todo'||tab==='work'||tab==='screentime'} className="icon-btn menu-btn" title="Show or hide sidebar" aria-label="Toggle sidebar" onClick={onToggleSidebar}>
          <MenuIcon />
        </button>
        <div className="brand">
          <CalendarMark />
          <span className="brand-name">Flow</span>
        </div>
        <button type="button" hidden={tab !== 'calendar'} className="create-btn mobile-only" aria-label="Create event" title="Create event" onClick={onCreate}>
          <PlusIcon />
        </button>
        {!laptop&&<button type="button" className="desktop-header-action" aria-label="To-do" onClick={()=>onTabChange('todo')}><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="m7 12 3 3 7-7"/></svg><span>To-do</span></button>}
        <button type="button" className="desktop-header-action desktop-files" aria-label="Files" title="Files" aria-current={tab==='files'?'page':undefined} onClick={()=>onTabChange('files')}><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" aria-hidden="true"><path d="M3 8V6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8Z"/></svg><span>Files</span></button>
        {tab === 'calendar' && <div className="calendar-navigation calendar-date-navigation">
        <button type="button" className="icon-btn" aria-label="Previous" onClick={() => onNavigate(-1)}><ChevronIcon /></button>
        <button ref={dateButton} type="button" className={"today-btn"+(currentPeriod?" is-current-period":"")} aria-label={'Choose date: '+cursor.toLocaleDateString('en-US',{month:'long',day:'numeric',year:'numeric'})} aria-haspopup="dialog" onClick={openDatePicker}>{periodLabel}</button>
        <button type="button" className="icon-btn" aria-label="Next" onClick={() => onNavigate(1)}><ChevronIcon className="flip" /></button>
        </div>}
        {!calendarActive&&<div className="calendar-navigation desktop-calendar-return"><button type="button" className="desktop-header-action calendar-return-icon" aria-label="Back to Calendar" title="Calendar" onClick={onCalendar}><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 11h18"/></svg><span>Calendar</span></button></div>}
      </div>
      <div className={'header-center'+(view==='week'?' is-week':'')} hidden={true}>

        {tab === 'calendar' && <>

        <h1 className="range-title">{view==='week'?weekLabel+', '+weekEnd.getFullYear():formatRangeLabel(cursor, view)}</h1><span className="calendar-timezone" title="America/New_York ? adjusts for daylight saving">New York (ET)</span>
        </>}
      </div>

      <div className="header-right">
        {!hideAgent&&<button type="button" className={'header-agent-button'+(tab==='agent'?' is-active':'')} aria-current={tab==='agent'?'page':undefined} onClick={()=>onTabChange('agent')}>Agent</button>}
        <button type="button" hidden={tab!=='calendar'} className="icon-btn header-calendar-history" aria-label="Calendar history" title="Calendar history" aria-haspopup="dialog" onClick={()=>setHistoryOpen(true)}><NoteIcon name="history" size={20}/></button>
        <div className="settings-wrap" ref={settingsRef}>
          <button
            type="button"
            className={`icon-btn header-settings ${settingsOpen ? 'is-active' : ''}`}
            aria-label="Settings"
            aria-expanded={settingsOpen}
            onClick={() => setSettingsOpen((open) => !open)}
          >
            <SettingsIcon />
          </button>
          {settingsOpen && (tab==='calendar'&&!document.querySelector('.checklist-sheet[open]')?<SettingsPanel
              calendarDisplay={calendarDisplay}
              zoom={zoom}
              onLogout={onLogout}
              onZoomChange={onVisualZoomChange}
              onClose={() => setSettingsOpen(false)}
            />:createPortal(<div className="note-settings-host"><SettingsPanel
              calendarDisplay={calendarDisplay}
              zoom={zoom}
              onLogout={onLogout}
              onZoomChange={onVisualZoomChange}
              onClose={() => setSettingsOpen(false)}
            /></div>,document.querySelector('.checklist-sheet[open]')||document.body))}
        </div>
        <div className="user-chip">
          <span>{username}</span>
        </div>
        <button type="button" className="icon-btn header-api-connections" aria-label="Connect WHOOP or X API" title="API connections" aria-haspopup="dialog" onClick={()=>setApiConnectionsOpen(true)}><PlusIcon/></button>
      </div>
      {historyOpen&&<CalendarHistory onClose={()=>setHistoryOpen(false)}/>}
      {apiConnectionsOpen&&<ApiConnections onClose={()=>setApiConnectionsOpen(false)}/>}
      <dialog ref={pickerRef} className="header-date-picker" aria-label="Choose calendar date" onCancel={event=>{event.preventDefault();closeDatePicker()}} onClick={event=>{if(event.target===pickerRef.current){const rect=pickerRef.current.getBoundingClientRect();if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)closeDatePicker()}}}>
        <MiniCalendar cursor={pickerMonth} selectedDate={cursor} onMonthChange={setPickerMonth} onCursorChange={date=>{onDateChange(date);closeDatePicker()}}/>
        <div className="header-date-picker-actions"><button type="button" className="text-btn" onClick={()=>{onToday();closeDatePicker()}}>Go to today</button><button type="button" className="text-btn" onClick={closeDatePicker}>Close</button></div>
      </dialog>
    </header>
  )
}
