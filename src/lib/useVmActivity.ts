import { useEffect } from 'react'
import { agentAction } from './agent'

// Visible tabs renew a ten-minute lease. Hidden/closed tabs stop renewing it;
// the server independently keeps queued, running and scheduled work awake.
export function useVmActivity(username: string,enabled=true) {
  useEffect(() => {
    if(!enabled)return
    let lastSent = 0
    function report() {
      if (document.visibilityState !== 'visible' || Date.now() - lastSent < 60000) return
      lastSent = Date.now()
      void agentAction('vm/activity',{scope:'site'}).catch(() => { lastSent=0 })
    }
    report()
    const timer=window.setInterval(report,60000)
    document.addEventListener('visibilitychange',report)
    window.addEventListener('pageshow',report)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange',report)
      window.removeEventListener('pageshow',report)
    }
  }, [username,enabled])
}
