// Reserve physical space for unloaded dates. Filling this space leaves native
// scroll coordinates untouched, including during iOS compositor momentum.
export const DAY_SCROLL_RESERVE=4_000_000
export function consumeDayReserve(scroll:HTMLElement,side:'before'|'after',pixels:number){
 const reserve=scroll.querySelector<HTMLElement>('[data-day-reserve="'+side+'"]')
 if(!reserve||Math.abs(pixels)<.5)return
 const height=parseFloat(reserve.style.height)
 reserve.style.height=Math.max(0,height-pixels)+'px'
}
