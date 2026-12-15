import type {PlannerTextFile} from './files.js'
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b)
const taskToken=(id:string)=>'\u0000task:'+id
function checklist(text:string){
 const tasks=new Map<string,{checked:boolean;urgency:string|null;text:string;indent:string;line:string}>(),lines:string[]=[]
 for(const line of text.split('\n')){
  const match=line.match(/^(\s*)- \[([ xX])\] (.*)$/),id=match?.[3].match(/\[item:([0-9a-f-]{36})\]/i)?.[1]
  if(match&&!id)return null
  if(match&&id){if(tasks.has(id))return null;tasks.set(id,{checked:match[2].toLowerCase()==='x',urgency:match[3].match(/\[urgency:(\d{1,2})\]/)?.[1]??null,text:match[3].replace(/\[(?:item:[0-9a-f-]{36}|urgency:\d{1,2})\]\s*/gi,'').trim(),indent:match[1],line});lines.push(taskToken(id))}
  else lines.push(line)
 }
 return {tasks,lines}
}
/** Single-span edits cover independent paragraphs without quadratic diff work. */
function span(base:string[],next:string[]){let start=0,end=base.length,last=next.length;while(start<end&&start<last&&base[start]===next[start])start++;while(end>start&&last>start&&base[end-1]===next[last-1]){end--;last--}return {start,end,insert:next.slice(start,last)}}
export function mergeNote(base:PlannerTextFile,local:PlannerTextFile,remote:PlannerTextFile){
 let conflicts=0
 function choose<T>(before:T,ours:T,theirs:T):T{if(same(ours,before))return theirs;if(same(theirs,before)||same(ours,theirs))return ours;conflicts++;return ours}
 function sequence(before:string[],ours:string[],theirs:string[]){
  if(same(ours,before))return theirs;if(same(theirs,before)||same(ours,theirs))return ours
  const a=span(before,ours),b=span(before,theirs)
  if(a.start===a.end&&b.start===b.end&&a.start===b.start)return [...before.slice(0,a.start),...b.insert,...a.insert,...before.slice(a.end)]
  if(a.end<=b.start||b.end<=a.start){const result=[...before];for(const edit of [a,b].sort((x,y)=>y.start-x.start||y.end-x.end))result.splice(edit.start,edit.end-edit.start,...edit.insert);return result}
  return choose(before,ours,theirs)
 }
 let content:string
 if(local.content===base.content&&local.richText!==base.richText&&remote.content!==base.content){conflicts++;content=local.content}
 else if(local.content===base.content)content=remote.content
 else if(remote.content===base.content||local.content===remote.content)content=local.content
 else{
  const b=checklist(base.content),l=checklist(local.content),r=checklist(remote.content)
  if(b&&l&&r&&(b.tasks.size||l.tasks.size||r.tasks.size)){
   const merged=new Map<string,string>()
   for(const id of new Set([...b.tasks.keys(),...l.tasks.keys(),...r.tasks.keys()])){
    const before=b.tasks.get(id),ours=l.tasks.get(id),theirs=r.tasks.get(id)
    if(!ours||!theirs||!before){const line=choose(before?.line,ours?.line,theirs?.line);if(line!==undefined)merged.set(id,line);continue}
    const checked=choose(before.checked,ours.checked,theirs.checked),urgency=choose(before.urgency,ours.urgency,theirs.urgency),text=choose(before.text,ours.text,theirs.text),indent=choose(before.indent,ours.indent,theirs.indent)
    merged.set(id,`${indent}- [${checked?'x':' '}] ${urgency===null?'':`[urgency:${urgency}] `}[item:${id}] ${text}`)
   }
   const emitted=new Set<string>(),lines:string[]=[]
   for(const line of sequence(b.lines,l.lines,r.lines)){
    if(!line.startsWith('\u0000task:')){lines.push(line);continue}
    const id=line.slice(6);if(merged.has(id)&&!emitted.has(id)){lines.push(merged.get(id)!);emitted.add(id)}
   }
   for(const [id,line] of merged)if(!emitted.has(id))lines.push(line)
   content=lines.join('\n')
  }else content=sequence(base.content.split('\n'),local.content.split('\n'),remote.content.split('\n')).join('\n')
 }
 const item={...remote,content,updatedAt:new Date().toISOString()}
 for(const key of ['name','folderId','format','systemRole','pinned','tags'] as const)Object.assign(item,{[key]:choose(base[key],local[key],remote[key])})
 if(content===local.content){item.richText=choose(base.richText,local.richText,remote.content===content?remote.richText:base.richText);item.richTextSource=item.richText?content:undefined}
 else if(content===remote.content&&local.richText===base.richText){item.richText=remote.richText;item.richTextSource=remote.richTextSource}
 else{item.richText=undefined;item.richTextSource=undefined}
 if(item.format!=='note'){delete item.richText;delete item.richTextSource}
 delete item.contentLoaded
 return {item,conflicts}
}
