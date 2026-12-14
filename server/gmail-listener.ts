import {ApiError,db} from './cloud.js'
import {storage} from './mcp-auth.js'
import {googleCalendarSession,googleCalendarStatus} from './agent.js'
import {googleMailFailure} from './google-mail.js'
const base='https://gmail.googleapis.com/gmail/v1/users/me/'
type MailChange={historyId:string;messageIds:string[];baseline?:boolean;resynced?:boolean}
const historyId=(value:unknown)=>{if(typeof value!=='string'||!/^\d+$/.test(value))throw new ApiError(502,'Gmail returned an invalid history checkpoint.');return value}
export async function gmailChanges(token:string,cursor:{history_id:string|null;updated_at:string;checkpoint_at?:string;recent_ids?:string[]},send:typeof fetch=fetch):Promise<MailChange>{
 const get=async(path:string)=>{const response=await send(base+path,{headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(12000)});if(!response.ok){if(response.status===404&&path.startsWith('history?'))return null;throw await googleMailFailure(response)}return response.json() as Promise<any>}
 if(!cursor.history_id){const profile=await get('profile');return {historyId:historyId(profile.historyId),messageIds:[],baseline:true}}
 let pageToken:string|undefined,checkpoint=cursor.history_id;const ids=new Set<string>(),seen=new Set(cursor.recent_ids||[])
 for(let page=0;page<20;page++){
  const params=new URLSearchParams({startHistoryId:cursor.history_id,historyTypes:'messageAdded',maxResults:'500',...(pageToken?{pageToken}:{})})
  const data=await get('history?'+params)
  if(data===null)return recoverExpiredCursor()
  checkpoint=historyId(data.historyId)
  for(const record of data.history||[])for(const added of record.messagesAdded||[]){const message=added.message,labels=message?.labelIds||[];if(typeof message?.id==='string'&&!seen.has(message.id)&&!labels.includes('DRAFT')&&!labels.includes('SPAM')&&!labels.includes('TRASH')&&(!labels.includes('SENT')||labels.includes('INBOX')))ids.add(message.id)}
  pageToken=data.nextPageToken
  if(!pageToken)return {historyId:checkpoint,messageIds:[...ids]}
 }
 throw new ApiError(503,'Gmail history pagination is incomplete; the checkpoint was retained for retry.')
 async function recoverExpiredCursor():Promise<MailChange>{
  // Snapshot before listing: arrivals during recovery are replayed on the next
  // history request instead of falling into a checkpoint race.
  const profile=await get('profile'),checkpoint=historyId(profile.historyId),ids=new Set<string>()
  const after=Math.max(0,Math.floor(Date.parse(cursor.checkpoint_at||cursor.updated_at)/1000)-1)
  if(!Number.isFinite(after))throw new ApiError(503,'Gmail recovery checkpoint has no valid date.')
  let pageToken:string|undefined
  for(let page=0;page<20;page++){
   const data=await get('messages?'+new URLSearchParams({q:'after:'+after+' -in:sent -in:drafts -in:spam -in:trash',maxResults:'500',...(pageToken?{pageToken}:{})}))
   for(const message of data.messages||[])if(typeof message.id==='string'&&!seen.has(message.id))ids.add(message.id)
   pageToken=data.nextPageToken
   if(!pageToken)return {historyId:checkpoint,messageIds:[...ids],resynced:true}
  }
  throw new ApiError(503,'Gmail recovery pagination is incomplete; retry without advancing the checkpoint.')
 }
}
export async function checkGmailAccount(username:string,accountId:string){
 const claim=storage(await db().rpc('planner_claim_gmail_check',{p_username:username,p_account:accountId}))
 if(!claim)return {skipped:true}
 try{
  const settings=storage(await db().from('planner_vm_settings').select('sources').eq('username',username).maybeSingle())
  if(!settings?.sources?.includes('gmail'))throw new ApiError(403,'Enable Gmail in Add sites to receive new-email reviews.')
  const status=await googleCalendarStatus(username),account=status.accounts.find(value=>value.id===accountId)
  if(!account?.readEnabled||!account.canReadMail)throw new ApiError(403,'Connect this account with read-only email access and enable it as a source.')
  const session=await googleCalendarSession(username,accountId)
  const result=await gmailChanges(session.tokens.access_token,claim)
  storage(await db().rpc('planner_finish_gmail_check',{p_username:username,p_account:accountId,p_lease:claim.lease,p_history_id:result.historyId,p_message_ids:result.messageIds,p_error:null}))
  return {accountId,newMessages:result.messageIds.length,baseline:result.baseline===true,resynced:result.resynced===true}
 }catch(error){const message=error instanceof Error?error.message.replace('Reconnect this Google account to renew Calendar access.','Reconnect this Google account in Add sites > Connect email + calendar to renew email access.'):'Email listener failed.';storage(await db().rpc('planner_finish_gmail_check',{p_username:username,p_account:accountId,p_lease:claim.lease,p_history_id:claim.history_id,p_message_ids:[],p_error:message}));return {accountId,error:message}}
}
export async function checkEnabledGmail(username?:string){
 const query=db().from('planner_review_triggers').select('username').eq('gmail',true).limit(20)
 const enabled=storage(await (username?query.eq('username',username):query)),results=[]
 const deadline=Date.now()+45000
 for(const owner of enabled){
  const accounts=storage(await db().from('planner_google_accounts').select('id').eq('username',owner.username).eq('read_enabled',true).limit(10))
  for(const account of accounts){if(Date.now()>deadline)return results;results.push(await checkGmailAccount(owner.username,account.id))}
 }
 return results
}
