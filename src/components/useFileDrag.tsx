import {useEffect,useLayoutEffect,useRef,useState,type PointerEvent as ReactPointerEvent,type MouseEvent as ReactMouseEvent} from 'react'
import {createPortal} from 'react-dom'
type Position={id:string;row:HTMLElement;top:number;bottom:number;folder?:string;parent:string;kind:string}
type Held={id:string;name:string;x:number;y:number;left:number;top:number;width:number;height:number;pointer:number;row:HTMLElement;pointerType:string;timer?:ReturnType<typeof setTimeout>}
export function useFileDrag({busy,selectedIds,onMove,onTrash,onReorder}:{busy:boolean;selectedIds:string[];onMove:(ids:string[],folder:string|null)=>void;onTrash:(ids:string[])=>void;onReorder:(id:string,target:string,visible:string[])=>void}){
 const held=useRef<Held|null>(null),lifted=useRef(false),suppress=useRef(false),destination=useRef<string|undefined>(undefined),reorder=useRef<string|undefined>(undefined),ghostRef=useRef<HTMLDivElement>(null),positions=useRef<Position[]>([])
 const [ghost,setGhost]=useState<Held|null>(null),[target,setTarget]=useState<string>()
 useLayoutEffect(()=>{if(!ghost||!ghostRef.current)return;const clone=ghost.row.cloneNode(true) as HTMLElement;clone.removeAttribute('id');clone.classList.remove('is-file-lifted');clone.style.transform='';clone.style.opacity='1';clone.querySelectorAll('[id]').forEach(el=>el.removeAttribute('id'));ghostRef.current.replaceChildren(...Array.from(clone.childNodes))},[ghost])
 function resetRows(){for(const item of positions.current)item.row.style.transform='';held.current?.row.closest('.files-sidebar')?.classList.remove('is-file-dragging')}
 function lift(item:Held){
  if(held.current!==item||lifted.current)return
  clearTimeout(item.timer);lifted.current=true;suppress.current=true
  const sidebar=item.row.closest('.files-sidebar')
  positions.current=Array.from(sidebar?.querySelectorAll<HTMLElement>('[data-file-drag-row]')??[]).map(row=>{const r=row.getBoundingClientRect();return {id:row.dataset.fileDragRow!,row,top:r.top,bottom:r.bottom,folder:row.dataset.filesFolder,parent:row.dataset.fileParent??'',kind:row.dataset.fileKind??'file'}})
  sidebar?.classList.add('is-file-dragging');item.row.setPointerCapture(item.pointer);setGhost(item)
 }
 function peers(){const item=held.current,source=positions.current.find(p=>p.id===item?.id);return source?positions.current.filter(p=>p.parent===source.parent&&p.kind===source.kind):[]}
 function shiftRows(to:string|undefined){
  const rows=positions.current,item=held.current;if(!item)return
  const from=rows.findIndex(p=>p.id===item.id),end=rows.findIndex(p=>p.id===to)
  // Include the actual row pitch (height plus grid gap), so displaced rows never overlap.
  const pitch=from>=0&&rows[from+1]?rows[from+1].top-rows[from].top:item.height+3
  rows.forEach((p,index)=>{if(index===from)return;const shift=end<0?0:from<end&&index>from&&index<=end?-pitch:from>end&&index>=end&&index<from?pitch:0;p.row.style.transform=`translateY(${shift}px)`})
 }
 function finish(commit=false){
  const item=held.current,wasLifted=lifted.current,to=destination.current,orderTarget=reorder.current,visible=peers().map(p=>p.id)
  resetRows();if(item){clearTimeout(item.timer);if(item.row.hasPointerCapture(item.pointer))item.row.releasePointerCapture(item.pointer)}
  held.current=null;lifted.current=false;destination.current=undefined;reorder.current=undefined;setGhost(null);setTarget(undefined)
  if(wasLifted){suppress.current=true;setTimeout(()=>{suppress.current=false},0)}
  if(!commit||!wasLifted||!item)return
  if(orderTarget){onReorder(item.id,orderTarget,visible);return}
  if(to!==undefined){const ids=selectedIds.includes(item.id)?selectedIds:[item.id];if(to==='bin')onTrash(ids);else onMove(ids,to==='root'?null:to)}
 }
 useEffect(()=>()=>{resetRows();if(held.current)clearTimeout(held.current.timer)},[])
 useEffect(()=>{if(!ghost)return;const cancel=(event:KeyboardEvent)=>{if(event.key==='Escape'){event.preventDefault();finish()}};const stopScroll=(event:TouchEvent)=>event.preventDefault();document.addEventListener('keydown',cancel);document.addEventListener('touchmove',stopScroll,{passive:false});return()=>{document.removeEventListener('keydown',cancel);document.removeEventListener('touchmove',stopScroll)}},[ghost])
 function rowProps(id:string,name:string,parent:string|null,kind:'file'|'folder'){return {
  'data-file-drag-row':id,'data-file-parent':parent??'','data-file-kind':kind,
  onPointerDown:(event:ReactPointerEvent<HTMLElement>)=>{if(busy||event.button!==0||(event.target as Element).closest('input,.sidebar-item-edit'))return;const row=event.currentTarget,r=row.getBoundingClientRect();suppress.current=false;const item:Held={id,name,x:event.clientX,y:event.clientY,left:r.left,top:r.top,width:r.width,height:r.height,pointer:event.pointerId,row,pointerType:event.pointerType};held.current=item;if(event.pointerType==='touch')item.timer=setTimeout(()=>lift(item),350)},
  onPointerMove:(event:ReactPointerEvent<HTMLElement>)=>{
   const item=held.current;if(!item)return;const distance=Math.hypot(event.clientX-item.x,event.clientY-item.y)
   if(!lifted.current){if(item.pointerType==='touch'){if(distance>7){clearTimeout(item.timer);held.current=null}return}if(distance<3)return;lift(item)}
   event.preventDefault();if(ghostRef.current)ghostRef.current.style.transform=`translate(${event.clientX-item.x}px,${event.clientY-item.y}px) scale(1.025)`
   const sidebar=item.row.closest<HTMLElement>('.files-sidebar'),bounds=sidebar?.getBoundingClientRect(),inside=bounds&&event.clientX>=bounds.left&&event.clientX<=bounds.right&&event.clientY>=bounds.top&&event.clientY<=bounds.bottom
   const bin=sidebar?.querySelector<HTMLElement>('[data-files-bin]')?.getBoundingClientRect(),overBin=inside&&bin&&event.clientY>=bin.top&&event.clientY<=bin.bottom
   const under=inside?positions.current.find(p=>p.id!==item.id&&event.clientY>=p.top&&event.clientY<=p.bottom):undefined
   const sibling=under&&peers().some(p=>p.id===under.id),edge=under&&(event.clientY<under.top+8||event.clientY>under.bottom-8)
   reorder.current=sibling&&(!under.folder||edge)?under.id:undefined
   const next=overBin?'bin':reorder.current?undefined:under?.folder??(under?.parent|| (inside?'root':undefined))
   destination.current=distance<3?undefined:next;setTarget(next);shiftRows(reorder.current??under?.id)
   if(sidebar&&bounds){const delta=event.clientY<bounds.top+40?-12:event.clientY>bounds.bottom-40?12:0;if(delta){const before=sidebar.scrollTop;sidebar.scrollTop+=delta;const scrolled=sidebar.scrollTop-before;positions.current.forEach(p=>{p.top-=scrolled;p.bottom-=scrolled})}}
  },
  onPointerUp:()=>finish(true),onPointerCancel:()=>finish(),
  onClickCapture:(event:ReactMouseEvent<HTMLElement>)=>{if(suppress.current){event.preventDefault();event.stopPropagation()}},onContextMenu:(event:ReactMouseEvent<HTMLElement>)=>{if(held.current)event.preventDefault()}
 }}
 const preview=ghost&&createPortal(<div ref={ghostRef} className="files-drag-ghost" style={{left:ghost.left,top:ghost.top,width:ghost.width,minHeight:ghost.height}} aria-hidden="true"/>,document.body)
 return {rowProps,preview,liftedId:ghost?.id,target}
}
