import {useState} from 'react'
import {ChevronLeft,ChevronRight} from 'lucide-react'
import type {ReactNode} from 'react'
import {IconButton} from './ui.tsx'
import {fmt} from './util.ts'

export function DataTable<T>({headers,rows,render,limit=48,wrap=false,first=0,label,cls,select}:{
  headers:readonly string[];rows:readonly T[];render:(v:T,i:number)=>ReactNode[];limit?:number;wrap?:boolean;first?:number
  label?:string;cls?:(v:T,i:number)=>string;select?:(v:T,i:number)=>void
}){
  const [start,seek]=useState(0)
  const pages=Math.ceil(rows.length/limit),page=Math.max(0,Math.min(pages-1,Math.floor(start/limit)))
  const idx=page*limit
  return <div className="table-slice">
    <div className="table-wrap"><table aria-label={label} className="data"><thead><tr>{headers.map((v,i)=><th key={i}>{v}</th>)}</tr></thead>
      <tbody>{rows.slice(idx,idx+limit).map((v,j)=>{
        const i=idx+j
        return <tr key={i} className={(select?'clickable ':'')+(cls?.(v,i)||'')} onClick={select?()=>select(v,i):undefined}>
          {render(v,i+first).map((cell,c)=><td key={c} className={wrap?'wrap':''}>{cell}</td>)}</tr>
      })}</tbody>
    </table></div>
    {pages>1&&<div className="actions paginator">
      <small>{fmt(idx+1)}–{fmt(Math.min(idx+limit,rows.length))} / {fmt(rows.length)}</small>
      <IconButton label="上一页" disabled={!idx} onClick={()=>seek(idx-limit)}><ChevronLeft size={18}/></IconButton>
      {page+1} / {pages}
      <IconButton label="下一页" disabled={page>=pages-1} onClick={()=>seek(idx+limit)}><ChevronRight size={18}/></IconButton></div>}
  </div>
}
export function Metrics({items}:{items:[string,ReactNode,string?,string?][]}){
  return <div className="metric-row">{items.map(([k,v,cls,h])=><div key={k} title={h}>
    <span>{k}</span><strong className={cls}>{v}</strong></div>)}</div>
}
