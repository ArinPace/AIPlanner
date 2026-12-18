import fs from 'node:fs'
import assert from 'node:assert/strict'
const source=fs.readFileSync('src/components/SubscriptionChatView.tsx','utf8')
const block=source.slice(source.indexOf('   const current=workspaceRef.current,last='),source.indexOf('\n  }catch{if(!stopped)'))
const run=new Function('workspaceRef','state','needsDuoApproval','sendLock','document','automaticSignIn','automaticSignInRetryAt','nativeRequest','username','setError',`return (async()=>{${block}})()`)
const automaticSignIn={current:null},automaticSignInRetryAt={current:0}
const workspaceRef={current:{chat:{id:'chat',provider_url:null},messages:[{role:'assistant',content:'Opening Brightspace',id:'reply'}]}}
let calls=0,fail=true,error=''
const nativeRequest=async()=>{calls++;if(fail)throw Error('Temporary presentation failure')}
const args=[workspaceRef,{interaction:true},()=>false,{current:false},{querySelector:()=>({role:'dialog'})},automaticSignIn,automaticSignInRetryAt,nativeRequest,'account',value=>error=value]
await run(...args)
assert.equal(calls,1,'Planner chat dialog must not block native approval')
assert.equal(automaticSignIn.current,null,'Failed presentation must not be marked shown')
assert.match(error,/presentation failure/)
await run(...args);assert.equal(calls,1,'Failed presentation retry is throttled')
automaticSignInRetryAt.current=0;fail=false
await run(...args);assert.equal(calls,2);assert.equal(automaticSignIn.current,'chat:reply')
await run(...args);assert.equal(calls,2,'Presented approval is not repeatedly reopened')
const active=source.slice(source.indexOf("    setInteraction(result.phase==='interaction')"),source.indexOf("    if(result.phase==='completed')",source.indexOf("    setInteraction(result.phase==='interaction')")))
assert(active.indexOf("await nativeRequest({action:'chatGPTSiteSignIn'")<active.indexOf('signInShown=true'),'Running request only marks approval shown after successful presentation')
assert.match(active,/Date.now\(\)>=nextSignInAt/)
console.log('PASS approval opens over Planner chat, presentation failures retry with cooldown, successful sheets do not reopen')
