import assert from 'node:assert/strict'
import {BROWSER_SIGNIN_BRIEF,BROWSER_SIGNIN_RULE,isSignInOnlyRequest} from '../worker/browser-signin-instructions.mjs'
assert(BROWSER_SIGNIN_BRIEF.length<BROWSER_SIGNIN_RULE.length/2)
assert(isSignInOnlyRequest('Ok try sign into Albert choose text message double check. 2343.'))
assert(isSignInOnlyRequest('Log in to Brightspace'))
assert(!isSignInOnlyRequest('Sign into Albert and enroll me in section 028'))
assert(!isSignInOnlyRequest('Create a weekly planner review'))
console.log('PASS: sign-in-only context is less than half the full sign-in rules and does not capture enrollment requests')
