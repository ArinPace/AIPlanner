import {NoteFind} from './NoteFind'
import {CHECK_CHECKLISTS} from '../lib/checklistSort'
import {checklistCheckStateChanged} from '../lib/checklistCheckState'
import {ChatFilePreview} from './ChatFilePreview'
import {openPlannerLink,openBrowserLink} from '../lib/linkPreference'
import {ChecklistFiltersContext} from '../lib/checklistFilters'
import {ChecklistFilterDecorations,checklistFiltersKey} from '../lib/checklistFilterDecorations'
import {createPortal} from 'react-dom'
import {ChecklistSheetToolbar} from './ChecklistSheet'
import {PermanentChecklist} from '../lib/permanentChecklist'
import {ChecklistSchedule,type ScheduleLabels} from '../lib/checklistSchedule'
import {SettingsIcon} from './Icons'
import {useEffect,useRef,useState,useContext,type ReactNode} from 'react'
import {EditorContent,useEditor} from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import {Markdown} from '@tiptap/markdown'
import TaskList from '@tiptap/extension-task-list'
import {UrgencyTaskItem as TaskItem} from '../lib/urgencyTaskItem'
import Image from '@tiptap/extension-image'
import {TableKit} from '@tiptap/extension-table'
import Highlight from '@tiptap/extension-highlight'
import {TextStyleKit} from '@tiptap/extension-text-style'
import {NoteIcon} from './NoteIcons'

export function NoteEditor({toolbarVisible=true,compactChecklist=false,scheduleLabels,value,richText,richTextSource,onChange,onToggleSidebar,sidebarOpen=false,onNew,onDelete,onShare,onHistory,onSettings,onPin,showPin=true,pinned,onSearch,onMore,header,noteTitle,protectedNote=false,disabled=false,onSave,dirty=false,saving=false}:{toolbarVisible?:boolean;compactChecklist?:boolean;scheduleLabels?:ScheduleLabels;onSave?:()=>void;dirty?:boolean;saving?:boolean;value:string;richText?:string;richTextSource?:string;onChange:(value:string,richText:string,checkboxChanged?:boolean)=>void;onToggleSidebar?:()=>void;sidebarOpen?:boolean;onNew?:()=>void;onDelete:()=>void;onShare:()=>void;onHistory?:()=>void;onSettings?:()=>void;onPin:()=>void;showPin?:boolean;pinned:boolean;onSearch?:()=>void;onMore?:()=>void;disabled?:boolean;header?:ReactNode;noteTitle?:string;protectedNote?:boolean}){
 const [finding,setFinding]=useState(false)
 const [previewFile,setPreviewFile]=useState<string|null>(null)
 const filters=useContext(ChecklistFiltersContext)
 const toolbarTarget=useContext(ChecklistSheetToolbar)
 const [menu,setMenu]=useState<'format'|'media'|'table'|null>(null),[attachment,setAttachment]=useState<'link'|'image'|null>(null),[url,setUrl]=useState('')
 const scheduleRef=useRef<ScheduleLabels>({});scheduleRef.current=scheduleLabels||{}
 const toolbar=useRef<HTMLDivElement>(null)
 const lastEmitted=useRef(value)
 const changeRef=useRef(onChange);useEffect(()=>{changeRef.current=onChange},[onChange])
 let initial:object|string=value,contentType:'json'|'markdown'='markdown'
 if(richText && richTextSource===value)try{initial=JSON.parse(richText);contentType='json'}catch{/* Older notes remain readable as Markdown. */}
 const editor=useEditor({extensions:[ChecklistFilterDecorations.configure({enabled:compactChecklist}),PermanentChecklist.configure({enabled:compactChecklist}),ChecklistSchedule.configure({labels:()=>scheduleRef.current,placeholder:compactChecklist}),StarterKit.configure({link:{openOnClick:false,HTMLAttributes:{rel:'noopener noreferrer',target:'_blank'}}}),Markdown,TaskList,TaskItem.configure({nested:true}),Image.configure({allowBase64:false,HTMLAttributes:{referrerpolicy:'no-referrer'}}),TableKit.configure({table:{resizable:true}}),Highlight.configure({multicolor:true}),TextStyleKit],content:initial,contentType,editable:!disabled,shouldRerenderOnTransaction:true,editorProps:{attributes:{role:'textbox','aria-label':'Note content','aria-multiline':'true',class:'apple-note-document'}},onUpdate:({editor,transaction})=>{const markdown=editor.getMarkdown();lastEmitted.current=markdown;changeRef.current(markdown,JSON.stringify(editor.getJSON()),transaction.getMeta(CHECK_CHECKLISTS)===true||checklistCheckStateChanged(transaction.before,editor.state.doc))}})
 useEffect(()=>{if(editor&&compactChecklist&&!editor.isDestroyed)editor.view.dispatch(editor.state.tr.setMeta(checklistFiltersKey,filters))},[editor,compactChecklist,filters])
 useEffect(()=>{if(!editor||editor.isDestroyed||!compactChecklist)return;editor.view.dispatch(editor.state.tr.setMeta('ensure-checklist',true));const add=()=>{const panel=editor.view.dom.closest<HTMLElement>('.files-tab-panel');if(!panel||panel.hidden||panel.dataset.checklistActive==='false'||!editor.view.dom.closest('dialog[open]'))return;let position=1,found=false;editor.state.doc.forEach((node,offset)=>{if(!found&&node.type.name==='taskList'){position=offset+1;found=true}});editor.chain().insertContentAt(position,{type:'taskItem',attrs:{checked:false,entryDraft:true},content:[{type:'paragraph'}]}).setTextSelection(position+2).run();const row=editor.view.nodeDOM(position);if(row instanceof HTMLElement){const urgency=row.querySelector<HTMLInputElement>('input.task-urgency');urgency?.focus();urgency?.select()}const scroll=editor.view.dom.closest('.apple-note-scroll');if(scroll)scroll.scrollTop=0};window.addEventListener('planner-add-checklist-item',add);return()=>window.removeEventListener('planner-add-checklist-item',add)},[editor,compactChecklist])
 useEffect(()=>{if(editor&&!editor.isDestroyed)editor.view.dispatch(editor.state.tr.setMeta('schedule-labels',true))},[editor,scheduleLabels])
 useEffect(()=>{if(editor && !editor.isDestroyed && value!==lastEmitted.current && editor.getMarkdown()!==value && !editor.isFocused){let next:object|string=value;let type:'json'|'markdown'='markdown';if(richText&&richTextSource===value)try{next=JSON.parse(richText);type='json'}catch{};editor.commands.setContent(next,{contentType:type,emitUpdate:false});lastEmitted.current=value}},[editor,value,richText,richTextSource])
 useEffect(()=>{if(!menu)return;function close(e:MouseEvent){if(!toolbar.current?.contains(e.target as Node))setMenu(null)};function escape(e:KeyboardEvent){if(e.key==='Escape')setMenu(null)};document.addEventListener('mousedown',close);document.addEventListener('keydown',escape);return()=>{document.removeEventListener('mousedown',close);document.removeEventListener('keydown',escape)}},[menu])
 if(!editor)return <p role="status">Opening note...</p>
 const first=editor.state.doc.firstChild
 const normalize=(text:string)=>text.normalize('NFC').trim().replace(/\s+/g,' ').toLowerCase()
 const bodyHasTitle=Boolean(noteTitle?.trim() && first?.type.name==='heading' && normalize(first.textContent)===normalize(noteTitle))
 const action=(fn:()=>void)=>{fn();setMenu(null)}
 function addLink(){if(!/^https?:\/\//i.test(url))return;if(attachment==='image')editor!.chain().focus().setImage({src:url,alt:'Note image'}).run();else if(editor!.state.selection.empty)editor!.chain().focus().insertContent({type:'text',text:url,marks:[{type:'link',attrs:{href:url}}]}).run();else editor!.chain().focus().setLink({href:url}).run();setAttachment(null);setUrl('')}
 const trailingTools=<div className="apple-toolbar-trailing">{onSave&&dirty&&!compactChecklist&&<button type="button" aria-label="Save note" title={saving?'Saving…':'Save note'} disabled={saving} onClick={onSave}>✓</button>}<button type="button" hidden={disabled||!showPin} title={pinned?'Unpin note':'Pin note'} aria-label={pinned?'Unpin note':'Pin note'} onClick={onPin}><NoteIcon name="pin"/></button><button type="button" title="Send a copy" aria-label="Send a copy" onClick={onShare}><NoteIcon name="share"/></button>{onHistory&&<button type="button" title="History" aria-label="Note history" onClick={onHistory}><NoteIcon name="history"/></button>}{onSettings&&<button type="button" title="Settings" aria-label="Settings" onClick={onSettings}><SettingsIcon size={20}/></button>}<button type="button" hidden={!onMore} title="More" aria-label="More note actions" onClick={onMore}><NoteIcon name="more"/></button><button type="button" hidden={!onSearch} title="Find in note" aria-label="Find in note" onClick={()=>setFinding(value=>!value)}><NoteIcon name="search"/></button></div>
 return <div className="apple-editor-shell" data-body-has-title={bodyHasTitle} data-compact-checklist={compactChecklist}>
  <div ref={toolbar} onMouseDown={event=>{if((event.target as Element).closest('button'))event.preventDefault()}} className={"apple-note-toolbar"+(compactChecklist?" compact-checklist-toolbar":"")} role="toolbar" aria-label="Note toolbar">
   <div hidden={disabled} className="apple-toolbar-leading">{onToggleSidebar&&<button type="button" title={sidebarOpen?'Close Files sidebar':'Open Files sidebar'} aria-label={sidebarOpen?'Close Files sidebar':'Open Files sidebar'} aria-expanded={sidebarOpen} onClick={onToggleSidebar}><NoteIcon name="sidebar"/></button>}<button type="button" hidden={!onNew} title="New note" aria-label="New note" onClick={onNew}><NoteIcon name="compose"/></button><button hidden={protectedNote} type="button" title="Move note to Bin" aria-label="Move note to Bin" onClick={onDelete}><NoteIcon name="trash"/></button></div>
   <div hidden={disabled||compactChecklist} className="apple-format-tools">
    {!compactChecklist&&<div className="apple-toolbar-popover"><button type="button" title="Format text" aria-label="Format text" aria-expanded={menu==='format'} onClick={()=>setMenu(menu==='format'?null:'format')}><span className="apple-aa">Aa</span></button>{menu==='format'&&<div className="apple-format-menu" role="menu" aria-label="Text formatting">
     <div className="apple-style-grid">{(['Title','Heading','Subheading','Body','Monospaced'] as const).map((label,i)=><button type="button" key={label} role="menuitem" onClick={()=>action(()=>{if(i<3)editor.chain().focus().setHeading({level:(i+1) as 1|2|3}).run();else if(i===4)editor.chain().focus().toggleCodeBlock().run();else editor.chain().focus().setParagraph().run()})}>{label}</button>)}</div>
     <div className="apple-inline-formats">{(['bold','italic','underline','strike'] as const).map(mark=><button type="button" key={mark} aria-label={mark} aria-pressed={editor.isActive(mark)} onClick={()=>{const chain=editor.chain().focus();if(mark==='bold')chain.toggleBold().run();else if(mark==='italic')chain.toggleItalic().run();else if(mark==='underline')chain.toggleUnderline().run();else chain.toggleStrike().run()}}>{mark==='bold'?<b>B</b>:mark==='italic'?<i>I</i>:mark==='underline'?<u>U</u>:<s>S</s>}</button>)}</div>
     <div className="apple-highlight-colors" aria-label="Highlight color">{['#ffdd00','#c4a6ef','#faacba','#a3d8ab','#a4c9f2'].map(color=><button type="button" key={color} style={{background:color}} aria-label={'Highlight '+color} onClick={()=>editor.chain().focus().toggleHighlight({color}).run()}/>)}</div>
     <button type="button" role="menuitem" onClick={()=>action(()=>{editor.chain().focus().toggleBulletList().run()})}>Bulleted List</button><button type="button" role="menuitem" onClick={()=>action(()=>{editor.chain().focus().toggleOrderedList().run()})}>Numbered List</button><button type="button" role="menuitem" onClick={()=>action(()=>{editor.chain().focus().toggleBlockquote().run()})}>Block Quote</button><button type="button" role="menuitem" onClick={()=>action(()=>{editor.chain().focus().unsetAllMarks().clearNodes().run()})}>Remove Formatting</button>
    </div>}</div>}
    {!compactChecklist&&<button type="button" title="Checklist" aria-label="Checklist" aria-pressed={editor.isActive('taskList')} onClick={()=>editor.chain().focus().toggleTaskList().run()}><NoteIcon name="checklist"/></button>}
    {!compactChecklist&&<div className="apple-toolbar-popover"><button type="button" title="Table" aria-label="Table" aria-expanded={menu==='table'} onClick={()=>{if(!editor.isActive('table'))editor.chain().focus().insertTable({rows:2,cols:2,withHeaderRow:false}).run();else setMenu(menu==='table'?null:'table')}}><NoteIcon name="table"/></button>{menu==='table'&&<div className="apple-format-menu" role="menu" aria-label="Table actions">{[['Add Row',()=>editor.chain().focus().addRowAfter().run()],['Add Column',()=>editor.chain().focus().addColumnAfter().run()],['Delete Row',()=>editor.chain().focus().deleteRow().run()],['Delete Column',()=>editor.chain().focus().deleteColumn().run()],['Delete Table',()=>editor.chain().focus().deleteTable().run()]].map(([name,fn])=><button type="button" role="menuitem" key={String(name)} onClick={()=>action(fn as ()=>void)}>{String(name)}</button>)}</div>}</div>}
    {!compactChecklist&&<div className="apple-toolbar-popover"><button type="button" title="Add link or image" aria-label="Add link or image" aria-expanded={menu==='media'} onClick={()=>setMenu(menu==='media'?null:'media')}><NoteIcon name="attachment"/></button>{menu==='media'&&<div className="apple-format-menu" role="menu" aria-label="Add media"><button type="button" role="menuitem" onClick={()=>action(()=>{setAttachment('link');setUrl('')})}>Add Link...</button><button type="button" role="menuitem" onClick={()=>action(()=>{setAttachment('image');setUrl('')})}>Add Image from URL...</button></div>}</div>}
    <button type="button" title="Undo" aria-label="Undo" disabled={!editor.can().undo()} onClick={()=>editor.chain().focus().undo().run()}><NoteIcon name="undo"/></button><button type="button" title="Redo" aria-label="Redo" disabled={!editor.can().redo()} onClick={()=>editor.chain().focus().redo().run()}><NoteIcon name="redo"/></button>
   </div>
   {compactChecklist?(toolbarVisible&&toolbarTarget?createPortal(trailingTools,toolbarTarget):null):trailingTools}
  </div>
  {attachment&&<div className="apple-attachment-form"><label>{attachment==='image'?'Image URL':'Link URL'}<input type="url" autoFocus value={url} onChange={e=>setUrl(e.target.value)} placeholder="https://" onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();addLink()}}}/></label><button type="button" onClick={addLink} disabled={!/^https?:\/\//i.test(url)}>Add</button><button type="button" onClick={()=>setAttachment(null)}>Cancel</button></div>}
  {finding&&<NoteFind editor={editor} onClose={()=>setFinding(false)}/>}
  <div className="apple-note-scroll">
   {header}
   <div onClickCapture={event=>{
    const link=(event.target as Element).closest('a[href]');if(!link||!event.currentTarget.contains(link))return
    if(window.getSelection()?.toString())return
    const href=link.getAttribute('href')||'',file=href.match(/^#planner-chat-file\/([a-f0-9-]{36})$/i)?.[1]
    event.preventDefault();event.stopPropagation()
    if(file)setPreviewFile(file)
    else if(/^https?:\/\//i.test(href))openPlannerLink(href)
    else if(/^(mailto:|tel:)/i.test(href))openBrowserLink(href)
   }}><EditorContent editor={editor}/></div>
  </div>
  {previewFile&&<ChatFilePreview id={previewFile} allowSave={false} onClose={()=>setPreviewFile(null)}/>}
 </div>
}
