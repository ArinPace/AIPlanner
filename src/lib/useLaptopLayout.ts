import {useEffect,useState} from 'react'
import {usesPhoneLayout} from './platform'
const query='(min-width:700px) and (any-hover:hover) and (any-pointer:fine)'
export function useLaptopLayout(){
 const read=()=>!usesPhoneLayout()&&Boolean(window.plannerNativeDesktop||matchMedia(query).matches)
 const [laptop,setLaptop]=useState(read)
 useEffect(()=>{const media=matchMedia(query),update=()=>setLaptop(read());media.addEventListener('change',update);return()=>media.removeEventListener('change',update)},[])
 return laptop
}
