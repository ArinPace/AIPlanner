import test from 'node:test'
import assert from 'node:assert/strict'
import {safeBrowserDiagnostic} from './browser-diagnostic.js'
test('browser diagnostics retain bounded checks and discard undeclared private fields',()=>{
 const value={source:'brightspace',ok:true,milliseconds:2000,checks:[{step:'authenticated-page-read',ok:true,host:'brightspace.nyu.edu',bodyCharacters:100,cookie:'secret'}],secret:'ignored'}
 assert.deepEqual(safeBrowserDiagnostic(value),{source:'brightspace',ok:true,milliseconds:2000,checks:[{step:'authenticated-page-read',ok:true,host:'brightspace.nyu.edu',bodyCharacters:100}]})
 assert.equal(safeBrowserDiagnostic({...value,source:'other'}),null)
 assert.equal(safeBrowserDiagnostic({...value,error:'x'.repeat(501)}),null)
})
test('network traces retain connection metadata and discard authentication URLs and document contents',()=>{
 const value={source:'brightspace',ok:false,milliseconds:5000,checks:[],network:[{kind:'redirect',host:'shibboleth.nyu.edu',url:'https://shibboleth.nyu.edu/?SAMLRequest=private',cookie:'private'}],rawDocument:{host:'shibboleth.nyu.edu',readyState:'loading',bodyCharacters:12,hasCourses:false,needsLogin:true,text:'private document',password:'private'}}
 const safe=safeBrowserDiagnostic(value)!
 assert.deepEqual(safe.network,[{kind:'redirect',host:'shibboleth.nyu.edu'}])
 assert(!JSON.stringify(safe).includes('private'))
})
