import {browserDeadline} from './browser-recovery.mjs'
const watched=new WeakSet(),pending=new WeakMap(),sessions=new WeakMap()
export const PLANNER_BROWSER_TIMEZONE='America/New_York'
export async function applyBrowserTimezone(context,{pageTimeout=3000}={}){
 const apply=page=>{
  if(pending.has(page))return pending.get(page)
  const operation=(async()=>{
   if(page.isClosed())return
   for(let attempt=0;attempt<3;attempt++){
    try{if(await page.evaluate(()=>Intl.DateTimeFormat().resolvedOptions().timeZone)===PLANNER_BROWSER_TIMEZONE)return;break}
    catch(error){if(page.isClosed())return;if(attempt===2||!/Execution context was destroyed|Cannot find context|navigation/i.test(error.message||''))throw error;await page.waitForLoadState('domcontentloaded',{timeout:5000}).catch(()=>{})}
   }
   let session=sessions.get(page)
   if(!session){session=await context.newCDPSession(page);sessions.set(page,session);page.once('close',()=>{sessions.delete(page);void session.detach().catch(()=>{})})}
   await session.send('Emulation.setTimezoneOverride',{timezoneId:PLANNER_BROWSER_TIMEZONE})
  })().finally(()=>pending.delete(page))
  pending.set(page,operation);return operation
 }
 if(!watched.has(context)){watched.add(context);context.on('page',page=>{void apply(page).catch(()=>{})})}
 // A crashed/navigating saved tab must not make every source inaccessible.
 // Operations against that tab still report their own errors to the caller.
 await Promise.all(context.pages().map(async page=>{try{await browserDeadline(apply(page),pageTimeout)}catch{/* Best effort per tab, including renderer/CDP failures. */}}))
 return context
}
