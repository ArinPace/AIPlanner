export function connectionProgress(status: string | undefined, power: string, cold: boolean, seconds: number) {
  const stage = status === 'running' ? 'Opening your secure sign-in browser'
    : power !== 'online' ? 'Starting your private computer'
    : status === 'queued' ? 'Waiting for your private browser'
    : 'Requesting your connection'
  const estimate = cold ? 'Usually 1–3 minutes when your computer is asleep.' : 'Usually 15–60 seconds when your computer is online.'
  const elapsed = seconds < 60 ? `${seconds}s elapsed` : `${Math.floor(seconds / 60)}m ${seconds % 60}s elapsed`
  const detail = seconds > (cold ? 180 : 60)
    ? 'Taking longer than usual. Your request is still pending; you do not need to click Connect again.'
    : 'This tab will open your sign-in page automatically when it is ready. Recordings are off.'
  // Estimated startup progress. Never claim completion before the viewer is ready.
  const percent = Math.min(95, Math.max(status === 'running' ? 55 : 5, Math.floor(5 + 85 * (1 - Math.exp(-seconds / (cold ? 75 : 20))))))
  return { stage, estimate, elapsed, detail, percent }
}

// Static markup only. Labels and progress are inserted with textContent.
export const connectionLoadingPage = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>Preparing your secure sign-in</title><style>
body{margin:0;background:#f7f8fa;color:#202124;font:16px/1.6 system-ui,sans-serif;display:grid;min-height:100vh;place-items:center}main{box-sizing:border-box;width:min(480px,calc(100% - 32px));padding:32px;background:white;border:1px solid #e5e7eb;border-radius:20px;box-shadow:0 10px 45px #00000008}h1{font-size:22px;margin:16px 0 8px}p{color:#626873;margin:10px 0}small{display:block;color:#777}#elapsed{font-variant-numeric:tabular-nums}.spinner{width:26px;height:26px;border:3px solid #e8e8e8;border-top-color:#333;border-radius:50%;animation:spin 1s linear infinite}@keyframes spin{to{transform:rotate(360deg)}}@media(prefers-reduced-motion:reduce){.spinner{animation:none}}
progress{width:100%;height:12px;accent-color:#333}#connection-percent{display:block;text-align:right;color:#444;font-size:13px}
</style></head><body><main><h1 id="connection-title">Preparing your connection</h1><p id="connection-stage" role="status">Requesting your connection</p><progress id="connection-bar" max="100" value="5" aria-label="Estimated connection progress"></progress><span id="connection-percent">5% · estimated</span><p id="connection-estimate"></p><small id="connection-elapsed">0s elapsed</small><p id="connection-detail">Your sign-in page will open here automatically. Recordings are off.</p></main></body></html>`

export function showConnectionFailure(doc:Document,label:string,message:string,retry?:()=>void){
 doc.open();doc.write(connectionLoadingPage);doc.close()
 doc.getElementById('connection-title')!.textContent=`Couldn’t connect ${label}`
 doc.getElementById('connection-stage')!.textContent='The secure sign-in browser could not open.'
 doc.getElementById('connection-detail')!.textContent=message
 for(const id of ['connection-bar','connection-percent','connection-estimate','connection-elapsed'])doc.getElementById(id)?.remove()
 if(retry){const button=doc.createElement('button');button.type='button';button.textContent='Try again';button.style.cssText='border:0;border-radius:999px;background:#202124;color:white;padding:10px 20px;font:inherit;cursor:pointer';button.onclick=retry;doc.querySelector('main')!.append(button)}
}
