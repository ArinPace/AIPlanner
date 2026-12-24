export function completionNotice(message:string,error=false){
 window.dispatchEvent(new CustomEvent('planner-completion-notice',{detail:{message,error}}))
}
