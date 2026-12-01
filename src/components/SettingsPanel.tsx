import {useStickyCalendarTitles,setStickyCalendarTitles} from '../lib/stickyCalendarTitles'
import {useWeekColumns,setWeekColumns,useWeekColumnScale,setWeekColumnScale} from '../lib/weekColumns'
import {useDesktopWeekScale} from '../lib/desktopWeekScale'
import {useShowIntensity,setShowIntensity} from '../lib/showIntensity'
import {useEventDifficulty,setEventDifficulty} from '../lib/eventDifficulty'
import {useTranslucence,setTranslucence} from '../lib/translucence'
import {useFolderItemCounts,setFolderItemCounts} from '../lib/folderItemCounts'
import {useCalendarRowControls,setCalendarRowControls} from '../lib/calendarRowControls'
import {readFolderAnimations,setFolderAnimations} from '../lib/folderAnimations'
import {isIPhoneApp} from '../lib/platform'
import {externalLinks, setExternalLinks} from '../lib/linkPreference'
import type {useCalendarDisplay} from '../lib/useCalendarDisplay'
import {TaskNotificationSettings} from './TaskNotificationSettings'
import {LocalCopySettings} from './LocalCopySettings'
import {downloadCalendarJson} from '../lib/api'
import { useEffect, useState } from 'react'
import { applyTheme, readTheme } from '../lib/theme'
import { DEFAULT_ZOOM, MAX_ZOOM, MIN_ZOOM, ZOOM_STEP } from '../lib/zoom'
import { CloseIcon } from './Icons'
import {PlanningSettings} from './PlanningSettings'

type SettingsPanelProps = {
  calendarDisplay:ReturnType<typeof useCalendarDisplay>
  zoom: number
  onZoomChange: (zoom: number) => void
  onClose: () => void
  onLogout: () => void
}

function shortcutMod(): string {
  return /Mac|iPhone|iPad/.test(navigator.userAgent) ? '⌘' : 'Ctrl'
}

export function SettingsPanel({ calendarDisplay, zoom, onZoomChange, onClose, onLogout }: SettingsPanelProps) {
  const stickyTitles=useStickyCalendarTitles()
  const rowControls=useCalendarRowControls()
  const translucence=useTranslucence()
  const showIntensity=useShowIntensity()
  const showDifficulty=useEventDifficulty()
  const showItemCounts=useFolderItemCounts()
  const weekColumns=useWeekColumns()
  const columnScale=useWeekColumnScale()
  const desktopWeekScale=useDesktopWeekScale()
  const [folderAnimations,setFolderAnimationsState]=useState(readFolderAnimations)
  const [openExternally, setOpenExternally] = useState(externalLinks)
  const [downloadError,setDownloadError]=useState('')
  const mod = shortcutMod()
  const [theme, setTheme] = useState(readTheme)
  const [planningOpen,setPlanningOpen]=useState(false)
  useEffect(()=>{const update=()=>setTheme(readTheme());window.addEventListener('planner-theme-refresh',update);return()=>window.removeEventListener('planner-theme-refresh',update)},[])

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape'&&!planningOpen) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose,planningOpen])

  return (
    <div className="settings-panel" role="dialog" aria-label="Settings">
      <div className="settings-head">
        <h2>Settings</h2>
        <button type="button" className="icon-btn" aria-label="Close settings" onClick={onClose}>
          <CloseIcon />
        </button>
      </div>
      <details className="settings-group">
        <summary>Display</summary>
        <div className="settings-group-content">
      <label className="settings-theme">
        <span>Dark mode</span>
        <input type="checkbox" role="switch" checked={theme === 'dark'} onChange={event => {
          const next = event.target.checked ? 'dark' : 'light'
          setTheme(next)
          applyTheme(next)
        }} />
      </label>
      <details className="settings-group"><summary>More display options</summary>
      <label className="settings-theme"><span>Keep event titles visible while scrolling</span><input type="checkbox" role="switch" checked={stickyTitles} onChange={event=>setStickyCalendarTitles(event.target.checked)}/></label>
      <p className="quiet">Pins event and folder titles until their time block scrolls past.</p>
      <label className="settings-theme"><span>Scale day view to duration</span><input type="checkbox" role="switch" aria-label="Scale day view to duration" checked={calendarDisplay.settings.week} disabled={calendarDisplay.saving||calendarDisplay.settings.dayTimeMarkers} onChange={e=>void calendarDisplay.change('week',e.target.checked)}/></label>
      {calendarDisplay.settings.dayTimeMarkers&&<p className="quiet">Time markers use true duration. Turn them off to adjust day row scaling.</p>}
        <label className="settings-theme"><span>Show intensity</span><input type="checkbox" role="switch" checked={showIntensity} onChange={e=>setShowIntensity(e.target.checked)}/></label>
        <label className="settings-theme"><span>Show event difficulty</span><input type="checkbox" role="switch" checked={showDifficulty} onChange={e=>setEventDifficulty(e.target.checked)}/></label>
      <label className="settings-theme"><span>Translucence</span><input type="checkbox" role="switch" checked={translucence} onChange={event=>setTranslucence(event.target.checked)}/></label>
      <label className="settings-theme"><span>Folder animations</span><input type="checkbox" role="switch" checked={folderAnimations} onChange={event=>{setFolderAnimationsState(event.target.checked);setFolderAnimations(event.target.checked)}}/></label>
      <label className="settings-theme"><span>Folder item counts</span><input type="checkbox" role="switch" checked={showItemCounts} onChange={event=>setFolderItemCounts(event.target.checked)}/></label>
      </details>
      <label className="settings-field"><span>Event controls</span><select aria-label="Event controls" value={rowControls} onChange={event=>setCalendarRowControls(event.target.value==='left'?'left':'right')}><option value="right">Clean lines, checkbox on right</option><option value="left">Checkboxes and bullets on left</option></select></label>
      <label className="settings-field"><span>Week layout</span><select aria-label="Week layout" value={weekColumns?'columns':'rows'} onChange={e=>setWeekColumns(e.target.value==='columns')}><option value="rows">Days in rows</option><option value="columns">Days side by side</option></select></label>
      {weekColumns&&<p className="quiet">Phones show two days at a time; scroll sideways for the rest of the week.</p>}
      {weekColumns&&<label className="settings-theme"><span>Week view time scale</span><input type="checkbox" role="switch" aria-label="Show week view time scale" checked={columnScale} onChange={e=>setWeekColumnScale(e.target.checked)}/></label>}
      {!weekColumns&&desktopWeekScale.supported&&<label className="settings-theme"><span>Week view time scale (this laptop)</span><input type="checkbox" role="switch" aria-label="Show week view time scale" checked={desktopWeekScale.enabled} onChange={e=>desktopWeekScale.setEnabled(e.target.checked)}/></label>}
      <label className="settings-theme"><span>Day view time markers</span><input type="checkbox" role="switch" aria-label="Show day view time markers" checked={calendarDisplay.settings.dayTimeMarkers} disabled={calendarDisplay.saving} onChange={e=>void calendarDisplay.change('dayTimeMarkers',e.target.checked)}/></label>
      {calendarDisplay.settings.dayTimeMarkers&&<p className="quiet">Shows an hourly ruler with time-scaled events, folders beside their contents, and reminders as labeled lines.</p>}

      {calendarDisplay.error&&<p role="alert" className="form-error">{calendarDisplay.error}</p>}
      <label className="settings-field">
        <span>Zoom</span>
        <div className="settings-zoom-row">
          <input
            type="range"
            min={MIN_ZOOM}
            max={MAX_ZOOM}
            step={ZOOM_STEP}
            value={zoom}
            onChange={(event) => onZoomChange(Number(event.target.value))}
          />
          <strong>{Math.round(zoom * 100)}%</strong>
        </div>
      </label>
      <button type="button" className="text-btn settings-reset-zoom" onClick={() => onZoomChange(DEFAULT_ZOOM)}>
        Reset to 100%
      </button>
      <p className="quiet settings-hint settings-zoom-shortcuts">
        Visual zoom: {mod} + / {mod} −. Reset with {mod} 0.
      </p>
        </div>
      </details>
      <details className="settings-group">
        <summary>Notifications</summary>
        <div className="settings-group-content"><TaskNotificationSettings/></div>
      </details>
      <details className="settings-group">
        <summary>Advanced</summary>
        <div className="settings-group-content">
      {isIPhoneApp() && <label className="settings-theme">
        <span>Open links in browser</span>
        <input type="checkbox" role="switch" checked={openExternally} onChange={event => {
          setOpenExternally(event.target.checked)
          setExternalLinks(event.target.checked)
        }} />
      </label>}
      <button type="button" className="today-btn" onClick={()=>setPlanningOpen(true)}>Planning & intensity</button>
      {planningOpen&&<PlanningSettings onClose={()=>setPlanningOpen(false)}/>}
      <button type="button" className="today-btn" onClick={()=>void downloadCalendarJson().catch(e=>setDownloadError(e.message))}>Download calendar JSON</button>
      <button type="button" className="today-btn" onClick={()=>void downloadCalendarJson(true).catch(e=>setDownloadError(e.message))}>Download staging JSON</button>
      {downloadError&&<p className="form-error" role="alert">{downloadError}</p>}
          <LocalCopySettings/>
          <button type="button" className="text-btn" onClick={onLogout}>Log out</button>
        </div>
      </details>
    </div>
  )
}
