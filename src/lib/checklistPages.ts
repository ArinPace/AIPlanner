import type {PlannerTextFile} from './files.js'
export const CHECKLIST_PAGE_TAG='planner:checklist-page'
export function isCustomChecklistPage(note:Pick<PlannerTextFile,'tags'|'systemRole'>){return !note.systemRole&&Boolean(note.tags?.includes(CHECKLIST_PAGE_TAG))}

export function isChecklistNote(note:Pick<PlannerTextFile,'tags'|'systemRole'>){return note.systemRole==='todo'||note.systemRole==='work'||isCustomChecklistPage(note)}

export const CHECKLIST_TAG_PREFIX='tag:'
export function checklistTagId(note:Pick<PlannerTextFile,'tags'>){return note.tags?.find(value=>/^tag:[0-9a-f-]{36}$/i.test(value))?.slice(CHECKLIST_TAG_PREFIX.length)}
export function checklistBindingTags(note:Pick<PlannerTextFile,'tags'|'systemRole'>){return [...(isCustomChecklistPage(note)?[CHECKLIST_PAGE_TAG]:[]),...(note.tags||[]).filter(value=>/^tag:[0-9a-f-]{36}$/i.test(value))]}
export function checklistTabName(note:PlannerTextFile,tags:{id:string;name:string}[]){const name=tags.find(tag=>tag.id===checklistTagId(note))?.name||note.name;return name.toLowerCase()==='combined'?'Combined (tag)':name}
