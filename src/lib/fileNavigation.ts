import {isVisiblePlannerFile,type FilesState,type PlannerTextFile} from './files'
export type SidebarSort='name'|'added'
// Workspace arrays retain insertion order; edits must not become new additions.
export function orderedFiles<T extends {name:string}>(items:readonly T[],sort:SidebarSort):T[]{return sort==='added'?[...items].reverse():[...items].sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true}))}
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
