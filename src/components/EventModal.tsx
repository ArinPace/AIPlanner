import {useEventDifficulty} from '../lib/eventDifficulty'
import {ChatMarkdown} from './ChatMarkdown'
import {supportsScreenTime} from '../lib/platform'
import {TaskScreenTimeButton} from './TaskScreenTimeButton'
import type {TaskScreenTimeWindow} from '../lib/taskScreenTime'
import { urgencyColor } from '../lib/urgencyColor'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { EventDraft, RecurrenceFrequency, Tag } from '../types'
import { contrastText } from '../lib/colors'
import { recurrenceLabel } from '../lib/recurrence'
import { CloseIcon, TrashIcon } from './Icons'
import {combineDateAndTime,toDateInput,toTimeInput} from '../lib/dates'
import {PlannerDate as Date} from '../lib/timezone'

type EventModalProps = {
  mode: 'create' | 'edit'
  draft: EventDraft
  tags: Tag[]
  onChange: (draft: EventDraft) => void
  onClose: () => void
  onSave: () => void
  onDeleteOccurrence?: () => void
  onDelete?: () => void
  screenTimeTask?:TaskScreenTimeWindow
  nested?:boolean
  existingId?:string
}

const FREQUENCIES: { value: RecurrenceFrequency; label: string }[] = [
  { value: 'none', label: 'Does not repeat' },
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'yearly', label: 'Yearly' },
  { value: 'custom', label: 'Custom' },
]

const INTERVAL_UNITS: Record<Exclude<RecurrenceFrequency, 'none'>, [string, string]> = {
  daily: ['day', 'days'],
  weekly: ['week', 'weeks'],
  custom: ['week', 'weeks'],
  monthly: ['month', 'months'],
  yearly: ['year', 'years'],
}

export function EventModal({ mode, draft, tags, onChange, onClose, onSave, onDelete,onDeleteOccurrence,nested=false,existingId,screenTimeTask }: EventModalProps) {
  const titleRef = useRef<HTMLInputElement>(null)
  const backdropRef = useRef<HTMLDivElement>(null)
  const showDifficulty=useEventDifficulty()
  const [error, setError] = useState('')
  const [editingDescription,setEditingDescription]=useState(false)
  const internalDescriptionLine=(line:string)=>/^\s*Task\s+ID\s*:\s*\S+\s*$/i.test(line)
  const [descriptionText,setDescriptionText]=useState(()=>draft.description.split('\n').filter(line=>!internalDescriptionLine(line)).join('\n').trim())
  const descriptionLines=draft.description.split('\n'),internalDescription=descriptionLines.filter(internalDescriptionLine)
  const visibleDescription=descriptionLines.filter(line=>!internalDescriptionLine(line)).join('\n').replace(/\n{3,}/g,'\n\n').trim()
  const [child,setChild]=useState<{id:string;draft:EventDraft}|null>(null)
  const folder=draft.eventKind==='folder'
  const childOpen=child!==null
  function updateChildren(items:{id:string;draft:EventDraft}[]){
    items=[...items].sort((a,b)=>(a.draft.date+'T'+a.draft.startTime).localeCompare(b.draft.date+'T'+b.draft.startTime))
    if(!items.length){onChange({...draft,folderChildren:items});return}
    const start=new Date(Math.min(...items.map(item=>combineDateAndTime(item.draft.date,item.draft.startTime).getTime())))
    const end=new Date(Math.max(start.getTime()+20*60000,...items.map(item=>item.draft.reminder?combineDateAndTime(item.draft.date,item.draft.startTime).getTime()+60000:combineDateAndTime(item.draft.endDate,item.draft.endTime).getTime())))
    onChange({...draft,folderChildren:items,date:toDateInput(start),startTime:toTimeInput(start),endDate:toDateInput(end),endTime:toTimeInput(end)})
  }
  function addChild(){
    const last=draft.folderChildren?.at(-1)?.draft,start=combineDateAndTime(last?.endDate||draft.date,last?.endTime||draft.startTime),end=new Date(start.getTime()+30*60000)
    setChild({id:crypto.randomUUID(),draft:{title:'',description:'',date:toDateInput(start),endDate:toDateInput(end),startTime:toTimeInput(start),endTime:toTimeInput(end),allDay:false,tagIds:[...draft.tagIds],scheduleType:draft.scheduleType,recurrence:{frequency:'none',interval:1,until:null}}})
  }
  const accent = tags.find((tag) => draft.tagIds.includes(tag.id))?.color ?? '#1a73e8'

  useEffect(() => {
    const viewport = window.visualViewport, backdrop = backdropRef.current
    if (!viewport || !backdrop) return
    const resize = () => {
      backdrop.style.setProperty('--event-viewport-height', `${viewport.height}px`)
      backdrop.style.setProperty('--event-viewport-top', `${viewport.offsetTop}px`)
    }
    resize()
    viewport.addEventListener('resize', resize)
    viewport.addEventListener('scroll', resize)
    return () => { viewport.removeEventListener('resize', resize); viewport.removeEventListener('scroll', resize) }
  }, [])
  useEffect(()=>{titleRef.current?.focus()},[])
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape'&&!childOpen) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose,childOpen])

  function update<K extends keyof EventDraft>(key: K, value: EventDraft[K]) {
    onChange({ ...draft, [key]: value })
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (!draft.title.trim()) {
      setError('Add a title for this event.')
      titleRef.current?.focus()
      return
    }
    if(draft.recurrence.frequency==='custom'&&!(draft.recurrence.customMode==='monthdates'?draft.recurrence.monthDays?.length:draft.recurrence.weekdays?.length)){setError('Choose at least one day to repeat on.');return}
    if (!(folder&&draft.folderChildren?.length)&&!draft.reminder && draft.endDate < draft.date) {
      setError('The end date must be on or after the start date.')
      return
    }
    if (!(folder&&draft.folderChildren?.length)&&!draft.reminder && !draft.allDay && draft.date === draft.endDate && draft.endTime <= draft.startTime) {
      setError('The end time must be after the start time.')
      return
    }
    if(!draft.allDay&&!draft.reminder){const minutes=(combineDateAndTime(draft.endDate,draft.endTime).getTime()-combineDateAndTime(draft.date,draft.startTime).getTime())/60000;if(minutes<(folder?20:5)){setError(folder?'Folders must last at least 20 minutes.':'Events must last at least 5 minutes.');return}}
    setError('')
    try{onSave()}catch(error){setError(error instanceof Error?error.message:'Could not save this event.')}
  }

  function toggleTag(id: string) {
    update(
      'tagIds',
      draft.tagIds.includes(id) ? draft.tagIds.filter((tagId) => tagId !== id) : [...draft.tagIds, id],
    )
  }

  const frequency = draft.recurrence.frequency
  const repeating = frequency !== 'none'
  const unit = frequency==='custom'&&draft.recurrence.customMode==='monthdates'?['month','months']:frequency === 'none' ? ['day', 'days'] : INTERVAL_UNITS[frequency]

  return (
    <><div ref={backdropRef} className="modal-backdrop" inert={Boolean(child)} aria-hidden={child?true:undefined} onMouseDown={onClose}>
      <form className="event-modal" role="dialog" aria-modal="true" aria-label={folder?'Event folder':nested?'Event inside folder':'Calendar event'} onMouseDown={(event) => event.stopPropagation()} onSubmit={handleSubmit}>
        <div className="modal-accent" style={{ background: accent }} />
        <div className="modal-top">
          <input
            ref={titleRef}
            className="title-input"
            value={draft.title}
            onChange={(event) => update('title', event.target.value)}
            placeholder="Add title"
            maxLength={120}
          />
          <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>
            <CloseIcon />
          </button>
        </div>

        <label className="field"><span>Type</span><select aria-label="Event type" value={folder?'folder':draft.reminder?'reminder':'event'} onChange={e=>onChange({...draft,eventKind:e.target.value==='folder'?'folder':undefined,reminder:e.target.value==='reminder',endDate:draft.date,...(e.target.value==='folder'?{...(existingId&&!folder?{folderChildren:[{id:existingId,draft:{...draft,eventKind:undefined,folderChildren:undefined}}]}:{}),allDay:false,...(nested?{recurrence:{frequency:'none',interval:1,until:null}}:{})}:{})})}><option value="event">Event</option><option value="reminder">Reminder</option><option value="folder" disabled={nested||(mode==='edit'&&draft.allDay)}>Folder</option></select></label>
        {folder&&<section className="folder-event-builder" aria-label="Events inside folder"><div className="folder-builder-heading"><strong>Events in this folder</strong><div className="folder-builder-actions"><button type="button" className="text-btn" onClick={()=>addChild()}>+ Add event</button></div></div><p className="quiet">Folders last at least 20 minutes and cannot contain other folders. The folder's time range fits its events. Events keep their own details. Repeating folders repeat all their events together. Nested events inherit the outer folder's repeat schedule.</p>{!(draft.folderChildren?.length)&&<p className="quiet">Add the first event to get started.</p>}{draft.folderChildren?.map(item=><div className="folder-builder-item" key={item.id}><button type="button" className="text-btn" onClick={()=>setChild(item)}>{item.draft.title}<small>{item.draft.date} · {item.draft.startTime}–{item.draft.endTime}</small></button><button type="button" className="text-btn" aria-label={'Remove '+item.draft.title+' from folder'} onClick={()=>updateChildren((draft.folderChildren||[]).filter(value=>value.id!==item.id))}>Remove from folder</button></div>)}</section>}
        {draft.reminder && <p className="quiet">A deadline or reminder with no duration. Choose a time, or leave it in the all-day row.</p>}
        {showDifficulty&&<label className="field"><span>Difficulty (optional)</span><input type="number" aria-label="Event difficulty" min="-1" max="100" step="1" inputMode="numeric" placeholder="None" value={draft.difficulty??''} onChange={e=>{const value=e.target.value===''?null:Number(e.target.value);if(value===null||value===-1||value>=0)update('difficulty',value)}}/><small>0 = downtime · 1–100 = difficulty · Use -1 to exclude from intensity and busy hours. Blank uses a neutral difficulty of 50 for intensity.</small></label>}
        <label className="field event-urgency-field">
          <span>Urgency <small>(optional)</small></span>
          <input type="number" aria-label="Event urgency" style={urgencyColor(draft.urgency)} min="0" max="99" step="1" inputMode="numeric" placeholder="None" value={draft.urgency ?? ''} onChange={event=>update('urgency',event.target.value===''?null:Number(event.target.value))}/>
          <small>0–99 · higher numbers mean more urgent. Leave blank for none.</small>
        </label>
        <label className="field">
          <span>Date</span>
          <div className="field-row event-time-range">
            <input
              type="date"
              aria-label="Start date"
              value={draft.date}
              onChange={(event) => {
                const date = event.target.value
                onChange({
                  ...draft,
                  date,
                  endDate: draft.endDate < date ? date : draft.endDate,
                })
              }}
              required
            />
            {!draft.reminder && <><span className="field-sep">to</span>
            <input type="date" aria-label="End date" value={draft.endDate} onChange={(event) => update('endDate', event.target.value)} required /></>}
          </div>
        </label>

        <label className="check-row">
          <input type="checkbox" disabled={folder||nested} checked={draft.allDay} onChange={(event) => update('allDay', event.target.checked)} />
          {draft.reminder ? 'No specific time' : 'All day'}
        </label>

        {!draft.allDay && (
          <label className="field">
            <span>Time (New York)</span>
            <div className="field-row event-time-range">
              <input type="time" aria-label="Start time" value={draft.startTime} onChange={(event) => update('startTime', event.target.value)} />
              {!draft.reminder && <><span className="field-sep">to</span>
              <input type="time" aria-label="End time" value={draft.endTime} onChange={(event) => update('endTime', event.target.value)} /></>}
            </div>
          </label>
        )}

        <label className="field">
          <span>Repeats</span>
          <select aria-label="Repeats"
            disabled={nested}
            value={draft.recurrence.frequency}
            onChange={(event) =>
              update('recurrence', {
                ...draft.recurrence,
                frequency: event.target.value as RecurrenceFrequency,
                interval: draft.recurrence.interval || 1,
                ...(event.target.value==='custom'?{weekdays:draft.recurrence.weekdays?.length?draft.recurrence.weekdays:[new Date(draft.date+'T12:00:00').getDay()]}:{}),
              })
            }
          >
            {FREQUENCIES.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>

        {repeating && (
          <div className="repeat-box">
            {frequency==='custom' && <label className="field"><span>Custom repeat pattern</span><select disabled={nested} value={draft.recurrence.customMode||'weekdays'} onChange={event=>update('recurrence',{...draft.recurrence,customMode:event.target.value as 'weekdays'|'monthdates',...(event.target.value==='monthdates'?{monthDays:draft.recurrence.monthDays?.length?draft.recurrence.monthDays:[new Date(draft.date+'T12:00:00').getDate()]}:{weekdays:draft.recurrence.weekdays?.length?draft.recurrence.weekdays:[new Date(draft.date+'T12:00:00').getDay()]})})}><option value="weekdays">Days of the week</option><option value="monthdates">Dates of the month</option></select></label>}
            {frequency==='custom'&&draft.recurrence.customMode==='monthdates'&&<fieldset disabled={nested} className="custom-month-days"><legend>Repeat on dates</legend>{Array.from({length:31},(_,index)=>index+1).map(day=><label key={day}><input type="checkbox" checked={Boolean(draft.recurrence.monthDays?.includes(day))} onChange={event=>{const selected=draft.recurrence.monthDays||[];update('recurrence',{...draft.recurrence,monthDays:event.target.checked?[...selected,day].sort((a,b)=>a-b):selected.filter(value=>value!==day)})}}/>{day}</label>)}<small>Dates missing from a month are skipped, such as the 31st in February.</small></fieldset>}
            {frequency==='custom'&&draft.recurrence.customMode!=='monthdates' && <fieldset disabled={nested} className="custom-repeat-days"><legend>Repeat on</legend>{['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'].map((name,day)=><label key={name}><input type="checkbox" checked={Boolean(draft.recurrence.weekdays?.includes(day))} onChange={event=>{const selected=draft.recurrence.weekdays||[];update('recurrence',{...draft.recurrence,weekdays:event.target.checked?[...selected,day].sort():selected.filter(value=>value!==day)})}}/>{name.slice(0,3)}</label>)}</fieldset>}
            <label className="field">
              <span>How often</span>
              <div className="field-row">
                <span className="quiet">Every</span>
                <input
                  type="number"
                  aria-label="Repeat interval"
                  min={1}
                  max={99}
                  disabled={nested} value={draft.recurrence.interval}
                  onChange={(event) =>
                    update('recurrence', {
                      ...draft.recurrence,
                      interval: Math.max(1, Number(event.target.value) || 1),
                    })
                  }
                />
                <span className="quiet">{draft.recurrence.interval === 1 ? unit[0] : unit[1]}</span>
              </div>
            </label>
            <label className="check-row">
              <input
                type="checkbox"
                disabled={nested} checked={Boolean(draft.recurrence.until)}
                onChange={(event) =>
                  update('recurrence', {
                    ...draft.recurrence,
                    until: event.target.checked ? draft.endDate : null,
                  })
                }
              />
              End on a date
            </label>
            {draft.recurrence.until && (
              <input
                type="date"
                disabled={nested} value={draft.recurrence.until}
                onChange={(event) => update('recurrence', { ...draft.recurrence, until: event.target.value })}
              />
            )}
            <p className="repeat-hint">{recurrenceLabel(draft.recurrence)}</p>
          </div>
        )}

        <div className="field">
          <span>Description</span>
          {editingDescription?<><textarea
            aria-label="Description"
            className="event-description-input"
            rows={3}
            value={descriptionText}
            onChange={event=>{setDescriptionText(event.target.value);update('description',[event.target.value,...internalDescription].filter(Boolean).join('\n\n'))}}
            placeholder="Add a description"
            maxLength={2000}
          /><button type="button" className="text-btn event-description-edit" onClick={()=>setEditingDescription(false)}>Done editing description</button></>:<><div className="event-description-preview"><ChatMarkdown text={visibleDescription||'No description'}/></div><button type="button" className="text-btn event-description-edit" onClick={()=>setEditingDescription(true)}>Edit description</button></>}
        </div>

        <label className="field"><span>Scheduling type</span><select aria-label="Scheduling type" value={draft.scheduleType||'fixed'} onChange={event=>update('scheduleType',event.target.value as 'fixed'|'planned')}><option value="fixed">{folder?'Fixed grouping':'Fixed event \u00b7 sync to Google Calendar'}</option><option value="planned">Agent-planned event</option></select></label>
        <div className="field">
          <span>Tags</span>
          <div className="tag-picker">
            {tags.length === 0 && <p className="quiet">Create tags in the sidebar to group events.</p>}
            {tags.map((tag) => {
              const selected = draft.tagIds.includes(tag.id)
              return (
                <button
                  key={tag.id}
                  type="button"
                  className={`tag-chip ${selected ? 'is-selected' : ''}`}
                  style={
                    selected
                      ? { background: tag.color, borderColor: tag.color, color: contrastText(tag.color) }
                      : { borderColor: tag.color, color: tag.color }
                  }
                  onClick={() => toggleTag(tag.id)}
                >
                  {tag.name}
                </button>
              )
            })}
          </div>
        </div>

        {error && <p className="form-error">{error}</p>}

        {screenTimeTask&&supportsScreenTime()&&<div className="event-screen-time-setting"><span>Screen Time</span><TaskScreenTimeButton task={screenTimeTask}/></div>}
        <div className="modal-actions">
          {onDeleteOccurrence && <button type="button" className="danger-btn" onClick={onDeleteOccurrence}>Remove occurrence from series</button>}
          {mode === 'edit' && onDelete && (
            <button type="button" className="danger-btn" onClick={onDelete}>
              <TrashIcon />
              Delete
            </button>
          )}
          <div className="modal-actions-right">
            <button type="button" className="text-btn" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="primary-btn">
              Save
            </button>
          </div>
        </div>
      </form>
    </div>{child&&<EventModal key={child.id} nested existingId={draft.folderChildren?.some(item=>item.id===child.id)?child.id:undefined} mode={draft.folderChildren?.some(item=>item.id===child.id)?'edit':'create'} draft={child.draft} tags={tags} onChange={value=>setChild({...child,draft:value})} onClose={()=>setChild(null)} onSave={()=>{const old=draft.folderChildren?.find(item=>item.id===child.id);const converted=old&&old.draft.eventKind!=='folder'&&child.draft.eventKind==='folder';updateChildren([...(draft.folderChildren||[]).filter(item=>item.id!==child.id),{...child,id:converted?crypto.randomUUID():child.id}]);setChild(null)}}/>}</>
  )
}
