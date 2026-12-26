import {Extension} from '@tiptap/core'
import {Plugin,PluginKey} from '@tiptap/pm/state'
import {Decoration,DecorationSet} from '@tiptap/pm/view'
import {matchesChecklistFilters,type ChecklistFilters} from './checklistFilters'
export const checklistFiltersKey=new PluginKey<ChecklistFilters>('checklist-view-filters')
export const ChecklistFilterDecorations=Extension.create({
 name:'checklistViewFilters',
 addOptions:()=>({enabled:false}),
 addProseMirrorPlugins(){if(!this.options.enabled)return [];return [new Plugin({
  key:checklistFiltersKey,
  state:{init:()=>({hideUnrated:false,query:''}),apply:(tr,previous)=>tr.getMeta(checklistFiltersKey)||previous},
  props:{decorations(state){
   const filters=checklistFiltersKey.getState(state)!,decorations:Decoration[]=[]
   if(!filters.hideUnrated&&!filters.query.trim()&&!filters.hideChecked&&!filters.hiddenItemIds?.length)return DecorationSet.empty
   state.doc.descendants((node,pos)=>{
    if(node.type.name!=='taskItem')return
    let match=matchesChecklistFilters(node.textContent,node.attrs.urgency,filters,node.attrs.checked,node.attrs.checklistId)
    // Keep parents visible as context for matching nested tasks.
    if(!match)node.descendants(child=>{if(child.type.name==='taskItem'&&matchesChecklistFilters(child.textContent,child.attrs.urgency,filters,child.attrs.checked,child.attrs.checklistId))match=true})
    const editingBlank=!node.textContent.trim()&&state.selection.from>pos&&state.selection.from<pos+node.nodeSize
    if(!match&&!editingBlank){decorations.push(Decoration.node(pos,pos+node.nodeSize,{class:'checklist-filter-hidden'}));return false}
   })
   const query=filters.query.trim().toLocaleLowerCase()
   if(query)state.doc.descendants((node,pos)=>{if(!node.isText)return;const text=(node.text||'').toLocaleLowerCase();let start=0,index:number;while((index=text.indexOf(query,start))>=0){decorations.push(Decoration.inline(pos+index,pos+index+query.length,{class:'checklist-search-match'}));start=index+query.length}})
   return DecorationSet.create(state.doc,decorations)
  }}
 })]}
})
