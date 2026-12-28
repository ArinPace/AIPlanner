import test from 'node:test'
import assert from 'node:assert/strict'
import {oauthFormPolicy} from './mcp-auth.js'
test('OAuth form allows its validated callback redirect without arbitrary destinations',()=>{
 const policy=oauthFormPolicy('https://chatgpt.com/connector_platform_oauth_redirect')
 assert.match(policy,/form-action 'self' https:\/\/chatgpt\.com;/)
 assert.match(policy,/default-src 'none'/);assert.match(policy,/frame-ancestors 'none'/)
 assert(!policy.includes('*'))
 assert.match(oauthFormPolicy('http://127.0.0.1:4317/callback'),/form-action 'self' http:\/\/127\.0\.0\.1:4317;/)
 for(const url of ['https://evil.example/callback','https://chatgpt.com.evil.example/callback','https://user:pass@chatgpt.com/callback'])assert.throws(()=>oauthFormPolicy(url))
})
