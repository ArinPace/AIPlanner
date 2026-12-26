import type {Node} from '@tiptap/pm/model'

// Undo/redo transactions do not carry the checkbox click's metadata.
export function checklistCheckStateChanged(before:Node,after:Node){
 const collect=(doc:Node)=>{const rows:{id:string|null;label:string;checked:boolean}[]=[];doc.descendants(node=>{if(node.type.name==='taskItem')rows.push({id:node.attrs.checklistId||null,label:node.textContent,checked:Boolean(node.attrs.checked)})});return rows}
 const old=collect(before),next=collect(after)
 return next.some(row=>{
  const matches=row.id?old.filter(item=>item.id===row.id):[]
  const previous=matches.length?matches:old.filter(item=>item.label===row.label)
  return previous.length===1&&next.filter(item=>row.id?item.id===row.id:item.label===row.label).length===1&&previous[0].checked!==row.checked
 })
}
