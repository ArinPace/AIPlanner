import {invalidateFilesCache} from '../lib/api'
import {ChatFilePreview} from './ChatFilePreview'
import {FolderChevron} from './FolderChevron'
import {peekChatCache,readChatCache,writeChatCache} from '../lib/chatCache'
import {canBranchChat} from '../lib/chatBranching'
import {SourceConnectionAlerts} from './SourceConnectionAlerts'
import {prepareAttachment} from '../lib/prepareAttachments'
import {outdatedAttachmentModule,saveAttachmentRecovery,takeAttachmentRecovery,RECOVERY_TAB} from '../lib/attachmentRecovery'
import {isFileDrop,droppedFiles} from '../lib/fileDrop'
import {ChatMarkdown} from './ChatMarkdown'
import {EditChatMessage} from './EditChatMessage'
import {AgentRunControls} from './AgentRunControls'
import { PlannerDate as Date } from '../lib/timezone.js'
import {AttachButton,ChatAttachments} from './ChatAttachments'
import {ATTACHMENT_LIMIT,type ChatAttachment} from '../lib/chatAttachments'
import { DictationButton } from './DictationButton'
import { AgentApproval } from './AgentApproval'
import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react'
import { agentAction, agentRequest } from '../lib/agent'
import { type VmChat, type VmJob, type VmState } from '../lib/vm'
import { AgentSettings } from './AgentSettings'
import { PlusIcon, SettingsIcon } from './Icons'
import { RenameDialog } from './RenameDialog'
import { binDaysLeft } from '../lib/bin'
import {vmJobStatus} from '../lib/vmJobStatus'
import {StartPlanning} from './StartPlanning'
import {planningChatLabel,isPlanningLaunch} from '../lib/planningChatLabel'
import {useChatDraft} from '../lib/chatDraft'

function MessageTime({value,label}:{value:string|null|undefined;label:string}) {
  if(!value || !Number.isFinite(Date.parse(value)))return null
  const date=new Date(value)
  return <time className="assistant-message-time" dateTime={value} title={date.toLocaleString(undefined,{timeZoneName:'short'})} aria-label={label+': '+date.toLocaleString()}>{date.toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'})}</time>
}
type MainDisplay={chat:VmChat;chats:VmChat[];jobs:VmJob[];hasMore:boolean}
const displayJobs=(rows:VmJob[])=>rows.slice(-8).map(job=>({...job,approvals:undefined,result:{steered:job.result?.steered,returnedToDraft:job.result?.returnedToDraft},attachments:undefined}))
const pending = (job: VmJob) => ['queued', 'running','waiting'].includes(job.status)
export function AgentView({ active, sidebar, setSidebar, username,initialChatId }: { initialChatId?:string;active: boolean; sidebar:boolean; setSidebar:(open:boolean)=>void;username:string }) {
  const cachedMain=initialChatId?undefined:peekChatCache<MainDisplay>(username,'agent-main')
  const [previewFile,setPreviewFile]=useState<string|null>(null)
  const [cachedChats,setCachedChats]=useState<VmChat[]>(cachedMain?.chats||[])
  const [state, setState] = useState<VmState | null>(null)
  const [editingJob,setEditingJob]=useState<VmJob|null>(null)
  const [branching,setBranching]=useState(false)
  const [chat, setChat] = useState<string | null>(initialChatId||cachedMain?.chat.id||null)
  useEffect(()=>{void readChatCache<MainDisplay>(username,'agent-main')},[username])
  const mainLoadVersion=useRef(0)
  const selectedChat = useRef<string | null>(initialChatId||cachedMain?.chat.id||null)
  const openMainOnLoad = useRef(!initialChatId)
  const [jobs, setJobs] = useState<VmJob[]>(cachedMain?.jobs||[])
  const [hasOlder,setHasOlder]=useState(cachedMain?.hasMore||false)
  const [loadingOlder,setLoadingOlder]=useState(false)
  const {message,setMessage,selectDraft}=useChatDraft(username)
  useEffect(()=>{if(initialChatId)selectDraft(initialChatId)},[initialChatId,selectDraft])
  const [dictating,setDictating]=useState(false)
  const [attachments,setAttachments]=useState<ChatAttachment[]>([])
  const [preparingAttachments,setPreparingAttachments]=useState(false)
  const [draggingFiles,setDraggingFiles]=useState(false)
  const [retryAttachmentFiles,setRetryAttachmentFiles]=useState<File[]|null>(null)
  const fileDragDepth=useRef(0)
  const attachmentEpoch=useRef(0)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [loadingChat, setLoadingChat] = useState(false)
  const [now, setNow] = useState(0)
  const [panel, setPanel] = useState<'setup' | 'connections' | 'settings' | null>(null)
  const [showArchived, setShowArchived] = useState(false)
  const [showBin,setShowBin]=useState(false)
  const [renameChat,setRenameChat]=useState<VmChat|null>(null)
  const [copied, setCopied] = useState('')
  const [chatAction, setChatAction] = useState<string | null>(null)
  const [selecting,setSelecting]=useState(false)
  const [selectedIds,setSelectedIds]=useState<string[]>([])
  const end = useRef<HTMLDivElement>(null)
  const host = state?.hosts[0]
  const claude = state?.settings.ai_provider === 'claude_code'
  const aiReady = Boolean(state?.settings.ai_provider === 'openai_api' || (host?.capabilities.signedIn && (claude ? host.capabilities.runtime === 'claude' : host.capabilities.runtime !== 'claude')))
  const provider = claude ? 'Claude' : state?.settings.ai_provider === 'openai_api' ? 'OpenAI API' : 'ChatGPT'
  const power = state?.power || (host?.online ? 'online' : 'offline')
  const powerLabel = !state?'Checking connection…':power==='online'&&!host?.online?'Worker disconnected':{ online: 'Online', offline: 'Offline', starting: 'Starting', preparing: 'Preparing' }[power]
  const title = (state?.chats||cachedChats).find(c => c.id === chat)?.title || (openMainOnLoad.current ? 'Main Chat' : 'New chat')
  const branchingAllowed=canBranchChat((state?.chats||cachedChats).find(c=>c.id===chat))
  const archived = (state?.chats||cachedChats).find(c=>c.id===chat)?.archived || false
  const visibleChats = showBin ? state?.deletedChats || [] : (state?.chats||cachedChats).filter(c=>Boolean(c.archived)===showArchived) || []
  const [tutorOpen,setTutorOpen]=useState(false)
  const tutorChats=visibleChats.filter(c=>c.tutor_subject_id).sort((a,b)=>a.title.localeCompare(b.title))
  const regularChats=visibleChats.filter(c=>!c.tutor_subject_id)
  function toggleTutor(){setTutorOpen(value=>{const next=!value;try{localStorage.setItem('planner-tutor-open:'+username,String(next))}catch{/* Keep the folder usable. */}return next})}
  async function refreshTutor(){if(chatAction)return;setChatAction('tutor-sync');try{await agentAction('vm/chats/tutor');await refresh();setError('')}catch(e){setError(e instanceof Error?e.message:'Could not refresh Tutor subjects.')}finally{setChatAction(null)}}

  const closePanel = useCallback(() => setPanel(null), [])
  const refreshing=useRef<Promise<void>|null>(null)
  const initialized=useRef(false)
  const metadata=useRef<{at:number;value:VmState}|null>(null)
  const lastPoll=useRef(0)
  const seenJobStatus=useRef(new Map((cachedMain?.jobs||[]).map(job=>[job.id,job.status])))
  const activeRun=useRef(false)
  activeRun.current=jobs.some(job=>pending(job))
  const refresh = useCallback((background=false) => {
    if(refreshing.current)return refreshing.current
    const pending=(async()=>{
    lastPoll.current=Date.now()
    const next=background&&metadata.current&&Date.now()-metadata.current.at<30000?metadata.current.value:await agentRequest<VmState>(initialized.current?'vm?poll=1':'vm')
    if(next!==metadata.current?.value)metadata.current={at:Date.now(),value:next}
    initialized.current=true;setState(next);setNow(Date.now())
    let id = selectedChat.current
    if (!id && openMainOnLoad.current) {
      id = next.chats.find(item=>item.is_main)?.id || null
      if (id) {openMainOnLoad.current=false;selectedChat.current=id;setChat(id);selectDraft(id)}
    }
    if (id) {
      const result = await agentRequest<{ jobs: VmJob[];hasMore:boolean }>('vm/messages?chat=' + encodeURIComponent(id)+'&limit=8&compact=1')
      if (selectedChat.current === id) {
        const completed=result.jobs.some(job=>['chat','sync'].includes(job.kind)&&job.status==='completed'&&seenJobStatus.current.has(job.id)&&seenJobStatus.current.get(job.id)!=='completed')
        seenJobStatus.current=new Map(result.jobs.map(job=>[job.id,job.status]))
        if(completed){invalidateFilesCache();window.dispatchEvent(new Event('planner-files-refresh'))}
        setJobs(previous=>{const latest=new Set(result.jobs.map(job=>job.id));return [...previous.filter(job=>!latest.has(job.id)&&job.created_at<(result.jobs[0]?.created_at||'')),...result.jobs]})
        setHasOlder(previous=>jobsLoadedOlder.current?previous:result.hasMore)
        const main=next.chats.find(c=>c.id===id&&c.is_main);if(main)writeChatCache(username,'agent-main',{chat:main,chats:next.chats,jobs:displayJobs(result.jobs),hasMore:result.hasMore})
      }
    }
    setError(current=>current.startsWith('Could not reach the agent')||/^(?:signal timed out|The operation was aborted due to timeout)$/.test(current)?'':current)
    })().finally(()=>{if(refreshing.current===pending)refreshing.current=null})
    refreshing.current=pending
    return pending
  }, [selectDraft,username])
  const jobsLoadedOlder=useRef(false)
  const prependingHistory=useRef(false)
  async function loadOlder(){
    const id=selectedChat.current,before=jobs[0]?.id
    if(!id||!before||loadingOlder)return
    const thread=end.current?.closest('.assistant-thread'),height=thread?.scrollHeight||0,top=thread?.scrollTop||0
    setLoadingOlder(true)
    try{
      const result=await agentRequest<{jobs:VmJob[];hasMore:boolean}>('vm/messages?chat='+encodeURIComponent(id)+'&compact=1&before='+encodeURIComponent(before))
      if(selectedChat.current!==id)return
      prependingHistory.current=true;jobsLoadedOlder.current=true;setHasOlder(result.hasMore)
      setJobs(current=>{const ids=new Set(current.map(job=>job.id));return [...result.jobs.filter(job=>!ids.has(job.id)),...current]})
      requestAnimationFrame(()=>{if(thread)thread.scrollTop=top+thread.scrollHeight-height})
    }catch(e){setError(e instanceof Error?e.message:'Could not load older messages.')}
    finally{setLoadingOlder(false)}
  }
  const restoreAttachmentDraft=useEffectEvent(async()=>{
        if(sessionStorage.getItem(RECOVERY_TAB)!==username)return
        sessionStorage.removeItem(RECOVERY_TAB)
        const saved=await takeAttachmentRecovery(username)
        if(!saved)return
        if(saved.chatId)await chooseChat(saved.chatId);else newChat()
        setMessage(saved.message);setAttachments(saved.attachments)
        await addAttachments(saved.files,saved.attachments)
  })
  const openMainChat=useEffectEvent(async()=>{
    const loadVersion=++mainLoadVersion.current
    let fresh=false
    const main=state?.chats.find(item=>item.is_main),previous=selectedChat.current
    if(main?.id&&previous===main.id&&jobs.length){void refresh().catch(e=>setError(e.message));return}
    jobsLoadedOlder.current=false
    attachmentEpoch.current++;setAttachments([]);setRetryAttachmentFiles(null);setError('');setPanel(null);setShowArchived(false);setShowBin(false);setSelecting(false);setSelectedIds([])
    const apply=(saved:MainDisplay)=>{openMainOnLoad.current=false;selectedChat.current=saved.chat.id;setChat(saved.chat.id);setJobs(saved.jobs);setHasOlder(saved.hasMore);setCachedChats(saved.chats?.length?saved.chats:[saved.chat]);selectDraft(saved.chat.id);setLoadingChat(false)}
    const cached=peekChatCache<MainDisplay>(username,'agent-main')
    if(cached)apply(cached);else{selectedChat.current=main?.id||null;setChat(main?.id||null);setJobs([]);setLoadingChat(true)}
    const target=selectedChat.current
    if(!cached)void readChatCache<MainDisplay>(username,'agent-main').then(saved=>{if(saved&&!fresh&&loadVersion===mainLoadVersion.current&&(selectedChat.current===target||!selectedChat.current))apply(saved)})
    void refresh().catch(e=>setError(e.message))
    try{
      const latest=await agentRequest<{chat:VmChat;jobs:VmJob[];hasMore:boolean}>('vm/main')
      if(loadVersion!==mainLoadVersion.current)return
      fresh=true
      if(selectedChat.current&&selectedChat.current!==target&&selectedChat.current!==latest.chat.id)return
      apply({...latest,chats:state?.chats||[latest.chat]})
      writeChatCache(username,'agent-main',{...latest,jobs:displayJobs(latest.jobs),chats:state?.chats||[latest.chat]})
      await restoreAttachmentDraft()
    }finally{if(loadVersion===mainLoadVersion.current)setLoadingChat(false)}
  })
  useEffect(() => {
    if (!active) return
    openMainOnLoad.current=!initialChatId
    const initial = window.setTimeout(() => {
      if(initialChatId)void refresh().catch(e=>setError(e.message)).finally(()=>setLoadingChat(false))
      else void openMainChat().catch(e=>setError(e.message))
    }, 0)
    const timer = window.setInterval(() => {if(document.visibilityState==='visible'&&Date.now()-lastPoll.current>=(activeRun.current?3500:30000))void refresh(true).catch(e => setError(e.message))}, 4000)
    return () => { window.clearTimeout(initial); window.clearInterval(timer) }
  }, [active, refresh, username,selectDraft,initialChatId])
  useEffect(()=>{
    if(!active)return
    const resume=()=>{if(document.visibilityState==='visible')void refresh().catch(e=>setError(e.message))}
    window.addEventListener('focus',resume);document.addEventListener('visibilitychange',resume)
    return()=>{window.removeEventListener('focus',resume);document.removeEventListener('visibilitychange',resume)}
  },[active,refresh])
  useEffect(()=>{if(!active)return;const frame=requestAnimationFrame(()=>{const node=end.current?.closest<HTMLElement>('.assistant-thread');if(node)node.scrollTop=node.scrollHeight});return()=>cancelAnimationFrame(frame)},[active,chat])
  const activeTask=state?.queue?.active || state?.runs.find(run=>run.status==='running')
  const lastReply = jobs.at(-1)?.reply
  useEffect(() => { if(!active)return;if(prependingHistory.current){prependingHistory.current=false;return}const node=end.current?.closest<HTMLElement>('.assistant-thread');if(node)node.scrollTop=node.scrollHeight }, [active,chat, jobs.length, lastReply])
  async function chooseChat(id: string) {
    mainLoadVersion.current++
    jobsLoadedOlder.current=false;setHasOlder(false)
    openMainOnLoad.current=false
    attachmentEpoch.current++;setAttachments([]);selectedChat.current = id; setChat(id); setJobs([]); selectDraft(id); setError(''); setLoadingChat(true)
    if (window.innerWidth <= 700) setSidebar(false)
    try { const result = await agentRequest<{ jobs: VmJob[];hasMore:boolean }>('vm/messages?chat=' + encodeURIComponent(id)+'&limit=8&compact=1'); if (selectedChat.current === id) {setJobs(result.jobs);setHasOlder(result.hasMore)} }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not open this chat.') }
    finally { if (selectedChat.current === id) setLoadingChat(false) }
  }
  function newChat() {
    mainLoadVersion.current++
    jobsLoadedOlder.current=false;setHasOlder(false)
    openMainOnLoad.current=false
    setShowArchived(false);setShowBin(false)
    setSelecting(false);setSelectedIds([])
    attachmentEpoch.current++;setAttachments([]);selectedChat.current = null; setChat(null); setJobs([]); selectDraft(null); setError(''); setLoadingChat(false)
    if (window.innerWidth <= 700) setSidebar(false)
  }
  async function manageSelected(action:'archive'|'restore'|'delete'|'untrash'|'purge') {
    if(chatAction || !selectedIds.length)return
    const ids=selectedIds.filter(id=>visibleChats.some(c=>c.id===id&&!c.is_main))
    if(!ids.length)return
    if(action==='delete' && !window.confirm(`Move ${ids.length} selected chat(s) to the Bin? You can restore them for 30 days.`))return
    if(action==='purge' && !window.confirm(`Permanently delete ${ids.length} selected chat(s) and their messages? This cannot be undone.`))return
    setChatAction('bulk');setError('')
    try {
      const result=await agentAction<{ids:string[]}>('vm/chats/bulk',{ids,action})
      if(selectedChat.current && result.ids.includes(selectedChat.current)) {selectedChat.current=null;setChat(null);setJobs([]);selectDraft(null);setLoadingChat(false)}
      setSelectedIds([]);setSelecting(false)
      await refresh()
    }catch(e){setError(e instanceof Error?e.message:'Could not update selected chats.')}
    finally{setChatAction(null)}
  }
  async function pinChat(item:VmChat){
    if(chatAction||item.is_main)return;
    setChatAction(item.id);setError('');
    try{await agentAction('vm/chats/pin',{id:item.id,pinned:!item.pinned});await refresh()}
    catch(e){setError(e instanceof Error?e.message:'Could not pin chat.')}
    finally{setChatAction(null)}
  }
  async function manageChat(item: VmChat, action: 'archive' | 'delete') {
    if (chatAction) return
    if (action === 'delete' && !window.confirm(`Move “${item.title}” to the Bin? You can restore it for 30 days.`)) return
    setChatAction(item.id); setError('')
    try {
      await agentAction('vm/chats/'+action,{ id:item.id, ...(action==='archive'?{archived:!item.archived}:{}) })
      if (selectedChat.current === item.id) { selectedChat.current=null;setChat(null);setJobs([]);selectDraft(null);setLoadingChat(false) }
      await refresh()
    } catch(e) { setError(e instanceof Error?e.message:'Could not update this chat.') }
    finally { setChatAction(null) }
  }
  async function copyMessage(text: string, key: string) {
    try { await navigator.clipboard.writeText(text); setCopied(key) }
    catch { setError('Could not copy. Check clipboard permission in your browser.') }
  }
  async function addAttachments(files:File[],existing=attachments){
    if(!files.length || preparingAttachments)return
    if(existing.length+files.length>4){setError('Attach up to four files.');return}
    const epoch=attachmentEpoch.current;setPreparingAttachments(true);setError('');setRetryAttachmentFiles(null)
    try{
      const next=[...existing]
      // Decode phone photos sequentially to avoid several full-resolution buffers at once.
      for(const file of files)next.push(await prepareAttachment(file))
      const bytes=next.reduce((sum,a)=>sum+a.size+(a.images||[]).reduce((n,image)=>n+atob(image.slice(image.indexOf(',')+1)).length,0),0)
      if(bytes>ATTACHMENT_LIMIT)throw Error('Prepared attachments and PDF previews exceed the message limit. Send fewer files in this message; photos are resized automatically.')
      if(epoch===attachmentEpoch.current)setAttachments(next)
    }catch(e){if(epoch===attachmentEpoch.current){if(outdatedAttachmentModule(e)){setRetryAttachmentFiles(files);setError('The app updated while this tab was open. Reload and retry to restore your draft and selected files automatically.')}else setError(e instanceof Error?e.message:'Could not prepare attachments.')}}
    finally{setPreparingAttachments(false)}
  }
  async function reloadAttachmentCode(){
    if(!retryAttachmentFiles)return
    try{
      await saveAttachmentRecovery(username,{chatId:selectedChat.current,message,attachments,files:retryAttachmentFiles,savedAt:Date.now()})
      sessionStorage.setItem(RECOVERY_TAB,username)
      window.location.reload()
    }catch{setError('Could not preserve this draft locally. Copy your message before refreshing, then attach the files again.')}
  }
  function dropFiles(event:React.DragEvent){
    if(!isFileDrop(event.dataTransfer))return;
    event.preventDefault();event.stopPropagation();fileDragDepth.current=0;setDraggingFiles(false);
    if(archived||showBin||loadingChat||busy||preparingAttachments){setError('Wait for the chat to finish loading or open an active chat before attaching files.');return}
    const files=droppedFiles(event.dataTransfer);
    if(!files.length){setError('Chrome supplied a download link instead of the file. Drag the saved file from Downloads, or choose Add files.');return}
    void addAttachments(files);
  }
  async function branch(job:VmJob,edited?:string){
    if(branching||!branchingAllowed)return
    setBranching(true);setError('')
    try{
      const created=await agentAction<VmChat>('vm/chats/branch',{jobId:job.id,...(edited===undefined?{}:{message:edited})})
      setShowArchived(false);setShowBin(false);setSelecting(false);setSelectedIds([])
      await refresh();await chooseChat(created.id);setEditingJob(null)
    }finally{setBranching(false)}
  }
  async function send(queue=true,override?:string) {
    const text=override??message
    if (preparingAttachments || dictating || busy || loadingChat || archived || (!text.trim() && !attachments.length) || !aiReady || !host) return
    const submittedMessage=text,submittedIds=new Set(attachments.map(a=>a.id)),epoch=attachmentEpoch.current
    setBusy(true); setError('')
    try {
      let id = selectedChat.current
      let untitled = !id || state?.chats.find(c => c.id === id)?.title === 'New conversation'
      if (!id) { const created = await agentAction<VmChat>('vm/chats', { title: (text || attachments[0]?.name || 'New conversation').slice(0,80) }); id = created.id; selectedChat.current = id; setChat(id);selectDraft(id,true); untitled = false }
      await agentAction('vm/send', { chatId: id, message:text, attachments, queue, ...(untitled ? { title: (text || attachments[0]?.name || 'New conversation').slice(0,80) } : {}) })
      if(epoch===attachmentEpoch.current && selectedChat.current===id){setMessage(current=>current===submittedMessage?'':current);setAttachments(current=>current.filter(a=>!submittedIds.has(a.id)))}
      void refresh().catch(e=>setError(e.message))
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not send your message.') }
    finally { setBusy(false) }
  }
  const renderChat=(item:VmChat)=>(<div className={'assistant-chat-row'+(selecting?' is-selecting':'')} key={item.id}>{selecting && !item.is_main && <input type="checkbox" aria-label={'Select '+item.title} disabled={Boolean(chatAction)} checked={selectedIds.includes(item.id)} onChange={e=>setSelectedIds(ids=>e.target.checked?[...ids,item.id]:ids.filter(id=>id!==item.id))}/>}<button type="button" title={item.title} aria-current={item.id === chat ? 'page' : undefined} disabled={showBin} onClick={() => void chooseChat(item.id)}>{(item.is_main||item.pinned)&&<span aria-label={item.is_main?'Permanently pinned':'Pinned'} title={item.is_main?'Permanently pinned':'Pinned'} style={{marginRight:6}}>📌</span>}{item.title}{showBin && item.deleted_at && <small className="assistant-bin-expiry">{binDaysLeft(Date.parse(item.deleted_at)+30*86400000,now)} days left</small>}</button>{!item.is_main && !selecting && !showBin && <details className="assistant-chat-options"><summary aria-label={'Options for '+item.title}>⋯</summary><div><button hidden={Boolean(item.tutor_subject_id)} disabled={Boolean(chatAction)} onClick={()=>void pinChat(item)}>{item.pinned?'Unpin chat':'Pin chat'}</button><button hidden={Boolean(item.tutor_subject_id)} disabled={Boolean(chatAction)} onClick={()=>{setError('');setRenameChat(item)}}>Rename chat</button><button disabled={Boolean(chatAction)} onClick={()=>void manageChat(item,'archive')}>{item.archived?'Restore chat':'Archive chat'}</button><button disabled={Boolean(chatAction)} onClick={()=>void manageChat(item,'delete')}>Delete chat</button></div></details>}</div>)
  return <main className={'assistant-app' + (sidebar ? ' sidebar-open' : '')}>
    {sidebar && <aside className="assistant-sidebar" aria-label="Chat sidebar">
      <button type="button" className="assistant-new-chat" onClick={newChat}><PlusIcon size={18}/>New chat</button>
      <SourceConnectionAlerts username={username} active={active} refreshKey={JSON.stringify([state?.settings.sources,state?.settings.sites,state?.google,state?.runs.filter(run=>['browser_check','browser_login'].includes(run.kind)).map(run=>[run.id,run.status])])} onManage={()=>setPanel('connections')}/>
      <button type="button" className="assistant-archive-toggle" disabled={Boolean(chatAction)} aria-pressed={showArchived} onClick={()=>{setShowBin(false);setShowArchived(v=>!v);setSelectedIds([]);setSelecting(false)}}>{showArchived?'Back to chats':'Archived chats'}</button>
      <button type="button" className="assistant-archive-toggle" aria-pressed={showBin} disabled={Boolean(chatAction)} onClick={()=>{setShowBin(v=>!v);setSelectedIds([]);setSelecting(false)}}>{showBin?'Back from Bin':'Bin'}{!showBin && Boolean(state?.deletedChats?.length) && ' ('+state!.deletedChats!.length+')'}</button>
      {showBin && <p className="assistant-bin-note">Deleted chats stay here for 30 days. Restoring keeps their messages and archive status.</p>}
      <button type="button" className="assistant-archive-toggle" disabled={Boolean(chatAction) || !visibleChats.length} aria-pressed={selecting} onClick={()=>{setSelecting(v=>!v);setSelectedIds([])}}>{selecting?'Cancel selection':'Select chats'}</button>
      {selecting && <div className="assistant-bulk-actions" aria-label="Selected chat actions">
        <label><input type="checkbox" aria-label="Select all visible chats" disabled={Boolean(chatAction)} checked={visibleChats.some(c=>!c.is_main) && visibleChats.filter(c=>!c.is_main).slice(0,100).every(c=>selectedIds.includes(c.id))} onChange={e=>setSelectedIds(e.target.checked?visibleChats.filter(c=>!c.is_main).slice(0,100).map(c=>c.id):[])}/>Select all ({visibleChats.length})</label>
        <span role="status">{selectedIds.length} selected</span>
        <div><button type="button" disabled={!selectedIds.length || Boolean(chatAction)} onClick={()=>void manageSelected(showBin?'untrash':showArchived?'restore':'archive')}>{showBin || showArchived?'Restore selected':'Archive selected'}</button><button type="button" className="assistant-bulk-delete" disabled={!selectedIds.length || Boolean(chatAction)} onClick={()=>void manageSelected(showBin?'purge':'delete')}>{showBin?'Delete permanently':'Delete selected'}</button></div>
        {chatAction==='bulk' && <span role="status">Updating chats…</span>}
      </div>}
      <nav aria-label="Conversations" className="assistant-conversations">
        {regularChats.filter(item=>item.is_main).map(renderChat)}
        {(state?.settings.tutor_enabled||tutorChats.length>0)&&<section className="assistant-tutor-folder" aria-label="Tutor folder">
          <div className="assistant-tutor-heading"><button type="button" aria-label="Tutor" aria-expanded={tutorOpen} aria-controls="tutor-subject-chats" onClick={toggleTutor}><span aria-hidden="true"><FolderChevron open={tutorOpen}/> 📌 📁</span> Tutor</button><button type="button" aria-label="Refresh Tutor subjects" title="Refresh subjects" disabled={Boolean(chatAction)} onClick={()=>void refreshTutor()}>↻</button></div>
          {tutorOpen&&<div id="tutor-subject-chats" role="group" aria-label="Tutor subjects" className="assistant-tutor-subjects">{tutorChats.map(renderChat)}{!tutorChats.length&&<p>{showBin?'No deleted subject chats.':showArchived?'No archived subject chats.':'Add subject folders under Subjects in Files, then refresh.'}</p>}</div>}
          {state?.tutorError&&<p role="status">{state.tutorError}</p>}
        </section>}
        {regularChats.filter(item=>!item.is_main).map(renderChat)}
        {state&&!visibleChats.length&&<p>{showBin?'Bin is empty.':showArchived?'No archived chats.':'No conversations yet.'}</p>}
      </nav>
      <button type="button" className="assistant-sidebar-settings" onClick={() => setPanel('settings')}><SettingsIcon size={18}/>Settings</button>
    </aside>}
    {sidebar && <button type="button" className="assistant-sidebar-scrim" aria-label="Close chat sidebar" onClick={() => setSidebar(false)}/>}
    <section className="assistant-chat" aria-label="Assistant chat" onDragEnter={event=>{if(isFileDrop(event.dataTransfer)){event.preventDefault();fileDragDepth.current++;setDraggingFiles(true)}}} onDragLeave={event=>{if(isFileDrop(event.dataTransfer)){fileDragDepth.current=Math.max(0,fileDragDepth.current-1);if(!fileDragDepth.current)setDraggingFiles(false)}}} onDragOver={event=>{if(isFileDrop(event.dataTransfer)){event.preventDefault();event.dataTransfer.dropEffect='copy'}}} onDrop={dropFiles}>
      {draggingFiles && <div className="assistant-file-drop" role="status"><div><strong>Drop files to attach</strong><span>Images, PDFs and text documents</span></div></div>}
      <header className="assistant-chat-header"><div><div className="assistant-chat-title"><strong>{title}</strong><span>{state ? aiReady ? `${provider} connected` : 'Connect your AI to get started' : 'Loading…'}</span>{state && <span className={'assistant-power ' + (power==='online'&&!host?.online?'offline':power)} role="status" aria-label="Virtual machine status"><i aria-hidden="true"/>VM {powerLabel}</span>}</div></div><div><button type="button" className="icon-btn" aria-label="Agent settings" onClick={() => setPanel('settings')}><SettingsIcon/></button></div></header>
      {(state?.chats||cachedChats).find(c=>c.id===chat)?.parent_chat_id && <p className="agent-banner assistant-branch-banner">Branched conversation <button type="button" className="assistant-copy" onClick={()=>{const parent=(state?.chats||cachedChats).find(c=>c.id===(state?.chats||cachedChats).find(c=>c.id===chat)?.parent_chat_id);if(parent)void chooseChat(parent.id)}} disabled={!(state?.chats||cachedChats).some(c=>c.id===(state?.chats||cachedChats).find(c=>c.id===chat)?.parent_chat_id)}>Open original</button></p>}
      {error && <p role="alert" className="assistant-error">{error}{retryAttachmentFiles && <button type="button" onClick={()=>void reloadAttachmentCode()}>Reload and retry</button>}</p>}
      {archived && <p className="agent-banner">This chat is archived. <button disabled={Boolean(chatAction)} onClick={()=>{const item=(state?.chats||cachedChats).find(c=>c.id===chat);if(item)void manageChat(item,'archive')}}>Restore chat</button></p>}
      {state?.provisioning?.error && <p role="alert" className="assistant-error">{state.provisioning.error}</p>}
      <div className="assistant-thread" aria-live="polite">
        <div className="assistant-thread-content">
          {hasOlder && <button type="button" className="assistant-copy" disabled={loadingOlder} onClick={()=>void loadOlder()}>{loadingOlder?'Loading earlier messages?':'Load earlier messages'}</button>}
          {!jobs.length && <div className="assistant-welcome"><span className="assistant-spark">✦</span><h1>{loadingChat ? 'Opening your chat…' : 'What can I help with?'}</h1><p>{aiReady ? 'Tell me your goals, wake/sleep times, fixed commitments and to-dos. How long do tasks usually take, which days suit routines, and what helps you recover? I will use your feedback to improve each plan.' : 'Connect your AI account once. Then keep the conversation here.'}</p>{state && !aiReady && <button type="button" className="assistant-primary" onClick={() => setPanel('setup')}>Connect AI</button>}</div>}
          {jobs.filter(job=>!job.result.returnedToDraft).map(job => <article key={job.id} className="assistant-turn">{!job.is_welcome && <div className="assistant-user-message">{planningChatLabel(job.message)}{Boolean(job.attachments?.length) && <ChatAttachments items={job.attachments!} jobId={job.id} onError={setError}/>}<MessageTime value={job.created_at} label="Message sent"/><button type="button" className="assistant-copy" aria-label="Copy your message" onClick={()=>void copyMessage(planningChatLabel(job.message),job.id+'-user')}>{copied===job.id+'-user'?'Copied':'Copy'}</button>{(branchingAllowed||job.status==='waiting')&&job.kind!=='sync'&&!isPlanningLaunch(job.message)&&<button type="button" className="assistant-copy" disabled={branching} onClick={()=>setEditingJob(job)}>Edit</button>}</div>}{job.reply && <div className="assistant-reply" onClickCapture={event=>{const link=(event.target as Element).closest('a');const id=link?.getAttribute('href')?.match(/^#planner-chat-file\/([a-f0-9-]{36})$/i)?.[1];if(id){event.preventDefault();event.stopPropagation();setPreviewFile(id)}}}><ChatMarkdown text={job.reply} replyDisabled={busy||jobs.at(-1)?.id!==job.id} onReply={text=>void send(true,text)}/><MessageTime value={job.finished_at || job.started_at || job.created_at} label={pending(job)?"Reply started":"Assistant replied"}/><button type="button" className="assistant-copy" aria-label="Copy assistant message" onClick={()=>void copyMessage(job.reply,job.id+'-reply')}>{copied===job.id+'-reply'?'Copied':'Copy'}</button>{branchingAllowed&&job.status==='completed' && <button type="button" className="assistant-copy" disabled={branching} onClick={()=>void branch(job).catch(e=>setError(e.message))}>{branching?'Branching?':'Branch chat'}</button>}</div>}{pending(job) && job.approvals?.map(request=><AgentApproval key={request.id} request={request} onAnswered={refresh}/>)}{(pending(job) || job.status==='paused') && <div className="assistant-working">{job.status!=='paused' && <span className="assistant-pulse"/>}{vmJobStatus(job,state,now)}{job.status==='queued' && activeTask && activeTask.id!==job.id && <button type="button" onClick={()=>{if(window.confirm('Stop the other task currently using your VM? Changes it already saved will be kept.'))void agentAction('vm/cancel',{id:activeTask.id}).then(()=>refresh()).catch(e=>setError(e.message))}}>Stop current task</button>}<AgentRunControls job={job} onChanged={refresh} onError={setError} onReturnToDraft={draft=>{
 if(selectedChat.current!==draft.chatId)void chooseChat(draft.chatId)
 setJobs(items=>items.filter(item=>item.id!==job.id))
 setMessage(current=>current&&current!==draft.message?current+'\n\n'+draft.message:draft.message)
 setAttachments(current=>[...current,...draft.attachments.filter(item=>!current.some(existing=>existing.id===item.id))])
 requestAnimationFrame(()=>{const input=document.getElementById('assistant-message') as HTMLTextAreaElement|null;input?.focus();if(input)input.setSelectionRange(input.value.length,input.value.length)})
 }}/></div>}{job.result.steered && <p className="assistant-steered">Continued with your follow-up below.</p>}{job.error && <p role="alert" className="assistant-error">{job.error}</p>}</article>)}<div ref={end}/>
        </div>
      </div>
      <div className="assistant-compose-wrap agent-compose-wrap"><form className="assistant-compose" onSubmit={e => { e.preventDefault(); void send() }}><label className="sr-only" htmlFor="assistant-message">Message your assistant</label>{attachments.length>0 && <ChatAttachments items={attachments} onRemove={id=>setAttachments(items=>items.filter(a=>a.id!==id))}/>} {preparingAttachments && <p role="status" className="attachment-preparing">Preparing attachments…</p>}<textarea onPaste={e=>{if(e.clipboardData.files.length){e.preventDefault();void addAttachments(Array.from(e.clipboardData.files))}}} id="assistant-message" placeholder="Message your assistant…" value={message} rows={2} maxLength={12000} onChange={e => setMessage(e.target.value)} onKeyDown={e => { if (e.key==='Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send() } }}/><div className="assistant-compose-toolbar"><div className="compose-left-actions"><AttachButton disabled={busy || preparingAttachments || archived || loadingChat} onFiles={files=>void addAttachments(files)}/><button type="button" className="assistant-compose-connect" aria-label={aiReady?'Add sites':'Connect AI'} title={aiReady?'Add sites':'Connect AI'} onClick={() => setPanel(aiReady ? 'connections' : 'setup')}><PlusIcon size={20}/></button></div><div className="assistant-compose-actions">{state?.planning && <StartPlanning revision={state.planning.revision} disabled={!aiReady||!host||loadingChat||archived} onStarted={refresh}/>}<DictationButton key={chat || 'new'} enabled={active && !busy && !loadingChat && !archived} onBusy={setDictating} onText={text=>setMessage(previous=>(previous+(previous && !/\s$/.test(previous)?' ':'')+text).slice(0,12000))}/><button type="submit" className="assistant-send" aria-label="Send message" title={jobs.some(job=>pending(job)||job.status==='paused')?'Queue after the current task':'Send message'} disabled={preparingAttachments || dictating || busy || loadingChat || archived || (!message.trim() && !attachments.length) || !aiReady || !host}>↑</button></div></div></form><p className="assistant-compose-note">{jobs.some(job=>pending(job)||job.status==='paused')?'Messages queue during a run. Choose Send now on a queued message to redirect it.':'Your assistant can make mistakes. Check important details.'}</p></div>
    </section>
    {editingJob&&(branchingAllowed||editingJob.status==='waiting') && <EditChatMessage key={editingJob.id} job={editingJob} queued={editingJob.status==='waiting'} onClose={()=>setEditingJob(null)} onSave={async message=>{
 if(editingJob.status!=='waiting'){await branch(editingJob,message);return}
 await agentAction('vm/edit-queued',{id:editingJob.id,chatId:editingJob.chat_id,message})
 setJobs(items=>items.map(item=>item.id===editingJob.id?{...item,message}:item));setEditingJob(null);await refresh()
 }}/> }
    {renameChat && <RenameDialog key={renameChat.id} initialValue={renameChat.title} kind="chat" busy={Boolean(chatAction)} error={error} onClose={()=>{setRenameChat(null);setError('')}} onSave={async name=>{if(chatAction)return;setChatAction(renameChat.id);setError('');try{await agentAction('vm/chats/rename',{id:renameChat.id,title:name});setRenameChat(null);await refresh()}catch(e){setError(e instanceof Error?e.message:'Could not rename chat.')}finally{setChatAction(null)}}}/>}
    {state && panel && <AgentSettings state={state} now={now} mode={panel} aiReady={aiReady} onClose={closePanel} refresh={refresh}/>}
    {previewFile&&<ChatFilePreview id={previewFile} allowSave={false} onClose={()=>setPreviewFile(null)}/>}
  </main>
}
