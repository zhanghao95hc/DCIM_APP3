import {useEffect,useId,useLayoutEffect,useRef,useState} from 'react'
import type {ReactNode,ButtonHTMLAttributes,RefObject} from 'react'
import {X, ChevronDown, AlertCircle, CircleHelp, FolderOpen} from 'lucide-react'
import type {Slot} from './engine/config.ts'
import {SLOTS} from './engine/config.ts'

export function IconButton({label,children,className='',...props}:ButtonHTMLAttributes<HTMLButtonElement>&{label:string}) {
  return <button type="button" aria-label={label} title={label} className={'icon '+className} {...props}>{children}</button>
}
export function NumberBox({label,value,onChange,min=0,max=65536,decimals=0,step=1,disabled=false,hint,autoFocus=false}:{
  label:string;value:number;onChange:(n:number)=>void;min?:number;max?:number;decimals?:number;step?:number;disabled?:boolean;hint?:string;autoFocus?:boolean
}) {
  const [draft,setDraft]=useState<string|null>(null)
  const valid=(s:string)=>{
    const n=Number(s)
    return !!s.trim()&&Number.isFinite(n)&&n>=min&&n<=max&&
      Math.abs(n*10**decimals-Math.round(n*10**decimals))<1e-6
  }
  const invalid=draft!==null&&!valid(draft)
  const message=decimals?`${min}–${max}，最多 ${decimals} 位小数`:`${min}–${max} 的整数`
  return <input type="number" aria-label={label} aria-invalid={invalid||undefined}
    title={invalid?message:(hint??label)+' · '+message} value={draft??value} autoFocus={autoFocus}
    min={min} max={max} step={step} disabled={disabled}
    onKeyDown={e=>{
      if(e.key==='Enter'){e.preventDefault();e.currentTarget.blur()}
      if(e.key==='Escape'&&draft!=null){e.stopPropagation();setDraft(null);e.currentTarget.blur()}
    }}
    onBlur={()=>setDraft(null)}
    onChange={e=>{const s=e.target.value;setDraft(s);if(valid(s)&&Number(s)!==value)onChange(Number(s))}} />
}
export function Select<T extends string|number>({label,value,items,onChange,disabled,title,className=''}:{
  label:string;value:T;items:readonly (T|readonly [T,string])[];onChange:(v:T)=>void;disabled?:boolean;title?:string;className?:string
}){
  const opts=items.map(o=>typeof o==='string'||typeof o==='number'?[o,String(o)] as const:o as readonly [T,string])
  return <span className={'select '+className}>
    <select aria-label={label} value={String(value)} disabled={disabled} title={title||label}
      onChange={e=>{const o=opts.find(x=>String(x[0])===e.target.value);if(o)onChange(o[0] as T)}}>
      {opts.map(([val,text])=><option key={val} value={String(val)}>{text}</option>)}
    </select>
    <ChevronDown size={17} aria-hidden/>
  </span>
}
export function Toggle({label,checked,onChange,disabled,children}:{label:string;checked:boolean;onChange:(next:boolean)=>void;disabled?:boolean;children?:ReactNode}){
  return <button type="button" role="switch" aria-checked={checked} aria-label={label} className="switch" onClick={()=>onChange(!checked)} disabled={disabled}>
    <span className="track"><i/></span>{children}
  </button>
}
export function Segments<T extends string|number>({label,value,items,onChange}:{label:string;value:T;items:readonly (readonly [T,string])[];onChange:(v:T)=>void}) {
  return <div className="segmented" role="group" aria-label={label}>{items.map(([key,title])=><button key={key} type="button" onClick={()=>onChange(key)} aria-pressed={value===key}>{title}</button>)}</div>
}
export function Toolbar<T extends string>({items,current,onChange,children}:{items:readonly (readonly [T,string])[];current:T;onChange:(t:T)=>void;children?:ReactNode}){
  return <div className="toolbar"><div className="tabs">{items.map(([key,title])=><button key={key} className={current===key?'active':''}
    onClick={()=>onChange(key)} aria-pressed={current===key}>{title}</button>)}</div>{children}</div>
}
export function Dialog({title,children,close,footer,wide=false,small=false}:{title:string;children:ReactNode;close:()=>void;footer?:ReactNode;wide?:boolean;small?:boolean}){
  const ref=useRef<HTMLDialogElement>(null)
  const titleId=useId()
  useLayoutEffect(()=>{
    const host=ref.current!
    host.showModal()
    host.querySelector<HTMLElement>('[data-focus]')?.focus()
    return ()=>host.close()
  },[])
  return <dialog ref={ref} onCancel={e=>{e.preventDefault();close()}} className={wide?'wide':small?'small':''} aria-labelledby={titleId}
    onClick={e=>{if(e.target===e.currentTarget){const box=e.currentTarget.getBoundingClientRect();if(e.clientX<box.left||e.clientX>box.right||e.clientY<box.top||e.clientY>box.bottom)close()}}}>
    <header><h2 id={titleId}>{title}</h2><IconButton label="关闭对话框" onClick={close}><X/></IconButton></header>
    <div className="dialog-body">{children}</div>
    {footer&&<footer>{footer}</footer>}
  </dialog>
}
export function Help({title,children}:{title:string;children:ReactNode}){
  const [open,set]=useState(false)
  return <><IconButton label={title} className="help" onClick={()=>set(true)}><CircleHelp size={16}/></IconButton>
    {open&&<Dialog title={title} close={()=>set(false)}><div className="prose">{children}</div></Dialog>}</>
}
export function Message({children,error=false}:{children:ReactNode;error?:boolean}){
  return <div className={'message'+(error?' error':'')} role={error?'alert':'status'}><AlertCircle size={17}/><div>{children}</div></div>
}
export function Field({title,children,hint}:{title:string;children:ReactNode;hint?:string}){
  return <div className="field" title={hint}><span>{title}</span>{children}</div>
}
export function Empty({title,children}:{title:string;children?:ReactNode}){
  return <div className="empty"><FolderOpen size={32}/><h3>{title}</h3>{children}</div>
}
export function ABTable({headers=['属性','A 方案','B 方案'],rows,className=''}:{headers?:[string,string,string];rows:[string,(s:Slot)=>ReactNode,string?][];className?:string}){
  return <table className={'ab '+className}><thead><tr><th>{headers[0]}</th><th className="a">{headers[1]}</th><th className="b">{headers[2]}</th></tr></thead>
    <tbody>{rows.map(([name,f,hint])=><tr key={name}><th title={hint}>{name}</th>{SLOTS.map(s=><td key={s}>{f(s)}</td>)}</tr>)}</tbody>
  </table>
}
export function useWidth<T extends Element>(ref:RefObject<T|null>,initial=720){
  const [width,set]=useState(initial)
  useEffect(()=>{
    const el=ref.current
    if(!el)return
    const ro=new ResizeObserver(([e])=>{if(e.contentRect.width>0)set(Math.floor(e.contentRect.width))})
    ro.observe(el)
    return ()=>ro.disconnect()
  },[ref])
  return width
}
export function Badge({slot}:{slot:Slot}){return <span aria-hidden className={'square bg-'+slot}/>}
export function ValueList({rows}:{rows:[string,ReactNode][]}){
  return <dl className="values">{rows.map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
}
