import {checklistItems} from './checklistItems'
import type {PlannerTextFile} from './files'
export function editChecklistRow(note:PlannerTextFile,lineIndex:number,text:string,urgency:number|null){
 const rows=checklistItems(note.content),ordinal=rows.findIndex(row=>row.line===lineIndex),row=rows[ordinal]
 if(!row)throw Error('This task changed. Reopen it before editing.')
 const lines=note.content.split('\n'),prefix=lines[lineIndex].match(/^(\s*(?:[-+*]|\d+[.)])\s+\[[ xX]\]\s+)/)![1]
 lines[lineIndex]=prefix+(urgency===null?'':`[urgency:${urgency}] `)+(row.id?`[item:${row.id}] `:'')+text
 const content=lines.join('\n'),next={...note,content,updatedAt:new Date().toISOString()}
 if(note.richText&&note.richTextSource===note.content){
  const doc=JSON.parse(note.richText);let index=0,target:any
  const walk=(node:any)=>{if(node.type==='taskItem'&&index++===ordinal)target=node;for(const child of node.content||[])walk(child)}
  walk(doc);if(target){target.attrs={...target.attrs,urgency};if(text!==row.label)target.content=[{type:'paragraph',content:[{type:'text',text}]},...(target.content||[]).filter((node:any)=>node.type!=='paragraph')]}next.richText=JSON.stringify(doc);next.richTextSource=content
 }else{next.richText=undefined;next.richTextSource=undefined}
 return next
}
