import {useFileDrag} from './useFileDrag'
import {orderedFiles,type SidebarSort} from '../lib/fileNavigation'
import { useRef, useState, type CSSProperties, type DragEvent, type ReactNode } from 'react'
import {isVisiblePlannerFile,type FilesState} from '../lib/files'
import { navigationFolders } from '../lib/fileActions'
import { SelectItemsIcon, TrashIcon } from './Icons'
import {FileTypeIcon} from './FileTypeIcon'

export const FILE_DRAG = 'application/x-ai-planner-items'
export function FilesSidebar({ username,selectedItemId,selectedItemName,state, folderId, bin, count, busy, collapsed, onCollapse, onOpen, onItem, onBin, addButton, query, onSearch, selecting, onToggleSelection, selectionControls, renderSelection, sort, onToggleSort, selectedIds, onEdit, onMoveItems, onTrash, onMove }: {
  username:string; sort:SidebarSort; onToggleSort:()=>void; selectedItemId?: string; selectedItemName?:string; state: FilesState; folderId: string | null; bin: boolean; count?: number; busy: boolean
  collapsed: Set<string>; onCollapse: (id: string) => void
  onOpen: (id: string | null) => void; onBin: () => void; addButton: ReactNode; query:string; onSearch:(query:string)=>void; selecting:boolean; onToggleSelection:()=>void; selectionControls:ReactNode; renderSelection:(item:{id:string;name:string})=>ReactNode
  onItem: (id: string) => void
  selectedIds:string[]; onEdit:(id:string,anchor:HTMLButtonElement)=>void; onMoveItems:(ids:string[],destination:string|null)=>void; onTrash: (ids: string[]) => void; onMove: (event: DragEvent, destination: string | null) => void
}) {
  const orderKey='ai-planner-files-order:'+username
  const [customOrder,setCustomOrder]=useState<{sort:SidebarSort;ids:string[]}>(()=>{try{return JSON.parse(localStorage.getItem(orderKey)||'null')??{sort,ids:[]}}catch{return {sort,ids:[]}}})
  const order=customOrder.sort===sort?customOrder.ids:[]
  const moving=useFileDrag({busy,selectedIds,onMove:onMoveItems,onTrash,onReorder:(id,target,visible)=>{const ids=visible.filter(value=>value!==id);ids.splice(visible.indexOf(id)<visible.indexOf(target)?ids.indexOf(target)+1:ids.indexOf(target),0,id);const next={sort,ids:[...order.filter(value=>!visible.includes(value)),...ids]};setCustomOrder(next);try{localStorage.setItem(orderKey,JSON.stringify(next))}catch{/* The current session still keeps its order. */}}})
  const [overBin, setOverBin] = useState(false)
  const [width,setWidth]=useState(()=>{try{const saved=Number(localStorage.getItem('ai-planner-files-sidebar-width'));return saved>=180&&saved<=480?saved:264}catch{return 264}})
  const widthRef=useRef(width),drag=useRef<{x:number;width:number;max:number}|null>(null)
  const [resizing,setResizing]=useState(false)
  const maximum=(element:HTMLElement)=>Math.max(180,Math.min(480,(element.closest('.files-workspace')?.getBoundingClientRect().width||760)-280))
  function resize(value:number,max:number){const next=Math.max(180,Math.min(max,value));widthRef.current=next;setWidth(next)}
  function remember(){try{localStorage.setItem('ai-planner-files-sidebar-width',String(widthRef.current))}catch{/* Resizing still works without storage. */}}
  function finishResize(){if(!drag.current)return;drag.current=null;setResizing(false);remember()}
  function target(destination:string|null){return {onDragOver:(event:DragEvent)=>{if(!busy&&event.dataTransfer.types.includes(FILE_DRAG)){event.preventDefault();event.stopPropagation();event.dataTransfer.dropEffect='move';event.currentTarget.classList.add('is-drag-over')}},onDragLeave:(event:DragEvent)=>event.currentTarget.classList.remove('is-drag-over'),onDrop:(event:DragEvent)=>{event.currentTarget.classList.remove('is-drag-over');onMove(event,destination)}}}
  const items=orderedFiles([...state.files.filter(isVisiblePlannerFile),...(state.documents??[])],sort,order);const matches=(name:string)=>query.trim().toLowerCase().split(/\s+/).every(term=>name.toLowerCase().includes(term))
  function editButton(id:string,name:string){return <button type="button" className="icon-btn sidebar-item-edit" aria-label={'Edit '+name} title="Edit name and color" disabled={busy} onClick={event=>onEdit(id,event.currentTarget)}><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m15 5 4 4M4 20l5-1L20 8a2.8 2.8 0 0 0-4-4L5 15z"/></svg></button>}
  function fileRow(item:typeof items[number],depth:number) {
    const name=selectedItemId===item.id&&selectedItemName?.trim()?selectedItemName:item.name
    return <div key={item.id} className={'sidebar-file-row'+(moving.liftedId===item.id?' is-file-lifted':'')} {...moving.rowProps(item.id,item.name,item.folderId,'file')}>{selecting&&renderSelection(item)}<button type="button" className={'folder-nav sidebar-file '+(selectedItemId===item.id?'is-active':'')} aria-current={selectedItemId===item.id?'page':undefined} style={{paddingLeft:10+Math.min(depth,8)*12}} title={name} aria-label={'Open file '+name} onClick={()=>onItem(item.id)}>{'content' in item?(item.format==='note'?null:<FileTypeIcon size={18} color={item.color}/>):<svg style={{color:item.color}} width="18" height="20" viewBox="0 0 20 24" fill="none" aria-hidden="true"><path d="M4 2h8l5 5v15H4zM12 2v6h5" stroke="currentColor" strokeWidth="1.4"/></svg>}<span>{name}</span></button>{!('content' in item&&item.format==='note')&&editButton(item.id,item.name)}</div>
  }
  return <><aside className={'files-sidebar'+(moving.liftedId?' is-file-dragging':'')+(moving.target==='root'?' is-file-drop-target':'')} aria-label="Folders" style={{'--files-sidebar-width':width+'px'} as CSSProperties}>
    <label className="files-search files-sidebar-search"><span className="sr-only">Search files and folders</span><input type="search" placeholder="Search files…" value={query} onChange={event=>onSearch(event.target.value)}/></label>
    <div className="files-sidebar-heading"><button type="button" className="icon-btn" aria-label={selecting?'Cancel file selection':'Select items'} aria-pressed={selecting} title={selecting?'Cancel selection':'Select items'} disabled={busy} onClick={onToggleSelection}><SelectItemsIcon/></button><button type="button" className="icon-btn" aria-label={sort==='name'?'Sort: A–Z. Switch to recently added':'Sort: recently added. Switch to A–Z'} title={sort==='name'?'A–Z':'Recently added'} onClick={()=>{setCustomOrder({sort,ids:[]});try{localStorage.removeItem(orderKey)}catch{}onToggleSort()}}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 3v18m-3-3 3 3 3-3M12 5h9M12 11h6M12 17h3"/></svg></button><div className="files-sidebar-add">{addButton}</div></div>
    {selecting&&selectionControls}
    <button type="button" aria-label="Open Files Bin" data-files-bin className={'folder-nav files-bin-target '+(moving.target==='bin'?'is-file-drop-target ':'')+(bin?'is-active ':'')+(overBin?'is-drag-over':'')} onClick={onBin}
      onDragOver={event => { if (!busy && event.dataTransfer.types.includes(FILE_DRAG)) { event.preventDefault(); event.dataTransfer.dropEffect='move'; setOverBin(true) } }}
      onDragLeave={() => setOverBin(false)} onDrop={event => {
        event.preventDefault(); setOverBin(false)
        if (busy) return
        try {
          const ids: unknown = JSON.parse(event.dataTransfer.getData(FILE_DRAG))
          const known = new Set([...state.folders,...state.files,...(state.documents ?? [])].map(f=>f.id))
          if (Array.isArray(ids) && ids.length && ids.length<=100 && ids.every(id=>typeof id==='string' && known.has(id))) onTrash(ids)
        } catch { /* Ignore unrelated drops. */ }
      }}><TrashIcon size={18}/><span>Bin{count===undefined?'':' ('+count+')'}</span></button>

    <nav className="folder-navigation" aria-label="Browse folders">{items.filter(item=>query.trim()?matches(item.name):item.folderId===null).map(item=>fileRow(item,0))}{navigationFolders(state,collapsed,sort,order).filter(({folder})=>!query.trim()||matches(folder.name)).map(({folder,path}) => {
      const files=items.filter(item=>item.folderId===folder.id)
      return <div key={folder.id}><div {...target(folder.id)} data-files-folder={folder.id} className={'folder-tree-row'+(moving.liftedId===folder.id?' is-file-lifted':'')+(moving.target===folder.id?' is-file-drop-target':'')} {...moving.rowProps(folder.id,folder.name,folder.parentId,'folder')} style={{paddingLeft:Math.min(path.length-1,8)*12}}>
        {selecting&&renderSelection(folder)}
        <button className={'folder-nav '+(!bin && folderId===folder.id?'is-active':'')} title={path.map(f=>f.name).join(' / ')} aria-expanded={!collapsed.has(folder.id)} onClick={()=>{if(!collapsed.has(folder.id))onCollapse(folder.id);else onOpen(folder.id)}}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" fill={folder.color} fillOpacity=".16" stroke={folder.color} strokeWidth="1.6"/></svg><span>{folder.name}</span></button>{editButton(folder.id,folder.name)}
      </div>{!query.trim()&&!collapsed.has(folder.id) && files.map(item=>fileRow(item,path.length))}</div>
    })}</nav>
  </aside><div className={'files-sidebar-resizer'+(resizing?' is-resizing':'')} role="separator" aria-label="Resize Files sidebar" aria-orientation="vertical" aria-valuemin={180} aria-valuemax={480} aria-valuenow={Math.round(width)} tabIndex={0}
    onPointerDown={event=>{if(event.button!==0)return;event.preventDefault();drag.current={x:event.clientX,width:event.currentTarget.previousElementSibling!.getBoundingClientRect().width,max:maximum(event.currentTarget)};event.currentTarget.setPointerCapture(event.pointerId);setResizing(true)}}
    onPointerMove={event=>{if(drag.current)resize(drag.current.width+event.clientX-drag.current.x,drag.current.max)}}
    onPointerUp={event=>{finishResize();if(event.currentTarget.hasPointerCapture(event.pointerId))event.currentTarget.releasePointerCapture(event.pointerId)}} onPointerCancel={finishResize} onLostPointerCapture={finishResize}
    onKeyDown={event=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;event.preventDefault();const max=maximum(event.currentTarget);resize(event.key==='Home'?264:event.key==='End'?max:width+(event.key==='ArrowLeft'?-16:16),max);remember()}}
  />{moving.preview}</>
}
