import {Component,createRef,type ReactNode,type RefObject} from 'react'
import {consumeDayReserve,DAY_SCROLL_RESERVE} from '../lib/dayScrollReserve'

type Props={scrollRef:RefObject<HTMLDivElement|null>;navigationKey:string;rangeKey:string;children:ReactNode;className:string}
type Snapshot={element:HTMLElement;top:number;prepend:boolean;height:number}|null

/** Fill reserved space instead of changing scrollTop during native momentum. */
export class DayScrollAnchor extends Component<Props,object,Snapshot>{
 private before=createRef<HTMLDivElement>()
 private after=createRef<HTMLDivElement>()
 getSnapshotBeforeUpdate(previous:Props):Snapshot{
  if(previous.navigationKey!==this.props.navigationKey||previous.rangeKey===this.props.rangeKey)return null
  const scroll=this.props.scrollRef.current
  if(!scroll)return null
  const top=scroll.getBoundingClientRect().top
  const sections=Array.from(scroll.querySelectorAll<HTMLElement>('[data-calendar-day]'))
  const element=sections.find(section=>section.getBoundingClientRect().bottom>top)||sections.at(-1)
  return element?{element,top:element.getBoundingClientRect().top,prepend:previous.rangeKey.split('/')[0]!==this.props.rangeKey.split('/')[0],height:(sections.at(-1)?.getBoundingClientRect().bottom||0)-(sections[0]?.getBoundingClientRect().top||0)}:null
 }
 componentDidUpdate(previous:Props,_state:object,snapshot:Snapshot){
  const scroll=this.props.scrollRef.current
  if(previous.navigationKey!==this.props.navigationKey){
   if(this.before.current)this.before.current.style.height=DAY_SCROLL_RESERVE+'px'
   if(this.after.current)this.after.current.style.height=DAY_SCROLL_RESERVE+'px'
   return
  }
  if(!scroll||!snapshot?.element.isConnected)return
  if(snapshot.prepend)consumeDayReserve(scroll,'before',snapshot.element.getBoundingClientRect().top-snapshot.top)
  else{
   const sections=scroll.querySelectorAll<HTMLElement>('[data-calendar-day]')
   const height=(sections[sections.length-1]?.getBoundingClientRect().bottom||0)-(sections[0]?.getBoundingClientRect().top||0)
   consumeDayReserve(scroll,'after',height-snapshot.height)
  }
 }
 render(){return <div className={this.props.className}><div ref={this.before} data-day-reserve="before" aria-hidden="true" style={{height:DAY_SCROLL_RESERVE,flex:'none'}}/>{this.props.children}<div ref={this.after} data-day-reserve="after" aria-hidden="true" style={{height:DAY_SCROLL_RESERVE,flex:'none'}}/></div>}
}
