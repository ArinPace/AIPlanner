import {consumeDayReserve} from '../lib/dayScrollReserve'
import {Component,createRef,type ReactNode} from 'react'

type Props={height:number;initiallyVisible:boolean;children:()=>ReactNode}
type State={visible:boolean}
type Snapshot={scroll:HTMLElement;height:number}|null

/** Preserve a day's space while keeping distant event controls unmounted. */
export class BufferedDay extends Component<Props,State,Snapshot>{
 state={visible:this.props.initiallyVisible}
 private node=createRef<HTMLDivElement>()
 private measured:{base:number;height:number}|null=null
 private visibility:IntersectionObserver|null=null
 private size:ResizeObserver|null=null
 componentDidMount(){
  const node=this.node.current;if(!node)return
  const root=node.closest('.time-view-scroll')
  this.visibility=new IntersectionObserver(entries=>{
   for(const entry of entries)this.setState(current=>current.visible===entry.isIntersecting?null:{visible:entry.isIntersecting})
  },{root,rootMargin:'4000px 0px'})
  this.visibility.observe(node)
  this.watchSize()
 }
 private remember=()=>{
  const node=this.node.current
  if(node&&this.state.visible)this.measured={base:this.props.height,height:node.getBoundingClientRect().height}
 }
 private watchSize(){
  this.size?.disconnect()
  if(!this.state.visible||!this.node.current)return
  this.remember();this.size=new ResizeObserver(this.remember);this.size.observe(this.node.current)
 }
 getSnapshotBeforeUpdate(previous:Props,state:State):Snapshot{
  if(previous.height===this.props.height&&state.visible===this.state.visible)return null
  const node=this.node.current,scroll=node?.closest<HTMLElement>('.time-view-scroll')
  if(!node||!scroll)return null
  const rect=node.getBoundingClientRect()
  return rect.bottom<=scroll.getBoundingClientRect().top?{scroll,height:rect.height}:null
 }
 componentDidUpdate(previous:Props,state:State,snapshot:Snapshot){
  if(snapshot&&this.node.current){const delta=this.node.current.getBoundingClientRect().height-snapshot.height;consumeDayReserve(snapshot.scroll,'before',delta)}
  if(previous.height!==this.props.height||state.visible!==this.state.visible)this.watchSize()
 }
 componentWillUnmount(){this.visibility?.disconnect();this.size?.disconnect()}
 render(){
  const {height,children}=this.props,reserved=this.measured?height+this.measured.height-this.measured.base:height
  return <div ref={this.node} className="buffered-day" data-day-rendered={this.state.visible} style={this.state.visible?undefined:{height:reserved}}>{this.state.visible?children():null}</div>
 }
}
