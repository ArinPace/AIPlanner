import test from 'node:test'
import assert from 'node:assert/strict'
import {canonicalWorkerOrigin} from './canonical-origin.mjs'
test('installed workers adopt only the canonical origin announced by their authenticated server',()=>{
 assert.equal(canonicalWorkerOrigin('https://retained-alias.example/','https://flowgetapp.vercel.app'),'https://flowgetapp.vercel.app/')
 assert.equal(canonicalWorkerOrigin('https://flowgetapp.vercel.app/',undefined),'https://flowgetapp.vercel.app/')
 assert.equal(canonicalWorkerOrigin('https://retained-alias.example/','https://attacker.example'),'https://retained-alias.example/')
 assert.throws(()=>canonicalWorkerOrigin('http://retained-alias.example/','https://flowgetapp.vercel.app'),/HTTPS/)
 assert.throws(()=>canonicalWorkerOrigin('https://user:password@retained-alias.example/','https://flowgetapp.vercel.app'),/HTTPS/)
})
