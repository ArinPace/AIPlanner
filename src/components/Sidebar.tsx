import {useLaptopLayout} from '../lib/useLaptopLayout'
import {ColorPicker} from './ColorPicker'
import {TagDeletePopover} from './TagDeletePopover'
import {tagAppearance} from '../lib/eventAppearance'
import {ScreenTimeIcon} from './Icons'
import {nativeRequest,supportsScreenTime} from '../lib/platform'
import {replicaContext} from '../lib/localReplica'
import { TagChart } from './TagChart'
import { useLayoutEffect,useRef,useState, type FormEvent,type CSSProperties } from 'react'
import type { CalendarEvent, CalendarView, Tag } from '../types'
import { nextTagColor } from '../lib/colors'
import { PlusIcon, EditIcon, TrashIcon } from './Icons'
import type {ScheduleType} from '../lib/eventType'
import {FixedCalendarSync} from './FixedCalendarSync'

type SidebarProps = {
  open: boolean
  view: CalendarView
  onViewChange: (view: CalendarView) => void
  cursor: Date
  onCreate: () => void
  events: CalendarEvent[]
  tags: Tag[]
  hiddenTagIds: Set<string>
  hiddenTypes:ScheduleType[]
  onToggleType:(type:ScheduleType)=>void
  onToggleAllTags: () => void
  onReorderTag: (from:string,to:string)=>void
  onToggleTag: (id: string) => void
  onUpdateTag: (tag: Tag) => void
  onAddTag: (tag: Tag) => void
  onDeleteTag: (id: string) => void
  onOpenTag: (id:string)=>void
}

export function Sidebar({
  open,
  view,
  onViewChange,
  cursor,
  onCreate,
  events,
  tags,
  hiddenTagIds,
  hiddenTypes,
  onToggleType,
  onToggleAllTags,
  onReorderTag,
  onToggleTag,
  onAddTag,
  onUpdateTag,
  onDeleteTag,
  onOpenTag,
}: SidebarProps) {
  const laptop=useLaptopLayout()
  const [deleting,setDeleting]=useState<{tag:Tag;anchor:HTMLButtonElement}|null>(null)
  const [hoveredTag,setHoveredTag]=useState<string|null>(null)
  const listRef=useRef<HTMLUListElement>(null)
  const pending=useRef<{id:string;x:number;y:number;row:HTMLLIElement;pointer:number;positions:{id:string;center:number}[];height:number;origin:number}|null>(null)
  const suppressClick=useRef(false)
  const [drag,setDrag]=useState<{id:string;delta:number;target:string;height:number}|null>(null)
  const dragRef=useRef<typeof drag>(null)
  const dropRects=useRef<Map<string,DOMRect>|null>(null)
  useLayoutEffect(()=>{
   if(!dropRects.current)return
   const previous=dropRects.current;dropRects.current=null
   if(matchMedia('(prefers-reduced-motion: reduce)').matches)return
   listRef.current?.querySelectorAll<HTMLElement>('[data-sidebar-tag]').forEach(row=>{const old=previous.get(row.dataset.sidebarTag!),now=row.getBoundingClientRect();if(old&&Math.abs(old.top-now.top)>1)row.animate([{transform:`translateY(${old.top-now.top}px)`},{transform:'translateY(0)'}],{duration:160,easing:'cubic-bezier(.2,.8,.2,1)'})})
  },[tags])
  function finishDrag(commit:boolean){
   const held=pending.current,drag=dragRef.current
   if(!commit)suppressClick.current=false
   if(drag&&commit&&drag.target!==drag.id){
    dropRects.current=new Map([...listRef.current!.querySelectorAll<HTMLElement>('[data-sidebar-tag]')].map(row=>[row.dataset.sidebarTag!,row.getBoundingClientRect()]))
    onReorderTag(drag.id,drag.target)
   }
   else if(drag&&held&&!matchMedia('(prefers-reduced-motion: reduce)').matches)held.row.animate([{transform:getComputedStyle(held.row).transform},{transform:'translateY(0) scale(1)'}],{duration:140,easing:'ease-out'})
   if(held?.row.hasPointerCapture(held.pointer))held.row.releasePointerCapture(held.pointer)
   pending.current=null;dragRef.current=null;setDrag(null);setTimeout(()=>{suppressClick.current=false},0)
  }
  const allSelected=tags.map(tag=>tag.id).every(id=>!hiddenTagIds.has(id))
  const [chart, setChart] = useState(false)
  const [adding, setAdding] = useState(false)
  const [draftTagId,setDraftTagId]=useState(()=>crypto.randomUUID())
  const [screenTimeError,setScreenTimeError]=useState('')
  function openTagScreenTime(id:string,title:string){setScreenTimeError('');void nativeRequest({action:'tagScreenTime',account:replicaContext().account,tag:{id,name:title}}).catch(error=>setScreenTimeError(error instanceof Error?error.message:'Could not open tag blocking.'))}
  const [editing,setEditing]=useState<string|null>(null)
  const [name, setName] = useState('')
  const [color, setColor] = useState(nextTagColor(tags))
  const [translucent,setTranslucent]=useState(true)

  function editTag(tag:Tag){setEditing(tag.id);setName(tag.name);setColor(tag.color);setTranslucent(tag.translucent!==false);setAdding(true)}

  function submitTag(event: FormEvent) {
    event.preventDefault()
    const trimmed = name.trim()
    if (!trimmed) return
    ;(editing?onUpdateTag:onAddTag)({
      id: editing || draftTagId,
      name: trimmed,
      color,
      translucent,
    })
    setEditing(null)
    setName('')
    setColor(nextTagColor([...tags, { id: 'temp', name: trimmed, color }]))
    setAdding(false)
  }

  return (
    <aside onMouseLeave={()=>setHoveredTag(null)} className={`sidebar ${open ? 'is-open' : ''}`}>
      <div className="sidebar-calendar-controls"><button type="button" className="create-btn sidebar-create" aria-label="Create event" title="Create event" onClick={onCreate}>
        <PlusIcon />
      </button>

      <div className="view-switch sidebar-view-switch" role="group" aria-label="Calendar view">
        {(['day', 'week', 'month', 'year'] as const).map(option => (
          <button key={option} type="button" aria-pressed={view === option} className={view === option ? 'is-active' : ''} onClick={() => onViewChange(option)}>
            {option==='week'?'Week':option[0].toUpperCase() + option.slice(1)}
          </button>
        ))}
      </div>
      </div><section className="event-type-filter" aria-label="Event visibility">
        <h2>Show events</h2>
        <label><input type="checkbox" checked={!hiddenTypes.includes('fixed')} onChange={()=>onToggleType('fixed')}/>Fixed events</label>
        <label><input type="checkbox" checked={!hiddenTypes.includes('planned')} onChange={()=>onToggleType('planned')}/>Agent-planned events</label>
        <div hidden><FixedCalendarSync/></div>
      </section>

      {deleting&&<TagDeletePopover tag={deleting.tag} anchor={deleting.anchor} count={events.filter(event=>event.tagIds.includes(deleting.tag.id)).length} onCancel={()=>setDeleting(null)} onDelete={()=>{onDeleteTag(deleting.tag.id);setDeleting(null);setAdding(false);setEditing(null)}}/>}
      <section className="tag-section">
        <div className="tag-section-head">
          <h2>{laptop?'Lists':'Tags'} <button type="button" className="tag-select-all icon-btn" aria-label={allSelected?'Unselect all tags':'Select all tags'} title={allSelected?'Unselect all tags':'Select all tags'} onClick={onToggleAllTags}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="3"/>{allSelected?<path d="M8 12h8"/>:<path d="m7 12 3 3 7-7"/>}</svg></button></h2>
          <div className="tag-heading-actions"><button type="button" className="icon-btn" aria-label="Show tag statistics" title="Tag statistics" onClick={()=>setChart(true)}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M11 3a9 9 0 1 0 10 10H11V3Z" stroke="currentColor" strokeWidth="1.7"/><path d="M14 2v8h8a9 9 0 0 0-8-8Z" stroke="currentColor" strokeWidth="1.7"/></svg></button>
          <button type="button" className="icon-btn" aria-label="Add tag" onClick={() => {setEditing(null);setDraftTagId(crypto.randomUUID());setName('');setColor(nextTagColor(tags));setTranslucent(true);setAdding(value=>!value)}}>
            <PlusIcon size={16} />
          </button></div>
        </div>

        {adding && (
          <form className="tag-form" onSubmit={submitTag}>
            <input
              type="text"
              value={name}
              onChange={(event) => setName(event.target.value)}
              aria-label="Tag name"
              placeholder="Tag name"
              maxLength={24}
              autoFocus
            />
            <ColorPicker color={color} onChange={setColor}/>
            <label className="tag-translucence"><input type="checkbox" checked={translucent} onChange={event=>setTranslucent(event.target.checked)}/>Translucent events</label>
            <div className="tag-form-actions">{editing&&<button type="button" className="text-btn danger-text" onClick={event=>{const tag=tags.find(tag=>tag.id===editing);if(tag)setDeleting({tag,anchor:event.currentTarget})}}>Delete tag</button>}{supportsScreenTime()&&<button type="button" className="icon-btn" aria-label="Screen Time for tag" title="Screen Time for this tag" disabled={!name.trim()} onClick={()=>openTagScreenTime(editing||draftTagId,name.trim())}><ScreenTimeIcon/></button>}
              <button type="button" className="text-btn" onClick={() => setAdding(false)}>
                Cancel
              </button>
              <button type="submit" className="text-btn accent">
                {editing?'Save':'Add'}
              </button>
            </div>
          </form>
        )}

        {screenTimeError&&<p role="alert" className="form-error">{screenTimeError}</p>}
        <ul ref={listRef} className={'tag-list'+(drag?' is-reordering':'')}>
          {laptop&&<li className="combined-list-entry"><button type="button" className="combined-list-open" aria-label="Open Combined list" onClick={()=>onOpenTag('combined')}><svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="5" width="13" height="16" rx="2"/><path d="M8 3h11a2 2 0 0 1 2 2v11M6 10h7M6 14h7"/></svg><span>Combined</span></button></li>}
          {tags.map((tag) => {
            const visible = !hiddenTagIds.has(tag.id)
            const appearance=tagAppearance(tag.color,false,tag.translucent!==false)
            return (
              <li key={tag.id} data-sidebar-tag={tag.id} tabIndex={0} aria-label={'Reorder '+tag.name} className={drag?.id===tag.id?'is-tag-lifted':drag?'is-tag-shifting':''} style={drag?{transform:drag.id===tag.id?'translateY(var(--tag-drag-y,0px)) scale(1.025)':(()=>{const from=tags.findIndex(item=>item.id===drag.id),to=tags.findIndex(item=>item.id===drag.target),index=tags.findIndex(item=>item.id===tag.id);const shift=from<to&&index>from&&index<=to?-drag.height:from>to&&index>=to&&index<from?drag.height:0;return `translateY(${shift}px) rotate(${shift?(index%2?-.6:.6):0}deg)`})()}:undefined}
                onKeyDown={event=>{if(event.target!==event.currentTarget||!['ArrowUp','ArrowDown'].includes(event.key))return;event.preventDefault();const index=tags.findIndex(item=>item.id===tag.id),target=tags[index+(event.key==='ArrowUp'?-1:1)];if(target)onReorderTag(tag.id,target.id)}}
                onClickCapture={event=>{if(suppressClick.current){event.preventDefault();event.stopPropagation();suppressClick.current=false}}}
                onContextMenu={event=>{if(pending.current||drag)event.preventDefault()}}
                onPointerDown={event=>{if(event.button!==0||(event.target as Element).closest('input,.tag-action-edit,.sidebar-check-target')||!(event.target as Element).closest('.tag-edit'))return;const row=event.currentTarget;suppressClick.current=false;row.style.setProperty('--tag-drag-y','0px');pending.current={id:tag.id,x:event.clientX,y:event.clientY,row,pointer:event.pointerId,height:row.offsetHeight,origin:row.offsetTop,positions:[...listRef.current!.querySelectorAll<HTMLElement>('[data-sidebar-tag]')].map(item=>({id:item.dataset.sidebarTag!,center:item.offsetTop+item.offsetHeight/2}))}}}
                onPointerMove={event=>{const held=pending.current;if(!held)return;const delta=event.clientY-held.y;if(!dragRef.current&&Math.hypot(event.clientX-held.x,delta)<3)return;event.preventDefault();if(!dragRef.current){held.row.setPointerCapture(held.pointer);suppressClick.current=true;setHoveredTag(null)}const position=held.origin+delta+held.height/2,target=held.positions.reduce((best,item)=>Math.abs(item.center-position)<Math.abs(best.center-position)?item:best,held.positions.find(item=>item.id===held.id)!);const next={id:held.id,delta,target:target.id,height:held.height},previous=dragRef.current;dragRef.current=next;held.row.style.setProperty('--tag-drag-y',delta+'px');if(!previous||previous.target!==next.target)setDrag(next)}}
                onPointerUp={()=>finishDrag(true)} onPointerCancel={()=>finishDrag(false)}>
                <div className="tag-item" style={{'--tag-color':tag.color,'--tag-fill':appearance.background,'--tag-ink':appearance.color} as CSSProperties}>
                  <label className="sidebar-check-target" onMouseEnter={()=>{if(!drag)setHoveredTag(tag.id)}} onMouseLeave={()=>setHoveredTag(null)}><input aria-label={`Show ${tag.name} events`} type="checkbox" checked={visible} onChange={() => onToggleTag(tag.id)} /></label>
                  <button type="button" className="tag-edit" aria-label={laptop?`Open ${tag.name} list`:`Edit ${tag.name} tag`} onClick={()=>laptop?onOpenTag(tag.id):editTag(tag)}><span className="tag-name">{tag.name}</span></button>
                </div>
                {supportsScreenTime()&&<button type="button" className="icon-btn" aria-label={'Screen Time for '+tag.name+' tag'} onClick={()=>openTagScreenTime(tag.id,tag.name)}><ScreenTimeIcon/></button>}
                <button
                  type="button"
                  className="icon-btn tag-action-edit"
                  aria-label={laptop?`Edit ${tag.name}`:`Delete ${tag.name}`}
                  onClick={event=>laptop?editTag(tag):setDeleting({tag,anchor:event.currentTarget})}
                >
                  {laptop?<EditIcon size={16}/>:<TrashIcon size={14}/>}
                </button>
              </li>
            )
          })}
        </ul>
      </section>
      {open&&hoveredTag&&<style>{`[data-calendar-tags]{filter:saturate(.35) opacity(.4) blur(1.2px)}[data-calendar-tags~="${CSS.escape(hoveredTag)}"]{filter:saturate(1.8) contrast(1.12) brightness(1.05)}`}</style>}
      {chart && <TagChart events={events} tags={tags} cursor={cursor} onClose={()=>setChart(false)} />}
    </aside>
  )
}
