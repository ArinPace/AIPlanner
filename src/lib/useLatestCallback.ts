import {useCallback,useLayoutEffect,useRef} from 'react'

/** Stable event identity, with behavior from the latest committed render. */
export function useLatestCallback<Args extends unknown[],Result>(callback:(...args:Args)=>Result){
 const ref=useRef(callback)
 useLayoutEffect(()=>{ref.current=callback},[callback])
 return useCallback((...args:Args)=>ref.current(...args),[])
}
