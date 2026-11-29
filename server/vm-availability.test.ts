import test from 'node:test'
import assert from 'node:assert/strict'
import {vmAvailability} from './vm-availability.js'
const now=Date.parse('2026-11-29T01:00:00Z')
const base={hasHosts:true,workerOnline:false,wantsWake:true,powerState:'Running',powerUpdatedAt:'2026-11-28T19:42:00Z',controller:{heartbeat_at:'2026-11-28T19:42:00Z'}}
test('a queued message cannot keep a disconnected host starting forever',()=>{const state=vmAvailability(base,now);assert.equal(state.power,'offline');assert.equal(state.hostController?.online,false)})
test('an active worker remains usable even if its host controller is disconnected',()=>{assert.equal(vmAvailability({...base,workerOnline:true},now).power,'online')})
test('a fresh controller can wake an off guest and a fresh running report distinguishes worker failure',()=>{const controller={heartbeat_at:new Date(now-15000).toISOString()};assert.equal(vmAvailability({...base,controller,powerState:'Off'},now).power,'starting');assert.equal(vmAvailability({...base,controller,powerUpdatedAt:new Date(now-15000).toISOString()},now).power,'online')})
test('unpaired accounts still show preparing and old guests without a controller do not wake forever',()=>{assert.equal(vmAvailability({...base,hasHosts:false},now).power,'preparing');assert.equal(vmAvailability({...base,controller:null},now).power,'offline')})
