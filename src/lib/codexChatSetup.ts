const codexUrl=(value:unknown):value is string=>typeof value==='string'&&/^https:\/\/chatgpt\.com\/local\/[a-f0-9-]{36}$/i.test(value)
type SetupState={turnId:string;url?:string}
type Status={phase?:string;url?:string;message?:string;needsLogin?:boolean;interaction?:boolean}
export async function prepareCodexChat(options:{account:string;chatId:string;title:string;url?:string|null;pending:SetupState|null;request:(message:Record<string,unknown>)=>Promise<Status>;savePending:(state:SetupState|null)=>void;bind:(url:string)=>Promise<void>;active:()=>boolean;pause?:()=>Promise<void>}){
 const {account,chatId,request,savePending,bind,active}=options
 if(options.url&&!options.pending){if(!codexUrl(options.url))throw Error('This chat is not linked to Codex.');return options.url}
 const pending=options.pending||{turnId:crypto.randomUUID()}
 let result:Status
 if(options.pending){result=await request({action:'chatGPTRelayResume',account,chatId,turnId:pending.turnId,url:pending.url||options.url})}
 else{
  result=await request({action:'chatGPTRelaySend',mode:'codex-cloud',account,chatId,turnId:pending.turnId,title:options.title,direct:true,text:options.title+'\n\nSet up this dedicated Flow planner conversation. Use the connected Flow Planner MCP app for requested Planner data reads and edits; discover its tools rather than requesting a custom relay format. If it is not connected, say so when a Planner action is requested. Do not browse, run tools or change data during setup. Reply only READY.',context:'',work:true})
  savePending(pending)
 }
 let bound:string|undefined
 const pause=options.pause||(()=>new Promise<void>(resolve=>setTimeout(resolve,500)))
 for(let attempt=0;attempt<360;attempt++){
  if(!active())throw Error('Codex setup paused. Its existing conversation will be resumed next time.')
  if(codexUrl(result.url)&&result.url!==bound){bound=result.url;savePending({...pending,url:bound});await bind(bound)}
  if(result.phase==='completed'){
   if(!bound)throw Error('Codex setup finished without a saved conversation URL. No replacement chat was created.')
   savePending(null);return bound
  }
  if(result.needsLogin||result.interaction)throw Error('Finish signing into ChatGPT before setting up the Codex conversation.')
  if(result.phase==='attention')throw Error(result.message||'Codex setup failed. Review its existing session before retrying.')
  await pause();result=await request({action:'chatGPTRelayStatus',account})
 }
 throw Error('Codex setup is still pending. Its existing conversation will be resumed next time.')
}
