import {useLayoutEffect,useRef} from 'react'
import type {Tag} from '../types'
export function TagDeletePopover({tag,count,anchor,onCancel,onDelete}:{tag:Tag;count:number;anchor:HTMLButtonElement;onCancel:()=>void;onDelete:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null)
 useLayoutEffect(()=>{
  const node=dialog.current!;node.showModal()
  const position=()=>{const rect=anchor.getBoundingClientRect(),width=node.offsetWidth,height=node.offsetHeight;node.style.left=Math.max(12,Math.min(rect.right+8+width<=innerWidth-12?rect.right+8:rect.left-width-8,innerWidth-width-12))+'px';node.style.top=Math.max(12,Math.min(rect.top,innerHeight-height-12))+'px'}
  position();window.addEventListener('resize',position)
  return()=>{window.removeEventListener('resize',position);node.close();if(anchor.isConnected)anchor.focus()}
 },[anchor])
 return <dialog ref={dialog} className="tag-delete-popover" aria-labelledby="tag-delete-title" aria-describedby="tag-delete-detail" onCancel={e=>{e.preventDefault();onCancel()}} onClick={e=>{if(e.target!==dialog.current)return;const r=dialog.current.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)onCancel()}}>
  <h3 id="tag-delete-title">Delete “{tag.name}”?</h3>
  <p id="tag-delete-detail">{count?`This also deletes ${count} event${count===1?'':'s'} using this tag, including every repeat.`:'This tag has no events.'}</p>
  <div><button type="button" className="text-btn" autoFocus onClick={onCancel}>Cancel</button><button type="button" className="tag-confirm-delete" onClick={onDelete}>Delete{count?' tag and events':' tag'}</button></div>
 </dialog>
}
