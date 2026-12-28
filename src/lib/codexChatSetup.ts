const conversationUrl=(value:unknown):value is string=>typeof value==='string'&&/^https:\/\/chatgpt\.com\/(?:(?:g\/[A-Za-z0-9_-]+\/)?c\/[A-Za-z0-9_-]+|local\/[a-f0-9-]{36})$/i.test(value)
type SetupState={turnId:string;url?:string}
type Status={phase?:string;url?:string;message?:string;needsLogin?:boolean;interaction?:boolean}
export async function prepareCodexChat(options:{account:string;chatId:string;title:string;mode?:'chatgpt'|'codex-cloud';url?:string|null;pending:SetupState|null;request:(message:Record<string,unknown>)=>Promise<Status>;savePending:(state:SetupState|null)=>void;bind:(url:string)=>Promise<void>;active:()=>boolean;pause?:()=>Promise<void>}){
 const {account,chatId,request,savePending,bind,active}=options
 if(options.url&&!options.pending){if(!conversationUrl(options.url))throw Error('This chat is not linked to ChatGPT.');return options.url}
 const pending=options.pending||{turnId:crypto.randomUUID()}
 let result:Status
 if(options.pending){result=await request({action:'chatGPTRelayResume',account,chatId,turnId:pending.turnId,url:pending.url||options.url})}
 else{
  result=await request({action:'chatGPTRelaySend',mode:options.mode||'chatgpt',account,chatId,turnId:pending.turnId,title:options.title,direct:true,text:options.title,context:'',work:options.mode==='codex-cloud'})
  savePending(pending)
 }
 let bound:string|undefined
 const pause=options.pause||(()=>new Promise<void>(resolve=>setTimeout(resolve,500)))
 for(let attempt=0;attempt<360;attempt++){
  if(!active())throw Error('ChatGPT setup paused. Its existing conversation will be resumed next time.')
  if(conversationUrl(result.url)&&result.url!==bound){bound=result.url;savePending({...pending,url:bound});await bind(bound)}
  if(result.phase==='completed'){
   if(!bound)throw Error('ChatGPT setup finished without a saved conversation URL. No replacement chat was created.')
   savePending(null);return bound
  }
  if(result.needsLogin||result.interaction)throw Error('Finish signing into ChatGPT before setting up the ChatGPT conversation.')
  if(result.phase==='attention')throw Error(result.message||'ChatGPT setup failed. Review its existing session before retrying.')
  await pause();result=await request({action:'chatGPTRelayStatus',account})
 }
 throw Error('ChatGPT setup is still pending. Its existing conversation will be resumed next time.')
}
