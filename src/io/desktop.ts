type Native={postMessage:(msg:string)=>void}
const host=(window as Window&{chrome?:{webview?:Native}}).chrome?.webview
export const native=!!host
export function openHelp(){host?.postMessage('help')}
export function printReport(){if(host)host.postMessage('print');else window.print()}
