import {chromium} from 'playwright'

// Discover with a bounded direct loopback request. Passing HTTP to Playwright
// repeats discovery through its HTTP/proxy stack and can stall independently.
export async function connectLocalBrowser(endpoint,{send=fetch,connect=(url,options)=>chromium.connectOverCDP(url,options),timeout=6000}={}) {
 const base=new URL(endpoint)
 if(base.protocol!=='http:'||base.hostname!=='127.0.0.1'||base.username||base.password)throw Error('Use the private browser loopback endpoint.')
 const response=await send(new URL('/json/version',base),{redirect:'error',signal:AbortSignal.timeout(timeout)})
 if(!response.ok)throw Error('Private browser discovery failed: HTTP '+response.status)
 const version=await response.json(),socket=new URL(version.webSocketDebuggerUrl)
 if(socket.protocol!=='ws:'||!['127.0.0.1','localhost','[::1]'].includes(socket.hostname)||socket.port!==base.port||socket.username||socket.password||!/^\/devtools\/browser\/[^/]+$/.test(socket.pathname)||socket.search||socket.hash)throw Error('Private browser returned an invalid debugger address.')
 socket.hostname=base.hostname
 // Several independent clients attach to the user's existing context. Avoid
 // repeatedly applying global download/focus/media overrides on each attach.
 return connect(socket.href,{timeout,noDefaults:true})
}
