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
