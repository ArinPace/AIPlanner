import {checklistItems} from '../src/lib/checklistItems.js'
import type {PlannerTextFile} from '../src/lib/files.js'
/** Restore only a proven stable ID, never a task inferred from its title. */
export function restoreLinkedChecklistItem(note:PlannerTextFile,history:PlannerTextFile,itemId:string){
 if(checklistItems(note.content).some(row=>row.id===itemId))return null
 const matches=checklistItems(history.content).filter(row=>row.id===itemId)
 if(matches.length!==1)return null
 const row=matches[0],line=history.content.split('\n')[row.line],content=note.content.trimEnd()+'\n'+line+'\n',next={...note,content,updatedAt:new Date().toISOString()}
 if(note.richText&&note.richTextSource===note.content){
  const doc=JSON.parse(note.richText),task={type:'taskItem',attrs:{checked:row.checked,checklistId:itemId,urgency:line.match(/\[urgency:(\d{1,2})\]/)?Number(line.match(/\[urgency:(\d{1,2})\]/)![1]):null},content:[{type:'paragraph',content:[{type:'text',text:row.label}]}]}
  const last=doc.content?.at(-1);if(last?.type==='taskList')last.content.push(task);else doc.content=[...(doc.content||[]),{type:'taskList',content:[task]}]
  next.richText=JSON.stringify(doc);next.richTextSource=content
 }else{next.richText=undefined;next.richTextSource=undefined}
 return next
}
