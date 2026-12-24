import type {PlannerTextFile} from './files.js'
export const CHECKLIST_PAGE_TAG='planner:checklist-page'
export function isCustomChecklistPage(note:Pick<PlannerTextFile,'tags'|'systemRole'>){return !note.systemRole&&Boolean(note.tags?.includes(CHECKLIST_PAGE_TAG))}

export function isChecklistNote(note:Pick<PlannerTextFile,'tags'|'systemRole'>){return note.systemRole==='todo'||note.systemRole==='work'||isCustomChecklistPage(note)}
