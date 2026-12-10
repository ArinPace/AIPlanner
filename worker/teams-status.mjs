import {teamsHosts} from './browser-sources.mjs'
// Personal Teams often renders its navigation as icon-only controls. Inspect
// application controls rather than words in messages or a work-only sidebar.
export async function teamsSignedInPage(page){
 let url
 try{url=new URL(page.url())}catch{return false}
 if(url.protocol!=='https:'||!teamsHosts.has(url.hostname)||/\/(?:login|signin|auth|saml)(?:\/|$)/i.test(url.pathname))return false
 const visible=locator=>locator.filter({visible:true}).count().then(n=>n>0).catch(()=>false)
 if(await visible(page.locator('input[type="password"], input[type="email"], [data-testid="account-picker"]')))return false
 const [composer,chat,search,account,chatList]=await Promise.all([
  visible(page.locator('[contenteditable="true"][role="textbox"], textarea[placeholder*="message" i], [contenteditable="true"][data-placeholder*="message" i], [contenteditable="true"][aria-label*="message" i]')),
  visible(page.getByRole('button',{name:/^chat(?:\s|$)/i})).then(async found=>found||await visible(page.getByRole('tab',{name:/^chat(?:\s|$)/i}))||await visible(page.getByRole('heading',{name:/^chat$/i}))),
  visible(page.getByRole('combobox',{name:/^search$/i})).then(async found=>found||await visible(page.getByRole('searchbox'))).then(async found=>found||await visible(page.locator('input[placeholder="Search"], [aria-label="Search"]'))),
  visible(page.locator('[data-tid="me-control-avatar-trigger"], [data-tid="me-control-trigger"], [aria-label*="account manager" i], [aria-label*="profile" i]')),
  visible(page.getByRole('tree',{name:/^chats$/i})),
 ])
 return chat&&(composer||search&&(account||chatList))
}

export function teamsLanding(href){
 try{const u=new URL(href);return u.protocol==='https:'&&teamsHosts.has(u.hostname)&&!u.port&&!u.username&&!u.password&&/^\/(?:v2\/?)?$/.test(u.pathname)?u.origin+u.pathname:null}catch{return null}
}
