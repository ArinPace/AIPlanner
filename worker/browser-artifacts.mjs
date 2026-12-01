import {mkdir,writeFile,readFile,stat} from 'node:fs/promises'
import {randomUUID} from 'node:crypto'
import path from 'node:path'
import {workspaceFile} from './browser-control.mjs'
const MAX=25*1024*1024
export async function persistCapture(workspace,bytes){
 const directory=path.join(workspace,'browser-screenshots');await mkdir(directory,{recursive:true,mode:0o700})
 const name='capture-'+randomUUID()+'.png';await writeFile(path.join(directory,name),bytes,{mode:0o600})
 return {localFile:'browser-screenshots/'+name,name,mime:'image/png',size:bytes.length}
}
export async function artifactWorkerCall(action,input,request=fetch){
 const response=await request(new URL('/api/agent/vm/worker/file-upload/'+action,process.env.PLANNER_ORIGIN),{method:'POST',headers:{Authorization:'Bearer '+process.env.PLANNER_WORKER_TOKEN,'Content-Type':'application/json','X-Planner-Job':process.env.PLANNER_JOB_ID||'','X-Planner-Lease':process.env.PLANNER_JOB_LEASE||''},body:JSON.stringify(input),signal:AbortSignal.timeout(30000)})
 if(!response.ok)throw Error('Files save failed ('+response.status+'). The local capture is retained; do not claim it was saved to Files.')
 return response.json()
}
export async function saveBrowserArtifact(workspace,args,{workerCall=artifactWorkerCall,upload=fetch}={}){
 const file=await workspaceFile(workspace,args.localFile),info=await stat(file)
 if(!info.isFile()||!info.size||info.size>MAX)throw Error('Choose a nonempty file up to 25 MB.')
 const bytes=await readFile(file);if(bytes.length>MAX)throw Error('File exceeds 25 MB.')
 const name=path.basename(args.name||file),ext=path.extname(name).toLowerCase()
 const mime={'.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.gif':'image/gif','.zip':'application/zip','.pdf':'application/pdf'}[ext]||'application/octet-stream'
 const ticket=await workerCall('start',{name,mime,size:bytes.length})
 if(new URL(ticket.uploadUrl).protocol!=='https:')throw Error('Invalid storage destination.')
 const response=await upload(ticket.uploadUrl,{method:'PUT',headers:{'Content-Type':mime},body:bytes,signal:AbortSignal.timeout(60000)})
 if(!response.ok)throw Error('Upload failed; the local file is retained.')
 const saved=await workerCall('finish',{id:ticket.id,folderId:args.folderId})
 if(!saved.saved||saved.document?.chatFileId!==ticket.id)throw Error('File was not registered. Do not claim it was saved.')
 return {...saved,link:'['+name.replace(/[\\\[\]\r\n]/g,'_')+'](#planner-chat-file/'+ticket.id+')'}
}
