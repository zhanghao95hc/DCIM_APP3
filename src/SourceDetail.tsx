import {useRef,useState} from 'react'
import {ChevronRight,Download} from 'lucide-react'
import type {Note,Evidence,Source,Reading,Trace} from './io/evidence.ts'
import {kinds} from './io/evidence.ts'
import {ValueList,useWidth,Message} from './ui.tsx'
import {DataTable} from './Tables.tsx'
import {fmt,timeLabel,csvFile,localTime,bytesLabel,clamp,stamp} from './util.ts'
import './records.css'

export function SourceLine({src}:{src:Source}){
  return <div className="source-line"><strong>{src.file}</strong> · {bytesLabel(src.size)} <code title={src.sha}>SHA-256　{src.sha}</code></div>
}
export function ReadingTable({values,original}:{values:Reading;original?:Reading}){
  const row=(name:string,r:Reading|null)=>{
    if(!r)return null
    const cycles=(n:number|null)=>n?fmt(n):'—'
    const mhz=(n:number|null)=>n?fmt(n,3):'—'
    const time=(c:number|null,f:number|null)=>c&&f?timeLabel(c*1000/f,true):'—'
    return <tr><th>{name}</th><td>{cycles(r.ac)}</td><td>{mhz(r.af)}</td><td>{time(r.ac,r.af)}</td>
      <td>{cycles(r.bc)}</td><td>{mhz(r.bf)}</td><td>{time(r.bc,r.bf)}</td></tr>
  }
  return <div className="table-wrap"><table className="data"><thead><tr>
    <th>依据</th>{['A 拍数','A MHz','A 时延','B 拍数','B MHz','B 时延'].map(v=><th key={v}><span className={v[0].toLowerCase()}>{v}</span></th>)}
  </tr></thead><tbody>{original&&row('原快照',original)}{row(original?'复核值':'原始记录',values)}</tbody></table></div>
}

function Wave({trace}: {trace:Trace}){
  const box=useRef<HTMLDivElement>(null)
  const W=useWidth(box,620),H=218,L=50,R=Math.max(L+60,W-20),T=15,B=184
  const {rows,labels}=trace
  const [index,update]=useState<number|null>(null)
  const [hide,toggle]=useState<number[]>([])
  const sel=clamp(index??Math.floor(rows.length*.5),0,rows.length-1),r=rows[sel]
  const t0=rows[0][0],t1=rows.at(-1)![0]
  const ys=rows.flatMap(r=>r.slice(1)),y0=Math.min(0,...ys),y1=Math.max(y0+.01,...ys)
  const x=(t:number)=>L+(R-L)*(t-t0)/(t1-t0||1)
  const y=(a:number)=>B-(B-T)*(a-y0)/(y1-y0)
  const colors=['var(--a)','var(--b)','var(--amber)','#75cbfa','#f18da8','#dcb8ff']
  return <section className="block wave">
    <div className="line"><h3>{trace.title}</h3><small>原包波形预览 · {rows.length} 点 · V</small></div>
    <div ref={box}>
      <svg width="100%" height={H} role="img" aria-label="采样波形" viewBox={`0 0 ${W} ${H}`}
        onPointerMove={e=>{
          const t=t0+clamp((e.clientX-e.currentTarget.getBoundingClientRect().left-L)/(R-L),0,1)*(t1-t0)
          update(rows.reduce((k,row,i)=>Math.abs(row[0]-t)<Math.abs(rows[k][0]-t)?i:k,0))
        }}>
        {[0,.25,.5,.75,1].map(v=><g key={v}>
          <path d={`M${L} ${B-v*(B-T)}H${R}`} stroke="var(--edge)"/>
          <text textAnchor="end" x={L-9} y={B-v*(B-T)+4}>{fmt(y0+v*(y1-y0),2)}</text>
          {(W>465||v===0||v===.5||v===1)&&<text textAnchor={v===0?'start':v===1?'end':'middle'} x={L+v*(R-L)} y={B+20}>{fmt(t0+v*(t1-t0),2)}</text>}
        </g>)}
        {labels.map((k,i)=>hide.includes(i)?null:<polyline key={k} fill="none" stroke={colors[i%colors.length]} strokeWidth="1.9"
          points={rows.map(q=>x(q[0])+','+y(q[i+1])).join(' ')}/>)}
        <path d={`M${x(r[0])} ${T}V${B}`} stroke="#eee" strokeDasharray="3 3"/>
      </svg>
      <input type="range" aria-label="波形采样点" min={0} max={rows.length-1} value={sel} onChange={e=>update(+e.target.value)}/>
    </div>
    <div className="actions"><b>{fmt(r[0],4)} {trace.unit}</b>{labels.map((k,i)=><button className="ghost" key={k} aria-pressed={!hide.includes(i)}
      style={{color:colors[i%colors.length],opacity:hide.includes(i)?.45:1}} onClick={()=>toggle(hide.includes(i)?hide.filter(j=>i!==j):[...hide,i])}>{k}　{fmt(r[i+1],4)}</button>)}</div>
    <p className="hint">拖动或悬停读取采样值，点击信号可隐藏。长波形仅保留等序号抽样，峰值和边界判定请查原包。</p>
  </section>
}
export function NoteBody({n}:{n:Note}){
  return <div className="block source-body">
    <div className="line"><h3>{n.title}</h3><small>{kinds[n.kind]} · {n.locator}</small></div>
    <strong className="b">{n.summary}</strong>
    {n.kind!=='cell'&&<ReadingTable values={n.values}/>}
    {!!n.warning&&<Message>{n.warning}</Message>}
    {n.trace&&<Wave trace={n.trace}/>}
    {n.details.length>0&&<ValueList rows={n.details}/>}
    {!!n.rows.length&&<details className="advanced">
      <summary><ChevronRight size={17}/>查看明细 · {fmt(n.rows.length)} 条</summary>
      <DataTable headers={n.headers} rows={n.rows} render={r=>r} limit={32}/>
      <button onClick={()=>csvFile('测量明细-'+stamp(),[n.headers,...n.rows])}><Download size={15}/>导出明细</button>
    </details>}
  </div>
}
export function SourceDetail({e}:{e:Evidence}){
  return <>
    <SourceLine src={e}/>
    <p className="hint">{localTime(e.date)}　{e.binding?'已关联 '+e.binding.condition+(e.binding.across?' · 相同实现跨形状':' · 当前形状'):'作为独立参考'}</p>
    {e.memo&&<div className="memo">{e.memo}</div>}
    <NoteBody n={e}/>
  </>
}
