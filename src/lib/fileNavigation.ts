import {isVisiblePlannerFile,type FilesState,type PlannerTextFile} from './files'
export type SidebarSort='name'|'added'
// Workspace arrays retain insertion order; edits must not become new additions.
export function orderedFiles<T extends {name:string;id?:string}>(items:readonly T[],sort:SidebarSort,order:readonly string[]=[]):T[]{const rank=new Map(order.map((id,index)=>[id,index]));const sorted= sort==='added'?[...items].reverse():[...items].sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true}));return sorted.sort((a,b)=>(rank.get(a.id??'')??Number.MAX_SAFE_INTEGER)-(rank.get(b.id??'')??Number.MAX_SAFE_INTEGER))}
export function firstFolderNote(state:FilesState,folderId:string|null,sort:SidebarSort):PlannerTextFile|undefined{
 const seen=new Set<string|null>()
 function visit(id:string|null):PlannerTextFile|undefined{
  if(seen.has(id))return;seen.add(id)
  const direct=orderedFiles(state.files.filter(file=>file.folderId===id&&file.format==='note'&&isVisiblePlannerFile(file)),sort)[0]
  if(direct)return direct
  for(const folder of orderedFiles(state.folders.filter(folder=>folder.parentId===id),sort)){const found=visit(folder.id);if(found)return found}
 }
 return visit(folderId)
}
