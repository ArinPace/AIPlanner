import test from 'node:test'
import assert from 'node:assert/strict'
import {readChatSites,chatSourceArguments} from './chat-site-connections.js'
import {CHAT_CONNECTION_SIGNAL} from './subscription-tools.js'

test('Chat browser signals are isolated from VM reports and preserve document-specific failures',()=>{
 assert.deepEqual(chatSourceArguments('planner_source_report',{source:'albert',connectionKey:'browser',error:null}),{source:'albert',connectionKey:'chat-browser',error:null})
 assert.equal(chatSourceArguments('planner_source_report',{connectionKey:'browser:pdf'}).connectionKey,'chat-browser:browser:pdf')
 assert.equal(chatSourceArguments('planner_source_report',{connectionKey:'chat-browser'}).connectionKey,'chat-browser')
 const args={connectionKey:'browser'};assert.equal(chatSourceArguments('another_tool',args),args)
 assert.match(CHAT_CONNECTION_SIGNAL,/immediately call planner_source_report/)
 assert.match(CHAT_CONNECTION_SIGNAL,/error:null/)
 assert.match(CHAT_CONNECTION_SIGNAL,/confirmed failed sign-in/)
})
test('connected-site state uses only owner-scoped Chat signals, including disconnects',async()=>{
 const original=globalThis.fetch,keys=['SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY','SUPABASE_SECRET_KEY'],saved=Object.fromEntries(keys.map(k=>[k,process.env[k]]))
 process.env.SUPABASE_URL='https://chat-sites.test';process.env.SUPABASE_SERVICE_ROLE_KEY='service';delete process.env.SUPABASE_SECRET_KEY
 globalThis.fetch=async(input,init)=>{const url=new URL(new Request(input,init).url);assert.equal(url.searchParams.get('username'),'eq.owner');assert.equal(url.searchParams.get('connection_key'),'eq.chat-browser');return Response.json([{source:'albert',error:null,checked_at:'2026-12-01T00:00:00Z'},{source:'brightspace',error:'Session expired',checked_at:'2026-12-01T00:01:00Z'}])}
 try{const sites=await readChatSites('owner');assert.equal(sites.albert.ready,true);assert.equal(sites.brightspace.ready,false);assert.equal(sites.whatsapp,undefined)}
 finally{globalThis.fetch=original;for(const key of keys){if(saved[key]===undefined)delete process.env[key];else process.env[key]=saved[key]}}
})
