import {useEffect} from 'react'
import {flowConnectRequest} from '../lib/api'
import {nativeRequest} from '../lib/platform'
declare global{interface Window{flowConnectPair?:(receiverId:string)=>Promise<{paired:boolean;receiverId:string}>}}
export function FlowConnectSync({username}:{username:string}){
 useEffect(()=>{
  if(!window.plannerNativeDesktop)return
  const pair=async(receiverId:string)=>{
   if(!/^[a-f0-9-]{36}$/i.test(receiverId))throw Error('Invalid destination machine.')
   const grant=await flowConnectRequest<{receiver:{id:string;label:string;fingerprint:string};transferToken:string;expiresAt:string}>({receiverId})
   await nativeRequest({action:'configureFlowConnectAgent',account:username,receiverId:grant.receiver.id,label:grant.receiver.label,fingerprint:grant.receiver.fingerprint,transferToken:grant.transferToken,expiresAt:grant.expiresAt})
   return {paired:true,receiverId:grant.receiver.id}
  }
  window.flowConnectPair=pair
  return()=>{if(window.flowConnectPair===pair)delete window.flowConnectPair}
 },[username])
 return null
}
