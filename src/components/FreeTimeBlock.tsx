import type {Occurrence} from '../types'
export function freeDuration(item:Occurrence){
 const minutes=Math.max(0,Math.round((+item.end-+item.start)/60000)),hours=Math.floor(minutes/60),rest=minutes%60
 return (hours?hours+'h':'')+(rest?rest+'m':'')||'0m'
}
export function FreeTimeContents({item}:{item:Occurrence}){
 return <>{+item.end-+item.start>=30*60000&&<span className="free-gap-duration">{freeDuration(item)}</span>}<span className="free-gap-plus" aria-hidden="true">+</span></>
}
export function FreeTimeBlock({item,onClick}:{item:Occurrence;onClick:()=>void}){
 return <button type="button" className="free-time-block" aria-label={'Create event in '+freeDuration(item)+' free block'} onClick={onClick}><FreeTimeContents item={item}/></button>
}
