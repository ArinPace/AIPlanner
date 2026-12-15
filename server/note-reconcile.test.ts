import test from 'node:test'
import assert from 'node:assert/strict'
import {saveAgentNote} from './note-reconcile.js'
const id='00000000-0000-4000-8000-000000000001',task='00000000-0000-4000-8000-000000000002'
const line=(text:string,checked=false)=>`- [${checked?'x':' '}] [item:${task}] ${text}`
const base={id,name:'Work',format:'note' as const,folderId:null,content:line('Original'),updatedAt:'2026-12-15T10:00:00Z'}
test('agent saves reconcile a user checkbox with agent text and commit before returning',async()=>{
 process.env.SUPABASE_URL='https://note-reconcile.test';process.env.SUPABASE_SERVICE_ROLE_KEY='test-only'
 const original=globalThis.fetch;let committed=false,historyReads=0
 const current={...base,content:line('Original',true)}
 globalThis.fetch=async(input,init)=>{
  const req=new Request(input,init),url=new URL(req.url)
  if(url.pathname==='/rest/v1/planner_files')return Response.json({revision:2,state:{folders:[],files:[current],documents:[]}})
  if(url.pathname==='/rest/v1/planner_note_history'){historyReads++;assert.equal(url.searchParams.get('files_revision'),'gt.1');return Response.json({before:base})}
  if(url.pathname==='/rest/v1/rpc/planner_save_file_item'){
   const args=await req.json() as {p_revision:number;p_item:typeof base};assert.equal(args.p_revision,2);assert.equal(args.p_item.content,line('Agent added details',true));committed=true;return Response.json({revision:3})
  }
  throw Error('Unexpected request '+url.pathname)
 }
 try{const result=await saveAgentNote('owner',id,1,{content:line('Agent added details')});assert(committed);assert.equal(result.revision,3);assert.equal(result.conflictsPreserved,0);assert.equal(historyReads,1)}finally{globalThis.fetch=original}
})
test('same-field edits preserve the currently saved user wording; revision races remerge instead of replaying',async()=>{
 const original=globalThis.fetch;let reads=0,writes=0
 globalThis.fetch=async(input,init)=>{
  const req=new Request(input,init),url=new URL(req.url)
  if(url.pathname==='/rest/v1/planner_files'){reads++;return Response.json({revision:reads+1,state:{folders:[],files:[{...base,content:line('User wording '+reads,true)}],documents:[]}})}
  if(url.pathname==='/rest/v1/planner_note_history')return Response.json({before:base})
  if(url.pathname==='/rest/v1/rpc/planner_save_file_item'){
   writes++;if(writes===1)return Response.json({code:'P0001',message:'Files changed'},{status:400})
   const args=await req.json() as {p_revision:number;p_item:typeof base};assert.equal(args.p_revision,3);assert(args.p_item.content.includes('User wording 2'));assert(!args.p_item.content.includes('Agent wording'));return Response.json({revision:4})
  }
  throw Error('Unexpected request '+url.pathname)
 }
 try{const result=await saveAgentNote('owner',id,1,{content:line('Agent wording')});assert.equal(reads,2);assert.equal(writes,2);assert.equal(result.conflictsPreserved,1)}finally{globalThis.fetch=original}
})
