import {useLaptopLayout} from '../lib/useLaptopLayout'
import {changeChecklistPage,peekChecklistCache} from '../lib/api'
import type {PlannerTextFile} from '../lib/files'
import {usesPhoneLayout} from '../lib/platform'
import {ChecklistFiltersContext} from '../lib/checklistFilters'
import {useChecklistSort,setChecklistSort} from '../lib/checklistSortMode'
import {createContext,useCallback,useEffect,useRef,useState,useMemo,useLayoutEffect,type ReactNode} from 'react'
import {PlusIcon,CloseIcon} from './Icons'
export const ChecklistSheetToolbar=createContext<HTMLElement|null>(null)
export function ChecklistSheet({open,title,page,onPageChange,onClose,children,customPages=[],pageColors={},expandRequest=0}:{open:boolean;title:string;page:string;onPageChange:(page:string)=>void;onClose:()=>void;children:ReactNode;customPages?:PlannerTextFile[];pageColors?:Record<string,string>;expandRequest?:number}){
 const [sidebarOpen,setSidebarOpen]=useState(false),[fullscreen,setFullscreen]=useState(false)
 const laptop=useLaptopLayout(),sidebarVisible=sidebarOpen&&!laptop
 useEffect(()=>{if(expandRequest>0)setFullscreen(true)},[expandRequest])
 const [expandedBounds,setExpandedBounds]=useState<{left:number;top:number;width:number;height:number}|null>(null)
 useLayoutEffect(()=>{
  if(!open||!fullscreen||usesPhoneLayout()||(!window.plannerNativeDesktop&&!matchMedia('(min-width:700px) and (any-hover:hover) and (any-pointer:fine)').matches)){setExpandedBounds(null);return}
  const main=document.querySelector<HTMLElement>('.calendar-main')
  if(!main)return
  const measure=()=>{const rect=main.getBoundingClientRect();setExpandedBounds({left:rect.left,top:rect.top,width:rect.width,height:rect.height})}
  measure();const observer=new ResizeObserver(measure);observer.observe(main)
  window.addEventListener('resize',measure)
  return()=>{observer.disconnect();window.removeEventListener('resize',measure)}
 },[open,fullscreen])
 const expandedStyle=fullscreen&&expandedBounds?{inset:'auto',...expandedBounds,maxWidth:'none',maxHeight:'none',paddingTop:0}:{}

 const sort=useChecklistSort()
 const [sortOpen,setSortOpen]=useState(false)
 const sortMenu=useRef<HTMLDivElement>(null)
 useEffect(()=>{if(!sortOpen)return;const dismiss=(event:PointerEvent)=>{if(!sortMenu.current?.contains(event.target as Node))setSortOpen(false)};const escape=(event:KeyboardEvent)=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();setSortOpen(false)}};document.addEventListener('pointerdown',dismiss);document.addEventListener('keydown',escape,true);return()=>{document.removeEventListener('pointerdown',dismiss);document.removeEventListener('keydown',escape,true)}},[sortOpen])
 const [hideUnrated,setHideUnrated]=useState(()=>localStorage.getItem('planner-checklist-hide-unrated')==='true'),[query,setQuery]=useState(''),[searchOpen,setSearchOpen]=useState(false)
 const searchInput=useRef<HTMLInputElement>(null)
 const filters=useMemo(()=>({hideUnrated,query}),[hideUnrated,query])
 useEffect(()=>{if(searchOpen)searchInput.current?.focus()},[searchOpen])
 useEffect(()=>{if(!open)return;const find=(event:KeyboardEvent)=>{if((event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==='f'){event.preventDefault();setSearchOpen(true);searchInput.current?.focus();searchInput.current?.select()}};document.addEventListener('keydown',find);return()=>document.removeEventListener('keydown',find)},[open])
 const pages=useMemo(()=>['combined',...customPages.map(note=>note.id)],[customPages])
 const pageName=(id:string)=>id==='combined'?'Combined':customPages.find(note=>note.id===id)?.name||'Checklist'
 const [pageEditor,setPageEditor]=useState<{id?:string;name:string}|null>(null),[pageSaving,setPageSaving]=useState(false),[pageError,setPageError]=useState('')
 async function savePage(remove=false){
  if(!pageEditor||pageSaving)return
  if(remove&&!window.confirm('Delete this page and its tag, all its tasks, and their linked calendar events?'))return
  setPageSaving(true);setPageError('')
  try{const revision=peekChecklistCache()?.revision;if(revision===undefined)throw Error('Reload your checklists before editing pages.');const saved=await changeChecklistPage({action:remove?'delete':pageEditor.id?'rename':'create',id:pageEditor.id,name:remove?undefined:pageEditor.name,revision});setPageEditor(null);if(remove){if(page===pageEditor.id)onPageChange(customPages.find(note=>note.id!==pageEditor.id)?.id||'combined')}else onPageChange(saved.id)}catch(error){setPageError(error instanceof Error?error.message:'Could not save page.')}finally{setPageSaving(false)}
 }
 const pageIndex=pages.indexOf(page)
 useEffect(()=>{if(!open)return;const navigate=(event:KeyboardEvent)=>{if(!['ArrowLeft','ArrowRight'].includes(event.key)||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey||sortOpen||pageEditor)return;const target=event.target;if(target instanceof Element&&target.closest('input,textarea,select,[contenteditable="true"],[role="menu"],[role="slider"]'))return;if(!ref.current?.contains(target as Node)&&target!==document.body)return;const next=pages[pageIndex+(event.key==='ArrowRight'?1:-1)];if(next){event.preventDefault();onPageChange(next)}};document.addEventListener('keydown',navigate);return()=>document.removeEventListener('keydown',navigate)},[open,pageIndex,sortOpen,pageEditor,onPageChange,pages])

 const gesturePage=useRef(page);gesturePage.current=page
 const wheelGesture=useRef({distance:0,last:0,finished:false,delta:0})
 const track=useRef<HTMLDivElement>(null)
 const ref=useRef<HTMLDialogElement>(null),changePage=useRef(onPageChange);changePage.current=onPageChange
 const [toolbarTarget,setToolbarTarget]=useState<HTMLDivElement|null>(null),[offset,setOffset]=useState(0),[paging,setPaging]=useState(false),[closing,setClosing]=useState(false)
 const closeRef=useRef(onClose);closeRef.current=onClose
 const closeTimer=useRef<ReturnType<typeof setTimeout>|null>(null),closingRef=useRef(false)
 const dismiss=useCallback(()=>{const node=ref.current;if(!node||closingRef.current)return;closingRef.current=true;setClosing(true);setOffset(node.offsetHeight+48);closeTimer.current=setTimeout(()=>closeRef.current(),window.matchMedia('(prefers-reduced-motion: reduce)').matches?0:240)},[])
 useEffect(()=>()=>{if(closeTimer.current)clearTimeout(closeTimer.current)},[])
 const [height,setHeight]=useState<number|null>(null),[viewport,setViewport]=useState(()=>window.innerHeight),[pulse,setPulse]=useState(false)
 const drag=useRef<{y:number;height:number}|null>(null),pulseTimer=useRef<ReturnType<typeof setTimeout>|null>(null)
 const maxHeight=Math.max(200,viewport-64),minHeight=Math.min(280,maxHeight)
 const signal=useCallback(()=>{setPulse(true);if(pulseTimer.current)clearTimeout(pulseTimer.current);pulseTimer.current=setTimeout(()=>setPulse(false),900)},[])
 useEffect(()=>()=>{if(pulseTimer.current)clearTimeout(pulseTimer.current)},[])
 useEffect(()=>{const resize=()=>{setViewport(window.innerHeight);setHeight(value=>value===null?null:Math.min(value,Math.max(200,window.innerHeight-64)))};window.addEventListener('resize',resize);return()=>window.removeEventListener('resize',resize)},[])
 const resizeTo=(value:number)=>setHeight(Math.max(minHeight,Math.min(maxHeight,value)))
 useEffect(()=>{if(!open){if(closeTimer.current)clearTimeout(closeTimer.current);closingRef.current=false;setClosing(false);setOffset(0)};if(!open)window.dispatchEvent(new CustomEvent('planner-client-settings',{detail:{open:false}}));if(open&&!ref.current?.open){if(!usesPhoneLayout()&&(window.plannerNativeDesktop||matchMedia('(min-width:700px) and (any-hover:hover) and (any-pointer:fine)').matches))ref.current?.show();else ref.current?.showModal();}else if(!open&&ref.current?.open)ref.current.close()},[open])
 useEffect(()=>{if(!open)return;const escape=(event:KeyboardEvent)=>{if(event.key==='Escape'&&!event.defaultPrevented&&!document.querySelector('dialog:modal')){event.preventDefault();dismiss()}};document.addEventListener('keydown',escape);return()=>document.removeEventListener('keydown',escape)},[open,dismiss])
 useEffect(()=>{
  const node=ref.current;if(!open||!node)return
  let frame=0,pendingSlide=0,wheelStartOffset=0,wheelTimer:ReturnType<typeof setTimeout>|undefined
  const paint=()=>{frame=0;if(track.current){track.current.style.transition="none";track.current.style.transform=`translate3d(calc(${-100*pages.indexOf(gesturePage.current)}% + ${pendingSlide}px),0,0)`}}
  let start:{x:number;y:number;dismiss:boolean}|null=null,signaled=false,down=0,horizontal=0,touchX=0,touchAt=0,touchVelocity=0,touchStartOffset=0
  const begin=(target:EventTarget|null,x:number,y:number)=>{
   if(node.querySelector('.checklist-page-editor'))return;signaled=false;down=0;horizontal=0;touchX=x;touchAt=performance.now();touchVelocity=0
   touchStartOffset=track.current?new DOMMatrixReadOnly(getComputedStyle(track.current).transform).m41+pages.indexOf(gesturePage.current)*(track.current?.parentElement?.clientWidth||node.clientWidth):0
   start=target instanceof Element&&!target.closest('input,textarea,button,select')?{x,y,dismiss:Boolean(target.closest('header'))||(node.querySelector('[data-checklist-active="true"] .apple-note-scroll')?.scrollTop||0)<=0}:null
  }
  const move=(x:number,y:number,event:Event)=>{
   if(!start)return
   const dx=x-start.x,dy=y-start.y
   if(!horizontal&&dy>4&&dy>Math.abs(dx)*1.3&&start.dismiss){if(event.cancelable)event.preventDefault();down=dy;setOffset(dy);return}
   if(!horizontal&&Math.abs(dy)>20&&Math.abs(dy)>Math.abs(dx)){start=null;return}
   if(Math.abs(dx)<4||(!horizontal&&Math.abs(dx)<=Math.abs(dy)*1.3))return
   if(event.cancelable)event.preventDefault()
   if(!signaled){signaled=true;signal();setPaging(true)}
   const now=performance.now();touchVelocity=(x-touchX)/Math.max(8,now-touchAt);touchX=x;touchAt=now
   horizontal=dx
   const allowed=pages.indexOf(gesturePage.current)===0?Math.min(0,dx):pages.indexOf(gesturePage.current)===pages.length-1?Math.max(0,dx):dx
   if(!frame)frame=requestAnimationFrame(paint)
   pendingSlide=Math.max(-(track.current?.parentElement?.clientWidth||node.clientWidth),Math.min((track.current?.parentElement?.clientWidth||node.clientWidth),touchStartOffset+allowed))
  }
  const finish=(cancel=false,threshold=(track.current?.parentElement?.clientWidth||node.clientWidth)*.23)=>{
   if(frame){cancelAnimationFrame(frame);frame=0}
   let next=gesturePage.current
   if(!cancel&&Math.abs(horizontal)>threshold){next=pages[Math.max(0,Math.min(pages.length-1,pages.indexOf(gesturePage.current)+(horizontal<0?1:-1)))]}
   if(track.current){track.current.style.transition="";track.current.style.transform=`translate3d(${-100*pages.indexOf(next)}%,0,0)`}
   const shouldDismiss=!cancel&&down>=42
   if(shouldDismiss)dismiss()
   if(!cancel&&Math.abs(horizontal)>threshold){gesturePage.current=next;changePage.current(next)}
   start=null;down=0;horizontal=0;if(!shouldDismiss)setOffset(0);setPaging(false)
  }
  const touchStart=(event:TouchEvent)=>{if(event.touches.length===1)begin(event.target,event.touches[0].clientX,event.touches[0].clientY);else start=null}
  const touchMove=(event:TouchEvent)=>{if(event.touches.length===1)move(event.touches[0].clientX,event.touches[0].clientY,event)}
  const end=()=>finish(false,performance.now()-touchAt<80&&Math.abs(touchVelocity)>.5?24:(track.current?.parentElement?.clientWidth||node.clientWidth)*.23),cancel=()=>finish(true)
  const wheel=(event:WheelEvent)=>{
   if(event.ctrlKey||event.metaKey||node.querySelector('.checklist-page-editor'))return
   const gesture=wheelGesture.current,now=event.timeStamp||performance.now(),gap=now-gesture.last
   // Momentum can dip then spike during a single stroke. Re-arm only after
   // a real pause plus a renewed impulse, never on amplitude alone. Use the
   // event timestamp so a busy render cannot manufacture a pause.
   const impulse=Math.abs(event.deltaX)
   const reversed=gesture.distance*event.deltaX<0&&(impulse>=50||(gap>55&&impulse>=24))
   const newBurst=gesture.finished&&gap>55&&impulse>=24&&impulse>gesture.delta*3
   const repeatedStroke=gesture.finished&&gap>65&&impulse>=50&&impulse>=gesture.delta*.95
   const fresh=!gesture.last||gap>160||reversed||newBurst||repeatedStroke
   if(fresh){
    gesture.distance=0;gesture.finished=false;gesture.delta=0;signaled=false
    if(wheelTimer)clearTimeout(wheelTimer)
    wheelStartOffset=track.current?new DOMMatrixReadOnly(getComputedStyle(track.current).transform).m41+pages.indexOf(gesturePage.current)*(track.current?.parentElement?.clientWidth||node.clientWidth):0
   }
   if(!horizontal&&Math.abs(event.deltaX)<=Math.abs(event.deltaY)*1.1)return
   if(event.target instanceof Element&&event.target.closest('input,textarea,select'))return
   const elapsed=fresh?16:gesture.last?Math.max(8,now-gesture.last):16,previousDelta=gesture.delta
   gesture.last=now
   if(event.cancelable)event.preventDefault()
   if(gesture.finished){gesture.delta=Math.abs(event.deltaX);return}
   const delta=event.deltaX*(event.deltaMode===1?16:event.deltaMode===2?(track.current?.parentElement?.clientWidth||node.clientWidth):1)
   gesture.delta=Math.abs(delta);gesture.distance+=delta
   horizontal=-gesture.distance
   const allowed=pages.indexOf(gesturePage.current)===0?Math.min(0,horizontal):pages.indexOf(gesturePage.current)===pages.length-1?Math.max(0,horizontal):horizontal
   pendingSlide=Math.max(-(track.current?.parentElement?.clientWidth||node.clientWidth),Math.min((track.current?.parentElement?.clientWidth||node.clientWidth),wheelStartOffset+allowed))
   if(!signaled){signaled=true;signal();setPaging(true)}
   if(!frame)frame=requestAnimationFrame(paint)
   if(wheelTimer)clearTimeout(wheelTimer)
   const threshold=Math.min(70,(track.current?.parentElement?.clientWidth||node.clientWidth)*.18)
   if(Math.abs(gesture.distance)>threshold&&((Math.abs(delta)>=50&&Math.abs(delta)/elapsed>.65)||(previousDelta>8&&Math.abs(delta)<previousDelta*.55))){gesture.finished=true;finish(false,threshold);return}
   wheelTimer=setTimeout(()=>{gesture.finished=true;finish(false,threshold)},55)
  }
  node.addEventListener('touchstart',touchStart,{capture:true,passive:true});node.addEventListener('touchmove',touchMove,{capture:true,passive:false})
  node.addEventListener('touchend',end,true);node.addEventListener('touchcancel',cancel,true)
  node.addEventListener('wheel',wheel,{capture:true,passive:false})
  return()=>{if(wheelTimer)clearTimeout(wheelTimer);if(frame)cancelAnimationFrame(frame);node.removeEventListener('touchstart',touchStart,true);node.removeEventListener('touchmove',touchMove,true);node.removeEventListener('touchend',end,true);node.removeEventListener('touchcancel',cancel,true);node.removeEventListener('wheel',wheel,true)}
 },[open,signal,dismiss,pages])

 return <>{open&&<div className="desktop-checklist-backdrop" style={expandedStyle} aria-hidden="true" onClick={dismiss}/>}<dialog ref={ref} className={"checklist-sheet"+(laptop?" is-laptop-list":"")+(sidebarVisible?" has-notes-sidebar":"")+(fullscreen?" is-fullscreen":"")+(paging?" is-paging":"")+(closing?" is-closing":"")} style={{...expandedStyle,...(height===null||fullscreen?{}:{height}),...(offset?{transform:`translateY(${offset}px)`}:{})}} aria-label={title} onClickCapture={event=>{if(!sidebarVisible||!(event.target instanceof Element)||event.target.closest('button,a,input,textarea,select,[contenteditable="true"],#checklist-notes-sidebar'))return;const text=Array.from(event.target.childNodes).some(node=>{if(node.nodeType!==Node.TEXT_NODE||!node.textContent?.trim())return false;const range=document.createRange();range.selectNodeContents(node);return Array.from(range.getClientRects()).some(rect=>event.clientX>=rect.left&&event.clientX<=rect.right&&event.clientY>=rect.top&&event.clientY<=rect.bottom)});if(!text)setSidebarOpen(false)}} onCancel={e=>{e.preventDefault();dismiss()}} onClick={e=>{if(e.target===ref.current){const r=ref.current.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dismiss()}}}><header><button type="button" className="checklist-sheet-handle" role="slider" aria-label="Resize task sheet" aria-orientation="vertical" aria-valuemin={minHeight} aria-valuemax={maxHeight} aria-valuenow={Math.round(height??Math.min(viewport*.76,maxHeight))} onPointerDown={e=>{e.preventDefault();e.currentTarget.setPointerCapture(e.pointerId);drag.current={y:e.clientY,height:ref.current!.getBoundingClientRect().height}}} onPointerMove={e=>{if(drag.current){const proposed=drag.current.height+drag.current.y-e.clientY;resizeTo(proposed);setOffset(Math.max(0,minHeight-proposed))}}} onPointerUp={e=>{if(drag.current&&drag.current.height+drag.current.y-e.clientY<minHeight)dismiss();else setOffset(0);drag.current=null;if(e.currentTarget.hasPointerCapture(e.pointerId))e.currentTarget.releasePointerCapture(e.pointerId)}} onPointerCancel={()=>{drag.current=null;setOffset(0)}} onKeyDown={e=>{if(['ArrowUp','ArrowDown','Home','End'].includes(e.key)){e.preventDefault();resizeTo(e.key==='Home'?minHeight:e.key==='End'?maxHeight:(height??ref.current!.getBoundingClientRect().height)+(e.key==='ArrowUp'?40:-40))}}}/><div className="checklist-sheet-toolbar"><div className="checklist-sidebar-controls">{laptop?<button type="button" className="icon-btn checklist-close" aria-label="Close list" title="Close list" onClick={dismiss}><CloseIcon size={20}/></button>:<><button type="button" className="icon-btn checklist-sidebar-toggle" aria-label="Toggle task notes sidebar" aria-expanded={sidebarVisible} aria-controls="checklist-notes-sidebar" onClick={()=>setSidebarOpen(value=>!value)}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M9 4v16"/></svg></button>{sidebarVisible&&<button type="button" className="icon-btn checklist-page-add" aria-label="Add checklist page" title="Add page" onClick={()=>{setPageError('');setPageEditor({name:''})}}><PlusIcon size={20}/></button>}</>}</div><div className="checklist-sheet-actions"><button type="button" className="icon-btn" aria-label="Hide tasks without urgency" aria-pressed={hideUnrated} title="Hide tasks without urgency" onClick={()=>setHideUnrated(value=>{localStorage.setItem('planner-checklist-hide-unrated',String(!value));return !value})}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="4"/>{hideUnrated&&<path d="m7 12 3 3 7-7"/>}</svg></button><button type="button" className="icon-btn" aria-label="Search tasks" aria-expanded={searchOpen} title="Search tasks (⌘/Ctrl+F)" onClick={()=>{setSearchOpen(value=>!value);if(searchOpen)setQuery('')}}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></svg></button><div className="checklist-sort-control" ref={sortMenu}><button type="button" className="icon-btn" aria-label="Sort tasks" title="Sort tasks" aria-haspopup="menu" aria-expanded={sortOpen} onClick={()=>setSortOpen(value=>!value)}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M8 4v16m-4-4 4 4 4-4M14 5h7m-7 7h5m-5 7h3"/></svg></button>{sortOpen&&<div className="checklist-sort-menu" role="menu" aria-label="Sort tasks by">{(['time','urgency','length'] as const).map(value=><button type="button" role="menuitemradio" aria-checked={sort===value} key={value} onClick={()=>{setChecklistSort(value);setSortOpen(false)}}><span>{value==='time'?'Time':value==='urgency'?'Urgency':'Task length'}</span><span aria-hidden="true">{sort===value?'✓':''}</span></button>)}</div>}</div><button type="button" className="checklist-add-item" aria-label="Add item" title="Add item" onClick={()=>{if(page==='combined'){if(!customPages.length){setPageEditor({name:''});return}onPageChange(customPages[0].id);setTimeout(()=>window.dispatchEvent(new Event('planner-add-checklist-item')),150)}else window.dispatchEvent(new Event('planner-add-checklist-item'))}}><PlusIcon size={20}/></button><div ref={setToolbarTarget} className="checklist-toolbar-slot"/><button type="button" className="icon-btn" aria-label={fullscreen?'Exit fullscreen':'Enter fullscreen'} title={fullscreen?'Exit fullscreen':'Fullscreen'} aria-pressed={fullscreen} onClick={()=>{setOffset(0);setFullscreen(value=>!value)}}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={fullscreen?'M8 3v5H3m13-5v5h5M3 16h5v5m13-5h-5v5':'M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5'}/></svg></button></div></div>{searchOpen&&<div className="checklist-search"><input ref={searchInput} type="search" aria-label="Search task keywords" placeholder="Search tasks…" value={query} onChange={event=>setQuery(event.target.value)} onKeyDown={event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();setQuery('');setSearchOpen(false)}}}/><button type="button" className="text-btn" onClick={()=>{setQuery('');setSearchOpen(false)}}>Done</button></div>}</header><ChecklistFiltersContext.Provider value={filters}><ChecklistSheetToolbar.Provider value={toolbarTarget}><div className="checklist-sheet-body">{sidebarVisible&&<><nav id="checklist-notes-sidebar" className="checklist-notes-sidebar" aria-label="Task notes">{pages.map(value=><div className="checklist-page-sidebar-row" key={value}><button type="button" className="checklist-page-open" aria-current={page===value?'page':undefined} onClick={()=>{signal();onPageChange(value)}}>{value==='combined'?<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="5" width="13" height="16" rx="2"/><path d="M8 3h11a2 2 0 0 1 2 2v11M6 10h7M6 14h7"/></svg>:<span className="checklist-tag-icon" aria-hidden="true" style={{backgroundColor:pageColors[value]||customPages.find(note=>note.id===value)?.color||'#1a73e8'}}/>}<span>{pageName(value)}</span></button></div>)}</nav></>}<div className="checklist-pages-viewport"><div ref={track} className="checklist-pages-track" style={{transform:`translate3d(${-100*pageIndex}%,0,0)`}}>{children}</div></div></div></ChecklistSheetToolbar.Provider></ChecklistFiltersContext.Provider><nav className={"checklist-page-dots"+(pulse?" is-switching":"")} aria-label="Task lists">{pages.map(value=><button type="button" key={value} aria-label={pageName(value)} aria-current={page===value?'page':undefined} onClick={()=>{signal();onPageChange(value)}}/>)}</nav>{pageEditor&&<div className="checklist-page-editor-backdrop" onClick={event=>{if(event.target===event.currentTarget&&!pageSaving)setPageEditor(null)}}><form className="checklist-page-editor" aria-label={pageEditor.id?'Edit checklist page':'Add checklist page'} onSubmit={event=>{event.preventDefault();void savePage()}} onKeyDown={event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();if(!pageSaving)setPageEditor(null)}}}><h3>{pageEditor.id?'Edit page':'New page'}</h3><label>Page name<input autoFocus aria-label="Page name" maxLength={100} value={pageEditor.name} disabled={pageSaving} onChange={event=>setPageEditor({...pageEditor,name:event.target.value})}/></label>{pageError&&<p role="alert">{pageError}</p>}<div className="checklist-page-editor-actions">{pageEditor.id&&<button type="button" className="danger-text" disabled={pageSaving} onClick={()=>void savePage(true)}>Delete page</button>}<button type="button" disabled={pageSaving} onClick={()=>setPageEditor(null)}>Cancel</button><button type="submit" className="primary-btn" disabled={pageSaving||!pageEditor.name.trim()}>{pageSaving?'Saving…':'Save'}</button></div></form></div>}</dialog></>
}
