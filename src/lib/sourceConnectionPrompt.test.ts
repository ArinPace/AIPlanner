import test from 'node:test'
import assert from 'node:assert/strict'
import {sourceConnectionPrompt} from './sourceConnectionPrompt.js'
test('Gmail requests API identity and a verified read, retaining consent and mailbox modification boundaries',()=>{
 const prompt=sourceConnectionPrompt('gmail')
 assert.match(prompt,/connected Gmail MCP\/app tools/);assert.match(prompt,/Verify the exact mailbox identity/);assert.match(prompt,/read one message header/)
 assert.match(prompt,/setup alone does not authorize/);assert.match(prompt,/preserving every other source/)
 assert.match(prompt,/do not perform a test write/);assert(!prompt.startsWith('Open https://mail.google.com'))
})
test('other sources retain their secure browser connection flow',()=>{assert.match(sourceConnectionPrompt('brightspace'),/^Open https:\/\/brightspace.nyu.edu/);assert.match(sourceConnectionPrompt('brightspace'),/private secure sign-in form/);assert.match(sourceConnectionPrompt('brightspace'),/planner_source_report with source "brightspace", connectionKey "chat-browser"/)})

test('Teams and Discord request separate verified cloud-browser access',()=>{
 for(const [source,url] of [['teams','https://teams.cloud.microsoft/'],['discord','https://discord.com/channels/@me']] as const){
  const prompt=sourceConnectionPrompt(source);assert(prompt.startsWith('Open '+url));assert(prompt.includes('source "'+source+'"'));assert.match(prompt,/Do not use the separate VM Agent/)
 }
})
