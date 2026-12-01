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

// ZIP with stored entries: no external process, execution sandbox or dependency.
const crcTable=Uint32Array.from({length:256},(_,value)=>{for(let bit=0;bit<8;bit++)value=value&1?0xedb88320^(value>>>1):value>>>1;return value>>>0})
function crc32(bytes){let value=0xffffffff;for(const byte of bytes)value=crcTable[(value^byte)&255]^(value>>>8);return (value^0xffffffff)>>>0}
export function screenshotZip(files){
 const chunks=[],index=[];let offset=0,total=0
 for(const [i,file] of files.entries()){
  const name=Buffer.from(String(i+1).padStart(3,'0')+'-'+path.basename(file.name)),bytes=file.bytes,crc=crc32(bytes)
  total+=30+name.length+bytes.length+46+name.length;if(total+22>MAX)throw Error('Screenshot pack exceeds 25 MB. Save smaller packs or individual PNGs.')
  const header=Buffer.alloc(30);header.writeUInt32LE(0x04034b50);header.writeUInt16LE(20,4);header.writeUInt16LE(0x800,6);header.writeUInt16LE(0x21,12);header.writeUInt32LE(crc,14);header.writeUInt32LE(bytes.length,18);header.writeUInt32LE(bytes.length,22);header.writeUInt16LE(name.length,26)
  const central=Buffer.alloc(46);central.writeUInt32LE(0x02014b50);central.writeUInt16LE(20,4);central.writeUInt16LE(20,6);central.writeUInt16LE(0x800,8);central.writeUInt16LE(0x21,14);central.writeUInt32LE(crc,16);central.writeUInt32LE(bytes.length,20);central.writeUInt32LE(bytes.length,24);central.writeUInt16LE(name.length,28);central.writeUInt32LE(offset,42)
  chunks.push(header,name,bytes);index.push(central,name);offset+=header.length+name.length+bytes.length
 }
 const end=Buffer.alloc(22),directory=Buffer.concat(index);end.writeUInt32LE(0x06054b50);end.writeUInt16LE(files.length,8);end.writeUInt16LE(files.length,10);end.writeUInt32LE(directory.length,12);end.writeUInt32LE(offset,16)
 return Buffer.concat([...chunks,directory,end])
}
export async function saveScreenshotPack(workspace,args,options){
 if(!args.localFiles.length||args.localFiles.length>50)throw Error('Choose between 1 and 50 captured images.')
 const files=[];let total=0
 for(const localFile of args.localFiles){
  if(!/\.(png|jpe?g|webp)$/i.test(localFile))throw Error('Screenshot packs accept PNG, JPEG and WebP images.')
  const file=await workspaceFile(path.join(workspace,'browser-screenshots'),localFile.replace(/^browser-screenshots[\\/]/,'')),info=await stat(file)
  total+=info.size;if(!info.isFile()||!info.size||total>MAX)throw Error('Choose nonempty screenshots totaling less than 25 MB.')
  files.push({name:path.basename(file),bytes:await readFile(file)})
 }
 const bytes=screenshotZip(files),directory=path.join(workspace,'browser-screenshots');await mkdir(directory,{recursive:true,mode:0o700})
 const localFile='browser-screenshots/'+randomUUID()+'.zip';await writeFile(path.join(workspace,localFile),bytes,{mode:0o600})
 return saveBrowserArtifact(workspace,{localFile,name:(args.name||'Screenshots').replace(/\.zip$/i,'')+'.zip',folderId:args.folderId},options)
}
