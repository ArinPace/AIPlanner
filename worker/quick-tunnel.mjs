// Resolve only the public tunnel origin. Never return tunnel logs or tokens.
export function quickTunnelOrigin(child,{timeout=45000}={}){
 return new Promise((resolve,reject)=>{
  let buffer='',settled=false
  const finish=(error,origin)=>{if(settled)return;settled=true;clearTimeout(timer);child.stderr.off('data',data);child.off('error',failed);child.off('exit',exited);error?reject(error):resolve(origin)}
  const data=chunk=>{buffer=(buffer+chunk).slice(-8000);const match=buffer.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com(?=\s|[|/]|$)/);if(match)finish(null,match[0])}
  const failed=()=>finish(new Error('The secure sign-in browser connection could not start. Please try again.'))
  const exited=()=>{
   const reason=/429|too many requests|rate.limit/i.test(buffer)?'The connection provider is rate-limiting new sign-in windows.':/certificate|x509|tls handshake/i.test(buffer)?'The connection provider could not establish a secure TLS connection.':/lookup|no such host|network is unreachable|connection refused|timeout|timed out/i.test(buffer)?'The connection provider could not be reached from the VM.':/failed to request quick tunnel|error unmarshaling|invalid character|unexpected status/i.test(buffer)?'The connection provider could not allocate a sign-in window.':'The secure sign-in browser connection stopped before it was ready.'
   finish(new Error(reason+' Please try again.'))
  }
  const timer=setTimeout(()=>finish(new Error('The secure sign-in browser connection timed out. Please try again.')),timeout)
  child.stderr.on('data',data);child.once('error',failed);child.once('exit',exited)
  if(child.exitCode!==null&&child.exitCode!==undefined)exited()
 })
}
