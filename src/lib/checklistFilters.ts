import {createContext} from 'react'
export type ChecklistFilters={hideUnrated:boolean;query:string;hideChecked?:boolean;hiddenItemIds?:string[]}
export const ChecklistFiltersContext=createContext<ChecklistFilters>({hideUnrated:false,query:''})
export function matchesChecklistFilters(text:string,urgency:unknown,filters:ChecklistFilters,checked=false,itemId?:string){
 return (!filters.hideChecked||!checked)&&(checked||!itemId||!filters.hiddenItemIds?.includes(itemId))&&(!filters.hideUnrated||(typeof urgency==='number'&&urgency>0))&&text.toLocaleLowerCase().includes(filters.query.trim().toLocaleLowerCase())
}
