import {test} from 'node:test'
import assert from 'node:assert/strict'
import {providerError} from './provider-error.mjs'
test('provider errors are actionable without disclosing payloads',()=>{
 for(const [message,expected] of [['refresh_token expired','authorization'],['usage_limit_reached','usage limit'],['model_not_found','model is unavailable'],['stream disconnected','connection failed'],['unknown','could not complete']]){
 const result=providerError({message,headers:{Authorization:'secret-header'}})
 assert.ok(result.includes(expected));assert.ok(!result.includes('secret-header'))
 }
})
