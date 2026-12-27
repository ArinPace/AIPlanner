import {ApiError,db} from './cloud.js'

export async function editQueuedMessage(username:string,id:string,chatId:string,message:string){
 const {data,error}=await db().from('planner_vm_jobs').update({message})
  .eq('username',username).eq('id',id).eq('chat_id',chatId).eq('kind','chat').eq('status','waiting').select('id').maybeSingle()
 if(error)throw new ApiError(503,'Could not edit this queued message. Please retry.')
 if(!data)throw new ApiError(409,'This message has already started or changed. Refresh the chat.')
 return {ok:true,id:data.id}
}

export async function returnQueuedMessage(username:string,id:string,chatId:string){
 // Claim only a waiting message: a worker may have started it since it was rendered.
 const {data,error}=await db().from('planner_vm_jobs').update({status:'cancelled',finished_at:new Date().toISOString(),result:{returnedToDraft:true}})
  .eq('username',username).eq('id',id).eq('chat_id',chatId).eq('kind','chat').eq('status','waiting')
  .select('message,attachment_payload,chat_id').maybeSingle()
 if(error)throw new ApiError(503,'Could not return this message to your draft. Please retry.')
 if(!data)throw new ApiError(409,'This message has already started or changed. Refresh the chat.')
 return {chatId:data.chat_id,message:data.message,attachments:data.attachment_payload||[]}
}
