import test from 'node:test'
import assert from 'node:assert/strict'
import {taskLengthMinutes} from './checklistSortMode'
test('task length uses explicit effort before linked minutes and puts unknown length last',()=>{
 assert.equal(taskLengthMinutes('Read — 30m / 60m',120),30)
 assert.equal(taskLengthMinutes('Practice for 1h30m'),90)
 assert.equal(taskLengthMinutes('Study — 2 hours 15 minutes'),135)
 assert.equal(taskLengthMinutes('Book appointment',20),20)
 assert.equal(taskLengthMinutes('Unknown duration'),Infinity)
 assert.equal(taskLengthMinutes('Completed — 0m',30),0)
})
