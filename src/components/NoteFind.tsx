import {useEffect,useRef,useState} from 'react'
import type {Editor} from '@tiptap/react'
import {Plugin,PluginKey} from '@tiptap/pm/state'
import {Decoration,DecorationSet} from '@tiptap/pm/view'
import type {Node} from '@tiptap/pm/model'
const key=new PluginKey<{query:string;index:number}>('note-find')
function matches(doc:Node,query:string){
 if(!query)return []
 let text='';const positions:number[]=[]
 doc.descendants((node,pos)=>{if(node.isBlock&&text){text+='\n';positions.push(pos)}if(node.isText){text+=node.text;for(let i=0;i<node.text!.length;i++)positions.push(pos+i)}})
 const found:{from:number;to:number}[]=[],needle=query.toLocaleLowerCase(),haystack=text.toLocaleLowerCase()
 for(let start=0;(start=haystack.indexOf(needle,start))!==-1;start+=needle.length)found.push({from:positions[start],to:positions[start+needle.length-1]+1})
 return found
}
export function NoteFind({editor,onClose}:{editor:Editor;onClose:()=>void}){
 const [query,setQuery]=useState(''),[index,setIndex]=useState(0),[count,setCount]=useState(0),input=useRef<HTMLInputElement>(null)
 useEffect(()=>{
  editor.registerPlugin(new Plugin({key,state:{init:()=>({query:'',index:0}),apply:(tr,previous)=>tr.getMeta(key)??previous},props:{decorations(state){const search=key.getState(state);return DecorationSet.create(state.doc,matches(state.doc,search?.query??'').map((match,index)=>Decoration.inline(match.from,match.to,{class:index===search?.index?'note-find-match is-current':'note-find-match'})))}}}))
  input.current?.focus()
  return()=>{if(!editor.isDestroyed)editor.unregisterPlugin(key)}
 },[editor])
 useEffect(()=>{
  function refresh(){const found=matches(editor.state.doc,query),next=Math.min(index,Math.max(0,found.length-1));setCount(found.length);if(next!==index)setIndex(next);editor.view.dispatch(editor.state.tr.setMeta(key,{query,index:next}));if(found[next]){const dom=editor.view.domAtPos(found[next].from).node,element=dom instanceof Element?dom:dom.parentElement;element?.scrollIntoView({block:'nearest',behavior:'instant'})}}
  refresh();editor.on('update',refresh);return()=>{editor.off('update',refresh)}
 },[editor,query,index])
 function step(delta:number){if(count)setIndex(value=>(value+delta+count)%count)}
 return <div className="note-find-bar" role="search" aria-label="Find in note"><input ref={input} type="search" aria-label="Find in note" placeholder="Find in note…" value={query} onChange={event=>{setQuery(event.target.value);setIndex(0)}} onKeyDown={event=>{if(event.key==='Escape'){event.preventDefault();onClose()}else if(event.key==='Enter'){event.preventDefault();step(event.shiftKey?-1:1)}}}/><span role="status">{query?(count?`${index+1} of ${count}`:'No matches'):''}</span><button type="button" aria-label="Previous match" disabled={!count} onClick={()=>step(-1)}>↑</button><button type="button" aria-label="Next match" disabled={!count} onClick={()=>step(1)}>↓</button><button type="button" aria-label="Close note search" onClick={onClose}>×</button></div>
}
