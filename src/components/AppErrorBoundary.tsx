import {Component,type ErrorInfo,type ReactNode} from 'react'

const RETRY_KEY='flow-asset-recovery-at'
const RETRY_WINDOW=60_000

/** A stale deployment can leave an open tab requesting an expired asset. */
function retryAssetFailure(error:Error){
 if(!/ChunkLoadError|Loading (?:CSS )?chunk .+ failed|Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module/i.test(`${error.name}: ${error.message}`))return false
 try {
  const previous=Number(sessionStorage.getItem(RETRY_KEY)||0)
  if(Date.now()-previous<RETRY_WINDOW)return false
  sessionStorage.setItem(RETRY_KEY,String(Date.now()))
  return true
 } catch {return false}
}

export class AppErrorBoundary extends Component<{children:ReactNode},{failed:boolean}> {
 state={failed:false}
 static getDerivedStateFromError(){return {failed:true}}
 componentDidCatch(error:Error,info:ErrorInfo){
  console.error('Planner render failed',error,info.componentStack)
  if(retryAssetFailure(error))window.location.reload()
 }
 render(){
  if(this.state.failed)return <main className="flow-loading flow-recovery" aria-label="Planner recovery"><div className="flow-loading-art" aria-hidden="true"><img src="/flow-loading-poster.webp" alt=""/></div><button className="flow-recovery-button" onClick={()=>window.location.reload()}>Reload Planner</button><p role="alert">Your saved calendar and files are still in your account.</p></main>
  return this.props.children
 }
}
