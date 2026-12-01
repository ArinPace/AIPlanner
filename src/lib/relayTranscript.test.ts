import test from 'node:test'
import assert from 'node:assert/strict'
import {relayTranscript} from './relayTranscript.js'
test('commentary streams in place and survives final replies and tool rounds without exposing tools',()=>{
 const update=relayTranscript()
 assert.equal(update([{id:'a',text:'Checking'}],'Checking',0),'Checking')
 assert.equal(update([{id:'a',text:'Checking Albert.'},{id:'b',text:'Reading courses.'}],'Reading courses.',0),'Checking Albert.\n\nReading courses.')
 assert.equal(update([{id:'b',text:'Reading courses.'},{id:'c',text:'PLANNER_TOOL_REQUEST\n{}\nEND_PLANNER_TOOL_REQUEST'}],'',0),'Checking Albert.\n\nReading courses.')
 assert.equal(update([{id:'d',text:'Saved.'}],'Saved.',1),'Checking Albert.\n\nReading courses.\n\nSaved.')
 assert.equal(update([{id:'d',text:'Saved.'}],'Saved.',1),'Checking Albert.\n\nReading courses.\n\nSaved.')
})

test('restoring a full intermediate transcript does not duplicate the provider messages',()=>{const update=relayTranscript('Checking.\n\nReading.');assert.equal(update([{id:'a',text:'Checking.'},{id:'b',text:'Reading.'},{id:'c',text:'Done.'}],'Done.',0),'Checking.\n\nReading.\n\nDone.')})

test('streamed tool-marker prefixes stay private and never survive as stale PL fragments',()=>{
 const update=relayTranscript()
 for(const text of ['P','PL','PLAN','PLANNER_TOOL_REQUEST','PLANNER_TOOL_REQUEST\n{"calls":[] }'])assert.equal(update([{id:'tool',text}],text,0,true),'')
 assert.equal(update([{id:'tool',text:'PLANNER_TOOL_REQUEST\n{}\nEND_PLANNER_TOOL_REQUEST'}],'',0,false),'')
 assert.equal(update([{id:'final',text:'Please check your inbox.'}],'',1,false),'Please check your inbox.')
 assert.equal(relayTranscript()([{id:'final',text:'PL'}],'PL',0,false),'PL','A legitimate final answer is not mistaken for a streaming marker')
 const stale=relayTranscript();stale([{id:'tool',text:'PL'}],'',0,false);assert.equal(stale([{id:'tool',text:'PLANNER_TOOL_REQUEST\n{}\nEND_PLANNER_TOOL_REQUEST'}],'',0,false),'','A later private tool block removes its earlier visible fragment')
})

test('tool-only replies from older clients retain genuine earlier progress',()=>{const update=relayTranscript();update(undefined,'Albert opened an existing session.',0,true);assert.equal(update(undefined,'PLANNER_TOOL_REQUEST\n{}\nEND_PLANNER_TOOL_REQUEST',0,false),'Albert opened an existing session.')})
