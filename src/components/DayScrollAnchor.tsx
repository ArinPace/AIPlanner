import {Component,type ReactNode,type RefObject} from 'react'

type Props={scrollRef:RefObject<HTMLDivElement|null>;navigationKey:string;rangeKey:string;children:ReactNode;className:string}
type Snapshot={element:HTMLElement;top:number}|null

/** Capture immediately before React inserts older days, not when loading starts. */
export class DayScrollAnchor extends Component<Props,object,Snapshot>{
 getSnapshotBeforeUpdate(previous:Props):Snapshot{
  if(previous.navigationKey!==this.props.navigationKey||previous.rangeKey===this.props.rangeKey)return null
  const scroll=this.props.scrollRef.current
  if(!scroll)return null
  const top=scroll.getBoundingClientRect().top
  const sections=Array.from(scroll.querySelectorAll<HTMLElement>('[data-calendar-day]'))
  const element=sections.find(section=>section.getBoundingClientRect().bottom>top)
  return element?{element,top:element.getBoundingClientRect().top}:null
 }
 componentDidUpdate(_previous:Props,_state:object,snapshot:Snapshot){
  const scroll=this.props.scrollRef.current
  if(scroll&&snapshot?.element.isConnected){
   const shift=snapshot.element.getBoundingClientRect().top-snapshot.top
   if(Math.abs(shift)>.5)scroll.scrollTop+=shift
  }
 }
 render(){return <div className={this.props.className}>{this.props.children}</div>}
}
