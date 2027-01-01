import {FlowConnectSync} from './components/FlowConnectSync'
import {checklistTagId,checklistTabName} from './lib/checklistPages'
import {syncChecklistTags} from './lib/api'
import {useChecklistPages} from './lib/useChecklistPages'
import {CompletionToast} from './components/CompletionToast'
import {previewCompletes} from './lib/checklistPreview'
import {useLatestCallback} from './lib/useLatestCallback'
import {usesPhoneLayout} from './lib/platform'
import {mergeCalendarCompletion} from './lib/mergeCalendarCompletion'
import {FlowLoading} from './components/FlowLoading'
import {useIntensityCalibration} from './lib/intensityCalibration'
import {CombinedChecklist} from './components/CombinedChecklist'
import {occurrenceChecked,repeatsWithAncestors} from './lib/eventChecklist'
import {ChecklistSheet} from './components/ChecklistSheet'
import {WeekCardsView} from './components/WeekCardsView'
import {FREE_TIME_TAG_ID} from './lib/freeTime'
import {BottomWorkspaceNav} from './components/BottomWorkspaceNav'
import {completeCalendarBlock} from './lib/api'
import {DeviceControlSync} from './components/DeviceControlSync'
import {subscriptionChatRequest} from './lib/api'
import {applyTheme,readTheme} from './lib/theme'
import {useCalendarDisplay} from './lib/useCalendarDisplay'
import {MainChatBubble} from './components/MainChatBubble'
import {TaskNotificationSync} from './components/TaskNotificationSync'
import {taskScreenTimeWindow,type TaskScreenTimeWindow} from './lib/taskScreenTime'
import {verifyFreeTimeRequest, type TaskFeedback, type TaskTimeResult} from './lib/widgetTaskFeedback'
import {WidgetTaskFeedback} from './components/WidgetTaskFeedback'
import {ScreenTimePanel} from './components/ScreenTimePanel'
import {RECOVERY_TAB} from './lib/attachmentRecovery'
import { PlannerDate as Date } from './lib/timezone.js'
import { startTransition, useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { FilesView } from './components/FilesView'
import { AgentView } from './components/AgentView'
import { EventModal } from './components/EventModal'
import { Header } from './components/Header'
import { LoginScreen } from './components/LoginScreen'
import { MonthView } from './components/MonthView'
import { Sidebar } from './components/Sidebar'
import { TimeGridView } from './components/TimeGridView'
import { YearView } from './components/YearView'
import { adoptCalendarRevision, emptyCalendar, getSession, getToken, loadCalendar, loadCalendarUpdate, logout, saveCalendar, setToken } from './lib/api'
import { isEventVisible } from './lib/colors'
import {eventType,type ScheduleType} from './lib/eventType'
import {saveEventGroup,removeEventSeries,removeEventOccurrence,removeTaggedEvents,detachEventOccurrence} from './lib/eventFolders'
import {
  addDays,
  addMonths,
  addYears,
  combineDateAndTime,
  endOfDateInput,
  startOfDateInput,
  toDateInput,
  toTimeInput,
  visibleRange,
} from './lib/dates'
import { expandEvents } from './lib/recurrence'
import { createId } from './lib/storage'
import { useCalendarPinch } from './lib/useCalendarPinch'
import { useVmActivity } from './lib/useVmActivity'
import { clampZoom, DEFAULT_ZOOM, ZOOM_STEP } from './lib/zoom'
import type { Occurrence, CalendarEvent, CalendarView, EventDraft, StoredState, Tag } from './types'

function emptyRecurrence() {
  return { frequency: 'none' as const, interval: 1, until: null }
}
function calendarFingerprint(state: StoredState) {
  return JSON.stringify({ events: state.events, tags: state.tags, hiddenTagIds: state.hiddenTagIds, zoom: clampZoom(state.zoom ?? DEFAULT_ZOOM) })
}

function draftFromPreset(date: Date, options?: { timed?: boolean; allDay?: boolean }): EventDraft {
  const allDay = Boolean(options?.allDay)
  const start = options?.timed
    ? date
    : new Date(date.getFullYear(), date.getMonth(), date.getDate(), 9, 0, 0, 0)
  const end = new Date(start.getTime() + 60 * 60 * 1000)
  return {
    title: '',
    scheduleType:'fixed',
    description: '',
    date: toDateInput(start),
    endDate: toDateInput(allDay ? start : end),
    startTime: toTimeInput(start),
    endTime: toTimeInput(end),
    allDay,
    tagIds: [],
    recurrence: emptyRecurrence(),
  }
}

function draftFromEvent(event: CalendarEvent): EventDraft {
  const start = new Date(event.start)
  const end = new Date(event.end)
  return {
    reminder: event.reminder,
    eventKind:event.eventKind,
    scheduleType:eventType(event),
    difficulty: event.difficulty,
    urgency: event.urgency,
    title: event.title,
    description: event.description,
    date: toDateInput(start),
    endDate: toDateInput(end),
    startTime: toTimeInput(start),
    endTime: toTimeInput(end),
    allDay: event.allDay,
    tagIds: [...event.tagIds],
    recurrence: { ...event.recurrence },
  }
}

function eventFromDraft(draft: EventDraft, id: string): CalendarEvent {
  const start = draft.allDay ? startOfDateInput(draft.date) : combineDateAndTime(draft.date, draft.startTime)
  const end = draft.reminder && !draft.allDay ? new Date(start.getTime()+1) : draft.allDay ? endOfDateInput(draft.reminder?draft.date:draft.endDate) : combineDateAndTime(draft.endDate, draft.endTime)
  return {
    id,
    eventKind:draft.eventKind,
    scheduleType:draft.scheduleType||'fixed',
    reminder: Boolean(draft.reminder),
    ...(draft.difficulty===undefined?{}:{difficulty:draft.difficulty}),
    ...(draft.urgency===undefined?{}:{urgency:draft.urgency}),
    title: draft.title.trim(),
    description: draft.description.trim(),
    start: start.toISOString(),
    end: end.toISOString(),
    allDay: draft.allDay,
    tagIds: draft.tagIds,
    recurrence: {
      frequency: draft.recurrence.frequency,
      ...(draft.recurrence.frequency==='custom'?{...(draft.recurrence.customMode==='monthdates'?{customMode:'monthdates' as const,monthDays:[...new Set(draft.recurrence.monthDays||[])].sort((a,b)=>a-b)}:{weekdays:[...new Set(draft.recurrence.weekdays||[])].sort(),...(draft.recurrence.weekStartsOn===undefined?{}:{weekStartsOn:draft.recurrence.weekStartsOn})})}:{}),
      interval: Math.max(1, draft.recurrence.interval || 1),
      until: draft.recurrence.frequency === 'none' ? null : draft.recurrence.until,
    },
  }
}

export default function App() {
  const [username, setUsername] = useState<string | null>(null)
  const [checking, setChecking] = useState(true)

  useEffect(() => {
    getSession()
      .then((session) => setUsername(session.username))
      .catch(() => setUsername(null))
      .finally(() => setChecking(false))
  }, [])

  if (checking) {
    return (
      <div className="login-screen">
        <FlowLoading label="Loading your calendar…"/>
      </div>
    )
  }

  if (!username) {
    return <LoginScreen onSignedIn={setUsername} />
  }

  return (
    <CalendarApp
      key={username}
      username={username}
      onLogout={() => {
        void logout().finally(() => {
          setToken(null)
          setUsername(null)
        })
      }}
    />
  )
}

function CalendarApp({ username, onLogout }: { username: string; onLogout: () => void }) {
  const intensityCalibration=useIntensityCalibration(username)
  const calendarDisplay=useCalendarDisplay(username)
  const [tab, setTab] = useState<'calendar' | 'files' | 'combined' | 'todo' | 'work' | 'agent' | 'screentime' | 'chat'>(()=>sessionStorage.getItem(RECOVERY_TAB)===username?'agent':'calendar')
  const customChecklistPages=useChecklistPages()
  const [customChecklistId,setCustomChecklistId]=useState<string|null>(null)
  const selectedCustomChecklist=customChecklistPages.find(note=>note.id===customChecklistId)||customChecklistPages[0]
  const changeChecklistPage=(page:string)=>{if(page==='combined')setTab('combined');else {setCustomChecklistId(page);setTab('todo')}setTodoRequest(value=>value+1)}
  const [mainChatOpen,setMainChatOpen]=useState(false)
  const [hideAgent,setHideAgent]=useState(false)
  useEffect(()=>{let live=true;void subscriptionChatRequest<{agentHidden:boolean}>(undefined,{action:'schedule_read'}).then(value=>{if(live&&value)setHideAgent(value.agentHidden===true)}).catch(()=>{});return()=>{live=false}},[username])
  useVmActivity(username,!hideAgent)
  const [todoRequest,setTodoRequest]=useState(0)
  const [requestedTag,setRequestedTag]=useState<string|null>(null)
  const [tagExpandRequest,setTagExpandRequest]=useState(0)
  useEffect(()=>{
    if(!requestedTag)return
    if(requestedTag==='combined'){setTab('combined');setTodoRequest(value=>value+1);setTagExpandRequest(value=>value+1);setRequestedTag(null);return}
    const note=customChecklistPages.find(note=>checklistTagId(note)===requestedTag)
    if(!note)return
    setCustomChecklistId(note.id);setTab('todo');setTodoRequest(value=>value+1);setTagExpandRequest(value=>value+1);setRequestedTag(null)
  },[requestedTag,customChecklistPages])

  const [filesUnsaved, setFilesUnsaved] = useState(false)
  const fileDirty=useRef<Record<string,boolean>>({files:false,todo:false,work:false})
  const fileDirtyHandlers=useMemo(()=>Object.fromEntries((['files','todo','work'] as const).map(key=>[key,(value:boolean)=>{fileDirty.current[key]=value;setFilesUnsaved(Object.values(fileDirty.current).some(Boolean))}])) as Record<'files'|'todo'|'work',(value:boolean)=>void>,[])
  const customDirtyHandlers=useMemo(()=>Object.fromEntries(customChecklistPages.map(note=>[note.id,(value:boolean)=>{fileDirty.current[note.id]=value;setFilesUnsaved(Object.values(fileDirty.current).some(Boolean))}])),[customChecklistPages.map(note=>note.id).join(',')])
  const [cursor, setCursor] = useState(() => new Date())
  const [agendaWindow,setAgendaWindow]=useState<{anchor:string;start:Date;end:Date}|null>(null)
  const [view, setView] = useState<CalendarView>('week')
  const [visibleDate,setVisibleDate]=useState(cursor)
  useEffect(()=>setVisibleDate(cursor),[cursor,view])
  const reportVisibleDate=useCallback((date:Date)=>startTransition(()=>setVisibleDate(current=>toDateInput(current)===toDateInput(date)?current:date)),[])
  const [filesSidebar,setFilesSidebar]=useState(()=>window.innerWidth>600)
  const [agentSidebar,setAgentSidebar]=useState(()=>window.innerWidth>700)
  const [sidebarOpen, setSidebarOpen] = useState(() => window.matchMedia('(min-width: 861px)').matches)
  useEffect(()=>{const media=matchMedia('(min-width:700px) and (any-hover:hover) and (any-pointer:fine)'),show=()=>{if(media.matches&&!usesPhoneLayout())setSidebarOpen(true)};show();media.addEventListener('change',show);return()=>media.removeEventListener('change',show)},[])
  const [events, setEvents] = useState<CalendarEvent[]>([])
  const [checklistPreviews,setChecklistPreviews]=useState<Map<string,string[]>>(()=>new Map())
  useEffect(()=>{
    const preview=(event:Event)=>{const {noteId,itemIds}=(event as CustomEvent<{noteId:string;itemIds:string[]}>).detail;setChecklistPreviews(current=>{const next=new Map(current);if(itemIds.length)next.set(noteId,itemIds);else next.delete(noteId);return next})}
    window.addEventListener('planner-checklist-preview',preview)
    return()=>window.removeEventListener('planner-checklist-preview',preview)
  },[])
  useEffect(()=>{setChecklistPreviews(current=>{
    if(!current.size)return current
    const next=new Map(current)
    for(const [noteId,itemIds] of current){const outstanding=itemIds.filter(itemId=>events.some(event=>previewCompletes(event,events,new Map([[noteId,[itemId]]]))&&!occurrenceChecked(event,new Date(event.start))));if(outstanding.length)next.set(noteId,outstanding);else next.delete(noteId)}
    return next
  })},[events])
  const [pendingCompletions,setPendingCompletions]=useState<Map<string,boolean>>(()=>new Map())
  const [tags, setTags] = useState<Tag[]>([])
  const coloredChecklistPages=useMemo(()=>customChecklistPages.map(note=>({...note,name:checklistTabName(note,tags),color:tags.find(tag=>tag.id===checklistTagId(note))?.color||note.color})),[customChecklistPages,tags])

  const [hiddenTagIds, setHiddenTagIds] = useState<string[]>([])
  const [hiddenTypes,setHiddenTypes]=useState<ScheduleType[]>(()=>{try{return JSON.parse(localStorage.getItem('planner-event-types:'+username)||'[]').filter((type:unknown)=>type==='fixed'||type==='planned')}catch{return []}})
  function toggleEventType(type:ScheduleType){setHiddenTypes(current=>{const next=current.includes(type)?current.filter(value=>value!==type):[...current,type];try{localStorage.setItem('planner-event-types:'+username,JSON.stringify(next))}catch{/* Keep the filter working when browser storage is unavailable. */}return next})}
  const [zoom, setZoom] = useState(DEFAULT_ZOOM)
  const [editingFocusWindow,setEditingFocusWindow]=useState<TaskScreenTimeWindow|null>(null)
  const [draft, setDraft] = useState<EventDraft | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingOccurrence,setEditingOccurrence]=useState<string|null>(null)
  const [loaded, setLoaded] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [saveError, setSaveError] = useState('')
  const [checklistSyncError,setChecklistSyncError]=useState('')
  const [checklistSyncRetry,setChecklistSyncRetry]=useState(0)
  const checklistSyncFailures=useRef(0)
  const mainRef = useRef<HTMLElement>(null)
  const saveQueue = useRef<Promise<unknown>>(Promise.resolve())
  const persistedCalendar = useRef('')
  const [widgetSaving,setWidgetSaving]=useState(false)
  const latestCalendar=useRef({events,tags,hiddenTagIds,zoom,loaded,draft})
  useLayoutEffect(()=>{latestCalendar.current={events,tags,hiddenTagIds,zoom,loaded,draft}},[events,tags,hiddenTagIds,zoom,loaded,draft])

  const clientUI=useRef({tab,view,date:cursor.toISOString(),filesUnsaved,calendarEditorOpen:Boolean(draft),loaded,mainChatOpen})
  useLayoutEffect(()=>{clientUI.current={tab,view,date:cursor.toISOString(),filesUnsaved,calendarEditorOpen:Boolean(draft),loaded,mainChatOpen}},[tab,view,cursor,filesUnsaved,draft,loaded,mainChatOpen])
  useEffect(()=>{
    const handle=(event:Event)=>{const d=(event as CustomEvent).detail;if(!d||typeof d.resolve!=='function'||typeof d.reject!=='function')return
      try{
        if(d.account!==username)throw Error('Your account changed. No UI action was applied.')
        const c=d.command
        if(c.action==='ui_read'){d.resolve({...clientUI.current,theme:readTheme(),zoom,hiddenTypes});return}
        if(c.action==='ui_preferences'){
          if(c.expected.theme!==readTheme()||c.expected.zoom!==zoom||JSON.stringify([...c.expected.hiddenTypes].sort())!==JSON.stringify([...hiddenTypes].sort()))throw Error('UI preferences changed. Read them before editing.')
          if(c.theme)applyTheme(c.theme)
          if(c.zoom!==undefined)setZoom(clampZoom(c.zoom))
          if(c.hiddenTypes){setHiddenTypes(c.hiddenTypes);localStorage.setItem('planner-event-types:'+username,JSON.stringify(c.hiddenTypes))}
        }else if(c.action==='ui_settings'){window.dispatchEvent(new CustomEvent('planner-client-settings',{detail:{open:c.open}}))}
        else if(c.action==='ui_navigate'){
          if((filesUnsaved||draft)&&c.tab!==tab)throw Error('Finish unsaved note/calendar edits before changing tabs.')
          if(c.tab==='agent'&&hideAgent)throw Error('Agent is hidden for this test account. Use Chat.')
          const date=c.date?new Date(c.date+'T12:00:00'):null
          if(date&&(!Number.isFinite(date.getTime())||date.getFullYear()!==Number(c.date.slice(0,4))||date.getMonth()+1!==Number(c.date.slice(5,7))||date.getDate()!==Number(c.date.slice(8,10))))throw Error('Invalid calendar date.')
          setMainChatOpen(c.tab==='chat');if(c.tab!=='chat')setTab(c.tab);if(c.tab==='todo'||c.tab==='work')setTodoRequest(n=>n+1)
          if(c.view)setView(c.view)
          if(date)setCursor(date)
        }else throw Error('Unknown Planner UI action.')
        requestAnimationFrame(()=>requestAnimationFrame(()=>d.resolve({...clientUI.current,theme:readTheme(),...(c.action==='ui_preferences'?{zoom:c.zoom??zoom,hiddenTypes:c.hiddenTypes??hiddenTypes}:{}),...(c.action==='ui_settings'?{settingsOpen:c.open}:{})})))
      }catch(error){d.reject(error)}
    }
    window.addEventListener('planner-client-ui',handle);return()=>window.removeEventListener('planner-client-ui',handle)
  },[username,filesUnsaved,draft,tab,zoom,hiddenTypes,hideAgent])

  const applyState = useCallback((state: StoredState) => {
    persistedCalendar.current = calendarFingerprint(state)
    latestCalendar.current = {...latestCalendar.current,...state}
    setEvents(state.events)
    setTags(state.tags)
    setHiddenTagIds(state.hiddenTagIds)
    setZoom(clampZoom(state.zoom ?? DEFAULT_ZOOM))
  }, [])

  const applyWidgetTime=useCallback(async(feedback:TaskFeedback):Promise<TaskTimeResult>=>{
    const accountToken=getToken()
    setWidgetSaving(true)
    try {
      const operation=saveQueue.current.then(async()=>{
        const local=latestCalendar.current
        if(!local.loaded||local.draft||calendarFingerprint(local)!==persistedCalendar.current)throw new Error('Finish editing or saving your calendar, then retry this request.')
        if(accountToken!==getToken())throw new Error('Your account changed.')
        const remote=await loadCalendar()
        if(accountToken!==getToken())throw new Error('Your account changed.')
        if(feedback.kind==='fillFreeTime'){
          const result=verifyFreeTimeRequest(remote.events,remote.tags,feedback)
          applyState(remote)
          return result
        }
        applyState(remote)
        const end=new globalThis.Date((feedback.done?feedback.reportedAt:feedback.requestedEnd??feedback.reportedAt+feedback.remainingMinutes*60)*1000).toISOString()
        return {applied:false,end,note:'Widget-only preview. The live calendar has NOT been changed. Prepare the complete revised schedule in a draft and publish it atomically only after full review.'}

      })
      saveQueue.current=operation.then(()=>undefined,()=>undefined)
      return await operation
    }finally{setWidgetSaving(false)}
  },[applyState])

  useEffect(() => {
    loadCalendar()
      .then((state) => {
        applyState(state)
        setLoadError('')
      })
      .catch((error) => {
        applyState(emptyCalendar())
        setLoadError(error instanceof Error ? error.message : 'Could not load your calendar.')
      })
      .finally(() => setLoaded(true))
  }, [applyState])

  useEffect(() => {
    if (!loaded || loadError) return
    const state = { events, tags, hiddenTagIds, zoom }
    const fingerprint = calendarFingerprint(state)
    if (fingerprint === persistedCalendar.current) return
    const timer = window.setTimeout(() => {
      saveQueue.current = saveQueue.current.catch(() => undefined).then(async () => {
        if(fingerprint===persistedCalendar.current||fingerprint!==calendarFingerprint(latestCalendar.current))return
        const saved=await saveCalendar(state)
        persistedCalendar.current=calendarFingerprint(saved.calendar||state)
        if(saved.calendar&&fingerprint===calendarFingerprint(latestCalendar.current))applyState(saved.calendar)
        setSaveError('')
      })
        .catch((error) => setSaveError(error instanceof Error ? error.message : 'Could not save.'))
    }, 250)
    return () => window.clearTimeout(timer)
  }, [events, tags, hiddenTagIds, zoom, loaded, loadError,applyState])

  useEffect(() => {
    if (!loaded || loadError || draft) return
    let cancelled = false, refreshing = false
    const fingerprint = calendarFingerprint({ events, tags, hiddenTagIds, zoom })
    async function refresh() {
      if (refreshing || document.visibilityState === 'hidden') return
      refreshing = true
      try {
        await saveQueue.current
        if (cancelled || persistedCalendar.current !== fingerprint) return
        const remote = await loadCalendarUpdate()
        if (cancelled || !remote) return
        // Never advance the write revision for a discarded refresh. A local
        // edit cancels this effect and keeps optimistic concurrency intact.
        adoptCalendarRevision(remote.revision)
        if (calendarFingerprint(remote) !== fingerprint) applyState(remote)
      } catch { /* Keep the loaded calendar; writes still check its revision. */ }
      finally { refreshing = false }
    }
    void refresh()
    const timer = window.setInterval(() => void refresh(), tab==='calendar'?15000:60000)
    const resume=()=>{if(document.visibilityState==='visible')void refresh()}
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange',resume)
    window.addEventListener('planner-calendar-refresh',refresh)
    return () => { cancelled = true; window.clearInterval(timer); window.removeEventListener('focus', refresh);document.removeEventListener('visibilitychange',resume);window.removeEventListener('planner-calendar-refresh',refresh) }
  }, [tab, loaded, loadError, draft, events, tags, hiddenTagIds, zoom, applyState])

  function markCalendarDone(event: CalendarEvent, start: Date, checked=true): Promise<string> {
    const token = getToken()
    const key=event.id+'@'+start.toISOString()
    setPendingCompletions(current=>new Map(current).set(key,checked))
    const queued = saveQueue.current.catch(() => {}).then(() => {
      if (token !== getToken()) throw new Error('Your account changed. Open your current calendar.')
      return saveCalendarDone(event, start, checked)
    })
    saveQueue.current = queued
    return queued.catch(error=>{setSaveError(error instanceof Error?error.message:'Could not save completion.');throw error}).finally(()=>setPendingCompletions(current=>{const next=new Map(current);next.delete(key);return next}))
  }

  async function saveCalendarDone(event:CalendarEvent,start:Date,checked=true){
    if(draft)throw new Error('Close the event editor before marking work done.')
    const local=latestCalendar.current
    const baseline=calendarFingerprint(local)
    // Completion shares the calendar write queue. Flush the debounce rather
    // than rejecting a tap while an earlier calendar edit is still pending.
    if(baseline!==persistedCalendar.current){
      await saveCalendar({events:local.events,tags:local.tags,hiddenTagIds:local.hiddenTagIds,zoom:local.zoom})
      persistedCalendar.current=baseline;setSaveError('')
    }
    const current=await loadCalendar({adopt:false})
    let result
    for (let attempt = 0; ; attempt++) {
      try {
        result = await completeCalendarBlock({revision:current.revision!,eventId:event.id,occurrenceStart:start.toISOString(),checked})
        break
      } catch (error) {
        if (attempt >= 3 || !(error instanceof Error) || !/calendar.*changed|checklist changed/i.test(error.message)) throw error
        const refreshed = await loadCalendar({adopt:false})
        current.revision = refreshed.revision
      }
    }
    const remote=await loadCalendar({adopt:false})
    if(calendarFingerprint(latestCalendar.current)===baseline){adoptCalendarRevision(remote.revision);applyState(remote)}
    else {
      // Keep edits made during the request, together with the server's newly
      // committed completion flags, for the next ordinary calendar save.
      adoptCalendarRevision(remote.revision)
      persistedCalendar.current=calendarFingerprint(remote)
      const merged=mergeCalendarCompletion(local,latestCalendar.current,remote)
      latestCalendar.current={...latestCalendar.current,...merged}
      setEvents(merged.events);setTags(merged.tags);setHiddenTagIds(merged.hiddenTagIds);setZoom(clampZoom(merged.zoom??DEFAULT_ZOOM));setSaveError('')
    }
    if(!checked)return 'Event restored and linked checklist reopened.'
    const open=result.progress.filter(item=>!item.checked)
    return open.length?'Block saved. '+open.map(item=>item.blocked?'The task stays open because additional required work is not yet fully mapped. Check it off in Tasks or Work if the whole task is finished.':item.recurring?'Recurring checklist stays open.':`${item.completed} of ${item.total} required blocks done.`).join(' '):'Block saved and linked checklist item checked off.'
  }

  const checklistOpen=tab==='combined'||tab==='todo'||tab==='work'
  const [checklistMinute,setChecklistMinute]=useState(0)
  useEffect(()=>{if(!checklistOpen)return;const timer=window.setInterval(()=>setChecklistMinute(value=>value+1),60000);return()=>window.clearInterval(timer)},[checklistOpen])
  useEffect(()=>{
    if(!loaded||loadError||filesUnsaved)return
    let cancelled=false
    const timer=window.setTimeout(()=>{
      saveQueue.current=saveQueue.current.catch(()=>undefined).then(async()=>{
        const local=latestCalendar.current
        if(cancelled||!local.loaded||local.draft||calendarFingerprint(local)!==persistedCalendar.current)return
        const before={events:local.events,tags:local.tags,hiddenTagIds:local.hiddenTagIds,zoom:local.zoom},baseline=calendarFingerprint(before)
        const result=await syncChecklistTags()
        checklistSyncFailures.current=0
        setChecklistSyncError('')
        if(!result.calendar)return
        const remote=result.calendar
        adoptCalendarRevision(remote.revision)
        if(calendarFingerprint(latestCalendar.current)===baseline)applyState(remote)
        else {
          const merged=mergeCalendarCompletion(before,latestCalendar.current,remote)
          merged.tags=[...merged.tags,...remote.tags.filter(tag=>!before.tags.some(old=>old.id===tag.id)&&!merged.tags.some(old=>old.id===tag.id))]
          persistedCalendar.current=calendarFingerprint(remote);latestCalendar.current={...latestCalendar.current,...merged}
          setEvents(merged.events);setTags(merged.tags);setHiddenTagIds(merged.hiddenTagIds);setZoom(clampZoom(merged.zoom??DEFAULT_ZOOM))
        }
      }).catch(error=>{
        if(cancelled)return
        setChecklistSyncError(error instanceof Error?error.message:'Could not import tag checklist pages.')
        if([409,503].includes(error?.status)&&checklistSyncFailures.current++<2)setChecklistSyncRetry(value=>value+1)
      })
    },600+Math.min(checklistSyncFailures.current,2)*1000)
    return()=>{cancelled=true;window.clearTimeout(timer)}
  },[loaded,loadError,JSON.stringify(tags),events,checklistOpen,checklistMinute,filesUnsaved,applyState,checklistSyncRetry])

  useCalendarPinch(mainRef, zoom, setZoom, loaded && tab === 'calendar')

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (tab !== 'calendar') return
      if (!(event.ctrlKey || event.metaKey)) return
      const target = event.target
      if (target instanceof HTMLElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return
      if (event.key === '=' || event.key === '+') {
        event.preventDefault()
        setZoom((current) => clampZoom(current + ZOOM_STEP))
      }
      if (event.key === '-' || event.key === '_') {
        event.preventDefault()
        setZoom((current) => clampZoom(current - ZOOM_STEP))
      }
      if (event.key === '0') {
        event.preventDefault()
        setZoom(DEFAULT_ZOOM)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [tab])



  const hiddenSet = useMemo(() => new Set(hiddenTagIds), [hiddenTagIds])
  const calendarHiddenSet = useDeferredValue(hiddenSet)
  const visibleEvents = useMemo(() => events.filter(event => (!calendarHiddenSet.has(FREE_TIME_TAG_ID)||event.title.trim().toLowerCase()!=='free time')&&isEventVisible(event, calendarHiddenSet)&&!hiddenTypes.includes(eventType(event,tags))), [events, calendarHiddenSet,hiddenTypes,tags])
  const visibleEventIds=useMemo(()=>new Set(visibleEvents.map(event=>event.id)),[visibleEvents])
  const range = useMemo(() => view==='day'&&agendaWindow?.anchor===cursor.toISOString()?{start:agendaWindow.start,end:agendaWindow.end}:view==='day'?{start:visibleRange(addDays(cursor,-21),'day').start,end:visibleRange(addDays(cursor,21),'day').end}:view==='week'?{start:visibleRange(cursor,'day').start,end:visibleRange(addDays(cursor,6),'day').end}:visibleRange(cursor, view), [cursor, view,agendaWindow])
  const busyOccurrences = useMemo(() => {
    if (view === 'month' || view === 'year') return []
    return expandEvents(events, range.start, range.end).map(item=>{
      const checked=pendingCompletions.get(item.event.id+'@'+item.start.toISOString())??(previewCompletes(item.event,events,checklistPreviews)?true:undefined)
      if(checked===undefined)return item
      const completedStarts=(item.event.completedStarts||[]).filter(value=>Date.parse(value)!==item.start.getTime())
      if(checked)completedStarts.push(item.start.toISOString())
      return {...item,event:{...item.event,completedStarts}}
    })
  }, [events, view, range.end, range.start,pendingCompletions,checklistPreviews])
  const occurrences=useMemo(()=>busyOccurrences.filter(({event})=>visibleEventIds.has(event.id)),[busyOccurrences,visibleEventIds])

  function navigate(direction: -1 | 1) {
    const current=view==='day'||view==='year'?visibleDate:cursor
    setCursor(view==='year'?addYears(current,direction):view==='month'?addMonths(current,direction):addDays(current,direction*(view==='week'?7:1)))
  }

  function openCreate(date: Date, options?: { timed?: boolean; allDay?: boolean }) {
    setEditingId(null)
    setEditingFocusWindow(null)
    setDraft(draftFromPreset(date, options))
  }

  function openFreeTime(item:Occurrence) {
    openCreate(item.start,{timed:true,allDay:false})
    setDraft({...draftFromPreset(item.start,{timed:true,allDay:false}),endDate:toDateInput(item.end),endTime:toTimeInput(item.end)})
    setEditingFocusWindow(taskScreenTimeWindow(item.event,item.start,item.end))
  }

  function selectCalendarEvent(event:CalendarEvent,start:Date){
    if(event.eventKind!=='folder'&&occurrenceChecked(event,start)){void markCalendarDone(event,start,false).catch(error=>setSaveError(error instanceof Error?error.message:'Could not restore event.'));return}
    openEdit(event,start)
  }
  function openEdit(event: CalendarEvent,occurrenceStart?: Date,sourceEvents=events) {
    setEditingFocusWindow(null)
    setEditingOccurrence((occurrenceStart||new Date(event.start)).toISOString())
    setEditingId(event.id)
    function tree(item:CalendarEvent):EventDraft{return {...draftFromEvent(item),...(item.eventKind==='folder'?{folderChildren:sourceEvents.filter(child=>child.folderId===item.id).map(child=>({id:child.id,draft:tree(child)}))}:{})}}
    setDraft(tree(event))
  }

  useEffect(()=>{
    const open=(message:Event)=>{const {eventId,start}=(message as CustomEvent<{eventId:string;start:number}>).detail,event=events.find(item=>item.id===eventId);if(!event||!Number.isFinite(start))return;setCursor(new Date(start));setTab('calendar');openEdit(event,new Date(start))}
    window.addEventListener('planner-open-checklist-event',open)
    return()=>window.removeEventListener('planner-open-checklist-event',open)
  },[events])

  function closeModal() {
    setDraft(null)
    setEditingId(null)
    setEditingFocusWindow(null)
  }

  function saveDraft() {
    if (!draft) return
    const converting=draft.eventKind==='folder'&&editingId&&events.find(event=>event.id===editingId)?.eventKind!=='folder'
    const saved = eventFromDraft(draft, converting?createId():editingId??createId())
    if(converting)saved.folderId=events.find(event=>event.id===editingId)?.folderId||null
    function flatten(value:EventDraft,parentId:string):CalendarEvent[]{return (value.folderChildren||[]).flatMap(child=>[{...eventFromDraft(child.draft,child.id),folderId:parentId},...(child.draft.eventKind==='folder'?flatten(child.draft,child.id):[])])}
    const children=draft.eventKind==='folder'?flatten(draft,saved.id):undefined
    setEvents(saveEventGroup(events,saved,children))
    closeModal()
  }

  function detachOccurrence(){
    if(!editingId||!editingOccurrence)return
    if(!window.confirm('Remove this occurrence from the repeating series? It and its contents will remain on the calendar as standalone items you can edit or delete.'))return
    const detached=detachEventOccurrence(events,editingId,editingOccurrence)
    setEvents(detached.events)
    openEdit(detached.event,new Date(detached.event.start),detached.events)
  }

  function deleteEvent() {
    if (!editingId) return
    const selected=events.find(event=>event.id===editingId)
    const recurring=selected&&repeatsWithAncestors(selected,events)
    if(recurring&&!editingOccurrence){setSaveError('Select the dated occurrence you want to delete.');return}
    if (!window.confirm(recurring?'Delete only this occurrence? Later repeats will stay on the calendar.':selected?.eventKind==='folder'?(selected.detachedFrom?'Delete this standalone folder and all events inside it?':'Delete this folder? Its events will stay on the calendar.'):'Delete this event?')) return
    setEvents((current) => recurring?removeEventOccurrence(current,editingId,editingOccurrence!):removeEventSeries(current,[editingId]))
    closeModal()
  }

  function addTag(tag: Tag) {
    setTags((current) => [...current, tag])
  }

  function deleteTag(id: string) {
    const tag = tags.find((item) => item.id === id)
    if (!tag) return
    setTags((current) => current.filter((item) => item.id !== id))
    setHiddenTagIds((current) => current.filter((tagId) => tagId !== id))
    setEvents(current=>removeTaggedEvents(current,[id]))
  }

  function toggleTag(id: string) {
    setHiddenTagIds((current) => (current.includes(id) ? current.filter((tagId) => tagId !== id) : [...current, id]))
  }

  const gridFreeTime=useLatestCallback(openFreeTime)
  const gridEventClick=useLatestCallback(selectCalendarEvent)
  const gridEventDone=useLatestCallback(markCalendarDone)
  const gridSlotClick=useLatestCallback((date:Date,allDay?:boolean)=>openCreate(date,{timed:!allDay,allDay}))
  const gridExtend=useCallback((direction:-1|1)=>setAgendaWindow(current=>{const base=current?.anchor===cursor.toISOString()?current:{start:visibleRange(addDays(cursor,-21),'day').start,end:visibleRange(addDays(cursor,21),'day').end};return {anchor:cursor.toISOString(),start:direction<0?addDays(base.start,-14):base.start,end:direction>0?addDays(base.end,14):base.end}}),[cursor])

  if (!loaded) {
    return (
      <div className="login-screen">
        <FlowLoading label="Opening your calendar…"/>
      </div>
    )
  }

  if (loadError) {
    return <div className="login-screen"><div className="login-card"><p role="alert" className="form-error">{loadError}</p><p className="quiet">Your saved calendar has been left intact. Reload before making changes.</p><button type="button" className="primary-btn" onClick={() => window.location.reload()}>Retry loading calendar</button></div></div>
  }

  return (
    <div className="app-shell" style={{'--visual-zoom':String(zoom)} as CSSProperties} inert={widgetSaving}>
      <CompletionToast/>
      <TaskNotificationSync username={username} calendar={{events,tags,hiddenTagIds,zoom}}/>
      <WidgetTaskFeedback username={username} onApply={applyWidgetTime}/>
      <DeviceControlSync username={username}/><FlowConnectSync username={username}/>
      <Header blocked={tab==='todo'||tab==='work'||tab==='combined'} hideAgent={hideAgent}
        calendarActive={tab==='calendar'||tab==='todo'||tab==='work'||tab==='combined'}
        onCalendar={()=>{if(Object.values(fileDirty.current).some(Boolean)&&tab!=='calendar'&&!window.confirm('Discard unsaved changes and return to the calendar?'))return;setTab('calendar')}}
        onHome={()=>{if(fileDirty.current.files&&tab!=='calendar'&&!window.confirm('Discard unsaved changes and return to today?'))return;setTab('calendar');setAgendaWindow(null);setCursor(new Date())}}
        tab={tab==='combined'||tab==='todo'||tab==='work'?'calendar':tab}
        onTabChange={next=>{if(next==='chat'){setMainChatOpen(true);return}if(next==='todo'||next==='work')setTodoRequest(n=>n+1);setTab(next)}}
        cursor={view==='day'||view==='year'?visibleDate:cursor}
        view={view}
        zoom={zoom}
        calendarDisplay={calendarDisplay}
        username={username}
        onNavigate={navigate}
        onToday={() => {setAgendaWindow(null);setCursor(new Date())}}
        onDateChange={setCursor}
        onToggleSidebar={() => {if(tab==='files'||tab==='todo'||tab==='work')setFilesSidebar(v=>!v);else if(tab==='agent')setAgentSidebar(v=>!v);else if(tab==='chat')setMainChatOpen(v=>!v);else setSidebarOpen(v=>!v)}}
        onCreate={() => openCreate(cursor)}
        onVisualZoomChange={(value) => setZoom(clampZoom(value))}
        onLogout={() => {
          if (filesUnsaved && !window.confirm('Files has unsaved changes. Discard them and log out?')) return
          const state = { events, tags, hiddenTagIds, zoom }
          const fingerprint = calendarFingerprint(state)
          const unsaved = fingerprint !== persistedCalendar.current
          void saveQueue.current.then(async () => { if (unsaved && fingerprint !== persistedCalendar.current) await saveCalendar(state) }).then(onLogout).catch(() => setSaveError('Could not save your calendar before logging out. Please try again.'))
        }}
      />

      <div className="files-tab-panel" hidden={tab!=='files'}><FilesView sidebar={filesSidebar} setSidebar={setFilesSidebar} username={username} active={tab==='files'} onUnsavedChange={fileDirtyHandlers.files}/></div>
      <ChecklistSheet expandRequest={tagExpandRequest} open={tab==='combined'||tab==='todo'||tab==='work'} title={tab==='combined'||!selectedCustomChecklist?'Combined':checklistTabName(selectedCustomChecklist,tags)} page={tab==='combined'||!selectedCustomChecklist?'combined':selectedCustomChecklist.id} customPages={coloredChecklistPages} onPageChange={changeChecklistPage} onClose={()=>setTab('calendar')}>
      <div className="files-tab-panel" data-checklist-page="combined" data-checklist-active={tab==='combined'||!selectedCustomChecklist} inert={tab!=='combined'&&!!selectedCustomChecklist} aria-hidden={tab!=='combined'&&!!selectedCustomChecklist}><CombinedChecklist active={tab==='combined'||(tab==='todo'||tab==='work')&&!selectedCustomChecklist} events={events}/></div>
      {customChecklistPages.map(note=><div key={note.id} className="files-tab-panel" data-checklist-page={note.id} data-checklist-active={(tab==='todo'||tab==='work')&&selectedCustomChecklist?.id===note.id} inert={!['todo','work'].includes(tab)||selectedCustomChecklist?.id!==note.id} aria-hidden={!['todo','work'].includes(tab)||selectedCustomChecklist?.id!==note.id}><FilesView checklistTitle={checklistTabName(note,tags)} checklistNoteId={note.id} calendarEvents={events} preloadChecklist standaloneTodo sidebar={false} setSidebar={setFilesSidebar} username={username} active={(tab==='todo'||tab==='work')&&selectedCustomChecklist?.id===note.id} todoRequest={todoRequest||1} onUnsavedChange={customDirtyHandlers[note.id]}/></div>)}
      </ChecklistSheet>
      {tab==='screentime' && <ScreenTimePanel/>}
      {!hideAgent&&<div className="agent-tab-panel" hidden={tab !== 'agent'}><AgentView username={username} sidebar={agentSidebar} setSidebar={setAgentSidebar} active={tab === 'agent'} /></div>}
      {!draft&&<BottomWorkspaceNav tab={tab} onChange={next=>{if((fileDirty.current.files||draft)&&next!==tab&&!window.confirm('Discard unsaved changes and switch tabs?'))return;if(next==='todo'||next==='work')setTodoRequest(n=>n+1);setTab(next)}}/>}
      {!draft&&<MainChatBubble blocked={tab==='todo'||tab==='work'||tab==='combined'} key={username} username={username} open={mainChatOpen} onOpenChange={setMainChatOpen}/>}
      <div className="app-body" hidden={tab !== 'calendar'&&tab!=='combined'&&tab!=='todo'&&tab!=='work'}>
        <Sidebar
          view={view}
          onViewChange={next => { setView(next); if (window.innerWidth <= 860&&(usesPhoneLayout()||!matchMedia('(min-width:700px) and (any-hover:hover) and (any-pointer:fine)').matches)) setSidebarOpen(false) }}
          events={events}
          open={sidebarOpen}
          cursor={cursor}
          onCreate={() => openCreate(cursor)}
          tags={tags}
          hiddenTagIds={hiddenSet}
          hiddenTypes={hiddenTypes}
          onToggleType={toggleEventType}
          onToggleAllTags={()=>setHiddenTagIds(current=>{const ids=tags.map(tag=>tag.id),all=ids.every(id=>!current.includes(id));return all?[...new Set([...current,...ids])]:current.filter(id=>!ids.includes(id))})}
          onReorderTag={(from,to)=>setTags(current=>{const next=[...current],index=next.findIndex(tag=>tag.id===from),target=next.findIndex(tag=>tag.id===to);if(index<0||target<0)return current;const [tag]=next.splice(index,1);next.splice(target,0,tag);return next})}
          onToggleTag={toggleTag}
          onAddTag={addTag}
          onUpdateTag={tag=>setTags(current=>current.map(item=>item.id===tag.id?{...item,...tag}:item))}
          onDeleteTag={deleteTag}
          onOpenTag={setRequestedTag}
        />

        {sidebarOpen && <button type="button" className="sidebar-scrim" aria-label="Close sidebar" onClick={() => setSidebarOpen(false)} />}

        <main
          className="calendar-main"
          ref={mainRef}
          style={{ '--zoom': String(zoom) } as CSSProperties}
        >
          {(loadError || saveError || checklistSyncError) && <p className="save-banner">{loadError || saveError || checklistSyncError}</p>}
          {view === 'year' ? (
            <YearView
              onVisibleDateChange={reportVisibleDate}
              key={cursor.getFullYear()}
              cursor={cursor}
              events={visibleEvents}
              tags={tags}
              hiddenTagIds={hiddenSet}
              onMonthOpen={(date) => {
                setCursor(date)
                setView('month')
              }}
              onDayOpen={(date) => {
                setCursor(date)
                setView('day')
              }}
            />
          ) : view === 'month' ? (
            <MonthView
              onFreeTimeClick={openFreeTime}
              showFreeTime={true}
              scaleToDuration={calendarDisplay.settings.month}
              cursor={cursor}
              zoom={zoom}
              events={visibleEvents}
              busyEvents={events}
              onMonthChange={setCursor}
              tags={tags}
              onDayClick={(date) => openCreate(date)}
              onDayOpen={(date) => {
                setCursor(date)
                setView('day')
              }}
              onEventClick={(event,start) => openEdit(event,start)}
            />
          ) : view==='week'?(
            <WeekCardsView onEventDone={gridEventDone} listMode={!calendarDisplay.settings.dayTimeMarkers} onFreeTimeClick={openFreeTime} showFreeTime={true} visibleEventIds={visibleEventIds} cursor={cursor} occurrences={busyOccurrences} tags={tags} zoom={zoom} active={tab==='calendar'} onEventClick={(event,start)=>selectCalendarEvent(event,start)} onDayOpen={date=>{setCursor(date);setView('day')}} onNavigate={direction=>setCursor(current=>addDays(current,direction*7))}/>
          ) : (
            <TimeGridView intensityCalibration={intensityCalibration}
              visibleEventIds={visibleEventIds}
              onFreeTimeClick={gridFreeTime}
              showFreeTime={true}
              onVisibleDateChange={reportVisibleDate}
              agendaRange={view==='day'?range:undefined}
              onAgendaExtend={gridExtend}
              onMultiDayDate={setCursor}
              weekLayout="list"
              showTimeMarkers={calendarDisplay.settings.dayTimeMarkers}
              scaleToDuration={calendarDisplay.settings.week}
              onEventDone={gridEventDone}
              active={tab==='calendar'}
              cursor={cursor}
              view={view}
              zoom={zoom}
              occurrences={occurrences}
              busyOccurrences={busyOccurrences}
              tags={tags}
              onSlotClick={gridSlotClick}
              onEventClick={gridEventClick}
            />
          )}
        </main>
      </div>

      {draft && (
        <EventModal
          screenTimeTask={editingFocusWindow??(()=>{const event=events.find(event=>event.id===editingId);if(!event||event.allDay||event.reminder||!editingOccurrence)return undefined;const start=new Date(editingOccurrence);return taskScreenTimeWindow(event,start,new Date(start.getTime()+new Date(event.end).getTime()-new Date(event.start).getTime()))})()}
          existingId={editingId||undefined}
          nested={Boolean(editingId&&events.find(event=>event.id===editingId)?.folderId)}
          mode={editingId ? 'edit' : 'create'}
          draft={draft}
          tags={tags}
          onChange={setDraft}
          onClose={closeModal}
          onSave={saveDraft}
          onDeleteOccurrence={editingId && events.find(event=>event.id===editingId)?.recurrence.frequency!=='none' ? detachOccurrence:undefined}
          onDelete={editingId ? deleteEvent : undefined}
        />
      )}
    </div>
  )
}
