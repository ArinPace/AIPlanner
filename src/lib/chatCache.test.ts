import test from 'node:test'
import assert from 'node:assert/strict'
import {chatDisplayValue} from './chatCache.js'

test('old subscription display caches cannot restore connection badges',()=>{
 const saved={chat:{id:'main'},messages:[{content:'Saved reply'}],sites:{brightspace:{ready:true}},google:{connected:true},gmailAccounts:[{readVerified:true}]}
 const display=chatDisplayValue('subscription-main',saved)
 assert.deepEqual(display,{chat:saved.chat,messages:saved.messages})
 assert.equal(saved.sites.brightspace.ready,true)
 assert.equal(chatDisplayValue('agent-main',saved),saved)
})
