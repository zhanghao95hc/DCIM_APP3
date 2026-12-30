import type {Slot} from './engine/config.ts'
const formats=new Map<string,Intl.NumberFormat>()
export function fmt(value:number|null|undefined,precision=0,min=0){
  if(value==null||!Number.isFinite(value))return '—'
  const key=precision+','+min
  if(!formats.has(key))formats.set(key,new Intl.NumberFormat('en-US',{maximumFractionDigits:precision,minimumFractionDigits:min}))
  return formats.get(key)!.format(value)
}
export const clock=(v:number)=>fmt(v,3,3)
export function compact(v:number,decimals=2){
  if(Math.abs(v)>=1e9)return fmt(v/1e9,decimals)+'G'
  if(Math.abs(v)>=1e6)return fmt(v/1e6,decimals)+'M'
  if(Math.abs(v)>=1e4)return fmt(v/1e3,decimals)+'k'
  if(v&&Math.abs(v)<10**-decimals)return v.toExponential(2)
  return fmt(v,decimals)
}
export function timeLabel(ns:number,fixed=false) {
  if(ns>=1e9)return clock(ns/1e9)+' s'
  if(ns>=1e6)return clock(ns/1e6)+' ms'
  if(ns>=1e5)return clock(ns/1e3)+' µs'
  if(ns>0&&ns<0.0005)return compact(ns*1e3,3)+' ps'
  return (fixed?clock(ns):fmt(ns,3))+' ns'
}
export function energyLabel(pj:number) {
  if(pj>=1e9)return clock(pj/1e9)+' mJ'
  if(pj>=1e6)return clock(pj/1e6)+' µJ'
  if(pj>=1000)return clock(pj/1e3)+' nJ'
  return fmt(pj,3)+' pJ'
}
export function bytesLabel(n:number) {
  if(n<1024)return fmt(n,2)+' B'
  if(n<1024**2)return fmt(n/1024,2)+' KiB'
  if(n<1024**3)return fmt(n/1024**2,2)+' MiB'
  return fmt(n/1024**3,3)+' GiB'
}
export function other(s:Slot){return s==='a'?'b':'a'}
export function uid(){
  return crypto.randomUUID()
}
export const localTime=(t=Date.now())=>new Date(t).toLocaleString('sv-SE').replace('T',' ')
export const stamp=()=>localTime().replace(/[-: ]/g,'')
export function download(name:string,content:BlobPart,type='text/plain;charset=utf-8') {
  const blob=new Blob([content],{type})
  const anchor=document.createElement('a')
  const url=URL.createObjectURL(blob)
  anchor.href=url
  anchor.download=name.replace(/[\\/:*?"<>|]/g,'_')
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(()=>URL.revokeObjectURL(url),60000)
}
export function jsonFile(name:string,data:unknown){
  const schema=(data as {schema?:string}|null)?.schema
  const compact=schema==='dcim-workspace/1'||schema==='dcim-experiment/1'
  download(name+'.json',JSON.stringify(data,null,compact?0:2),'application/json;charset=utf-8')
}
export function csvText(rows:unknown[][]){
  const field=(v:unknown)=>{
    if(typeof v==='number')return Number.isFinite(v)?String(v):''
    if(v==null)return ''
    const s=String(v)
    const safe=/^\s*[=+@-]/.test(s)?"'"+s:s
    return /[,"\n\r]/.test(safe)?'"'+safe.replaceAll('"','""')+'"':safe
  }
  return '\uFEFF'+rows.map(r=>r.map(field).join(',')).join('\r\n')+'\r\n'
}
export function csvFile(name:string,rows:unknown[][]) {
  download(name+'.csv',csvText(rows),'text/csv;charset=utf-8')
}
export function errText(err:unknown){return err instanceof Error?err.message:String(err)}
export async function digest(bytes:ArrayBuffer){
  const raw=await crypto.subtle.digest('SHA-256',bytes)
  return Array.from(new Uint8Array(raw),x=>x.toString(16).padStart(2,'0')).join('')
}
export function escapeText(s:unknown){return String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;')}
export function eq(a:unknown,b:unknown):boolean{
  if(a===b)return true
  if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false
  const x=a as Record<string,unknown>,y=b as Record<string,unknown>,keys=Object.keys(x)
  return keys.length===Object.keys(y).length&&keys.every(k=>Object.hasOwn(y,k)&&eq(x[k],y[k]))
}
export const clamp=(n:number,min:number,max:number)=>Math.max(min,Math.min(n,max))
