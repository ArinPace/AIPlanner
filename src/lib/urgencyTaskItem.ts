import TaskItem from '@tiptap/extension-task-item'
import { TextSelection } from '@tiptap/pm/state'
import {closeHistory} from '@tiptap/pm/history'
import { urgencyColor } from './urgencyColor'
import { checklistSortPlugin,SORT_CHECKLISTS,SETTLE_CHECKLISTS,CHECK_CHECKLISTS } from './checklistSort'

function urgency(value:unknown){
 const n=typeof value==='number'?value:typeof value==='string' && /^\d{1,2}$/.test(value)?Number(value):NaN
 return Number.isInteger(n) && n>=0 && n<=99?n:null
}
export const UrgencyTaskItem=TaskItem.extend({
 addProseMirrorPlugins(){return [...(this.parent?.() ?? []),checklistSortPlugin()]},
 addKeyboardShortcuts(){
  return {...this.parent?.(),Enter:()=>{
   if(this.editor.view.dom.closest('[data-compact-checklist="true"]')){
    const {$from}=this.editor.state.selection
    for(let depth=$from.depth;depth>0;depth--)if($from.node(depth).type.name===this.name&&$from.node(depth).textContent.trim()){
     this.editor.view.dispatch(this.editor.state.tr.setNodeMarkup($from.before(depth),undefined,{...$from.node(depth).attrs,entryDraft:false}).setMeta(SORT_CHECKLISTS,true).setMeta(SETTLE_CHECKLISTS,true))
     this.editor.view.dom.blur()
     return true
    }
   }
   if(!this.editor.commands.splitListItem(this.name))return false
   const {$from}=this.editor.state.selection
   for(let depth=$from.depth;depth>0;depth--){
    if($from.node(depth).type.name!==this.name)continue
    const dom=this.editor.view.nodeDOM($from.before(depth))
    if(dom instanceof HTMLElement){
     const input=dom.querySelector<HTMLInputElement>('input.task-urgency')
     input?.focus();input?.select()
    }
    break
   }
   return true
  }}
 },
 addAttributes(){return {...this.parent?.(),entryDraft:{default:false,keepOnSplit:false,renderHTML:()=>({})},checklistId:{default:null,keepOnSplit:false,parseHTML:element=>element.getAttribute('data-checklist-id'),renderHTML:attrs=>attrs.checklistId?{'data-checklist-id':attrs.checklistId}:{}},urgency:{default:null,keepOnSplit:false,parseHTML:element=>urgency(element.getAttribute('data-urgency')),renderHTML:attrs=>attrs.urgency==null?{}:{'data-urgency':attrs.urgency}}}},
 parseMarkdown(token,helpers){
  const parsed=this.parent!(token,helpers)
  if(!parsed || Array.isArray(parsed))return parsed
  const first=parsed.content?.[0]?.content?.[0]
  const match=first?.type==='text' && first.text?.match(/^\[urgency:(\d{1,2})\]\s*/)
  if(match){parsed.attrs={...parsed.attrs,urgency:Number(match[1])};first.text=first.text!.slice(match[0].length);if(!first.text)parsed.content![0].content!.shift()}
  const item=first?.type==='text' && first.text?.match(/^\[item:([0-9a-f-]{36})\]\s*/i)
  if(item){parsed.attrs={...parsed.attrs,checklistId:item[1]};first.text=first.text!.slice(item[0].length);if(!first.text)parsed.content![0].content!.shift()}
  return parsed
 },
 renderMarkdown(node,helpers,context){
  const text=this.parent?.(node,helpers,context) || ''
  const n=urgency(node.attrs?.urgency)
  const tagged=node.attrs?.checklistId?text.replace(/^(- \[[ x]\] )/,`$1[item:${node.attrs.checklistId}] `):text
  return n==null?tagged:tagged.replace(/^(- \[[ x]\] )/,`$1[urgency:${n}] `)
 },
 addNodeView(){
  const create=this.parent?.()
  if(!create)return null
  return props=>{
   const view=create(props),input=document.createElement('input')
   input.type='number';input.min='0';input.max='99';input.step='1';input.inputMode='numeric';input.className='task-urgency';input.placeholder='–';input.contentEditable='false'
   input.title='Urgency: 0–99. Higher numbers mean more urgent. Leave blank to clear.'
   const sync=(node:typeof props.node)=>{const n=urgency(node.attrs.urgency);if(input.value!==(n==null?'':String(n)))input.value=n==null?'':String(n);input.disabled=!props.editor.isEditable;input.setAttribute('aria-label','Urgency for '+(node.textContent.slice(0,100)||'checklist item'));input.style.backgroundColor='';input.style.borderColor='';input.style.color='';Object.assign(input.style,urgencyColor(n))}
   sync(props.node)
   view.dom.insertBefore(input,view.contentDOM || null)
   const scheduled=document.createElement('button');scheduled.type='button';scheduled.className='checklist-time-link';scheduled.contentEditable='false'
   const syncTime=()=>{const label=view.dom.getAttribute('data-scheduled-label')||'',eventId=view.dom.getAttribute('data-scheduled-event');scheduled.textContent=label;scheduled.hidden=!eventId;scheduled.title=view.dom.getAttribute('aria-description')||'';scheduled.setAttribute('aria-label','Open calendar event: '+label)}
   scheduled.addEventListener('pointerdown',event=>event.preventDefault())
   scheduled.addEventListener('click',event=>{event.preventDefault();event.stopPropagation();const eventId=view.dom.getAttribute('data-scheduled-event'),start=Number(view.dom.getAttribute('data-scheduled-time'));if(eventId&&start)window.dispatchEvent(new CustomEvent('planner-open-checklist-event',{detail:{eventId,start}}))})
   view.dom.appendChild(scheduled)
   let destroyed=false;queueMicrotask(()=>{if(!destroyed)syncTime()})
   const destroy=view.destroy;view.destroy=()=>{destroyed=true;destroy?.()}

   input.addEventListener('input',()=>{
    const position=props.getPos(),n=input.value===''?null:urgency(input.value)
    if(input.value!=='' && n==null){input.setCustomValidity('Enter a whole number from 0 to 99.');return}
    input.setCustomValidity('')
    if(typeof position!=='number' || !props.editor.isEditable)return
    const node=props.editor.state.doc.nodeAt(position)
    if(node)props.editor.view.dispatch(props.editor.state.tr.setNodeMarkup(position,undefined,{...node.attrs,urgency:n}))
   })
   input.addEventListener('blur',()=>{input.setCustomValidity('');const pos=props.getPos();if(typeof pos==='number'){const node=props.editor.state.doc.nodeAt(pos);if(node)sync(node)}})
   input.addEventListener('keydown',event=>{if(event.key==='Enter'){
    event.preventDefault();event.stopPropagation()
    if(!input.checkValidity()){input.reportValidity();return}
    const position=props.getPos()
    if(typeof position==='number'){
     props.editor.view.dispatch(props.editor.state.tr.setSelection(TextSelection.create(props.editor.state.doc,position+2)))
     if(window.matchMedia('(any-hover:hover) and (any-pointer:fine)').matches)props.editor.view.focus()
     else checkbox?.focus({preventScroll:true})
    }
   }})
   const checkbox=view.dom.querySelector<HTMLInputElement>('input[type=checkbox]')
   checkbox?.addEventListener('pointerdown',event=>event.preventDefault())
   checkbox?.addEventListener('change',event=>{
    event.stopImmediatePropagation()
    const position=props.getPos()
    if(typeof position!=='number'||!props.editor.isEditable)return
    const node=props.editor.state.doc.nodeAt(position)
    if(node){
     props.editor.view.dispatch(closeHistory(props.editor.state.tr).setNodeMarkup(position,undefined,{...node.attrs,checked:checkbox.checked}).setMeta(SORT_CHECKLISTS,true).setMeta(CHECK_CHECKLISTS,true))
     props.editor.view.dispatch(closeHistory(props.editor.state.tr))
     props.editor.view.focus()
    }
   },true)
   checkbox?.addEventListener('keydown',event=>{
    if(!(event.metaKey||event.ctrlKey)||event.altKey)return
    const key=event.key.toLowerCase()
    if(key!=='z'&&key!=='y')return
    event.preventDefault();event.stopPropagation()
    if(key==='y'||event.shiftKey)props.editor.commands.redo();else props.editor.commands.undo()
   })
   const update=view.update,stop=view.stopEvent,ignore=view.ignoreMutation
   view.update=(node,...rest)=>{const accepted=update?.(node,...rest)??false;if(accepted){sync(node);queueMicrotask(()=>{if(!destroyed)syncTime()})}return accepted}
   view.stopEvent=event=>(event.target===input||event.target===scheduled) || (stop?.(event)??false)
   view.ignoreMutation=mutation=>(mutation.target===input||mutation.target===scheduled||scheduled.contains(mutation.target)) || (ignore?.(mutation)??false)
   return view
  }
 },
})
