import {useMemo,useRef} from 'react'
import type {PointerEvent} from 'react'
import {clamp,compact,fmt} from './util.ts'
import {useWidth} from './ui.tsx'

export type Mark={x:number;y:number;index:number;kind:'a'|'b'|'weak'|'bad'|'third';info:string}
type ChartProps={
  marks:Mark[];xLabel:string;yLabel:string;line?:boolean
  selected:number;choose:(i:number)=>void;size?:number;zeroY?:boolean
}
function range(min:number,max:number,count:number,forceZero=false){
  if(forceZero)min=Math.min(0,min)
  let width=max-min
  if(width===0){
    width=Math.max(1,Math.abs(min)*0.1)
    min=min===0?0:min-width*.5;max+=width*.5
  }
  const raw=width/count,p=10**Math.floor(Math.log10(raw))
  const step=([1,1.25,1.5,2,2.5,4,5,8,10].find(x=>x*p>=raw)||10)*p
  const a=Math.floor(min/step)*step,b=Math.ceil(max/step)*step,ticks:number[]=[]
  for(let v=a;v<=b+step*.0001;v+=step){
    if(ticks.length>24)break
    ticks.push(v)
  }
  return {a,b,ticks,step}
}
export function Chart({marks,xLabel,yLabel,line,selected,choose,size=248,zeroY}:ChartProps){
  const ref=useRef<HTMLDivElement>(null), width=useWidth(ref)
  const phone=width<480
  const margins={l:phone?48:72,r:20,t:24,b:36},w=Math.max(85,width-margins.l-margins.r),h=size-margins.t-margins.b
  const draw=useMemo(()=>{
    let x0=Infinity,x1=-Infinity,y0=Infinity,y1=-Infinity
    const groups:Record<string,Mark[]>={}
    for(const p of marks){
      x0=Math.min(x0,p.x);x1=Math.max(x1,p.x);y0=Math.min(y0,p.y);y1=Math.max(y1,p.y)
      ;(groups[p.kind]??=[]).push(p)
    }
    if(!marks.length)return null
    const yr=range(y0,y1,Math.max(2,Math.floor(h/31)),zeroY)
    let xr=range(x0,x1,Math.max(2,Math.floor(w/78)))
    const first=Object.values(groups)[0]
    if(line&&first.length>1&&first.length<=w/42&&x0!==x1){
      xr={a:x0,b:x1,ticks:first.map(p=>p.x),step:first[1].x-first[0].x}
    }else if(line&&x0!==x1)xr={...xr,a:x0,b:x1,ticks:xr.ticks.filter(v=>v>=x0&&v<=x1)}
    const x=(n:number)=>margins.l+(n-xr.a)/(xr.b-xr.a)*w
    const y=(n:number)=>margins.t+(yr.b-n)/(yr.b-yr.a)*h
    const nodes=Object.values(groups).map((group)=>{
      const kind=group[0].kind
      const stride=line?Math.max(1,Math.ceil(group.length/(w/10))):1
      return <g key={kind} className={'chart-'+kind}>
        {line&&<polyline points={group.map(p=>x(p.x).toFixed(2)+','+y(p.y).toFixed(2)).join(' ')} stroke="currentColor" strokeWidth="2.1" strokeLinejoin="round" fill="none"/>}
        {group.map(({x:xv,y:yv,index,info},i)=>{
          if(i%stride!==0)return null
          const key=index+'-'+i
          if(line)return <rect key={key} x={x(xv)-3.6} y={y(yv)-3.6} width="7.2" height="7.2" rx=".8" fill="currentColor"><title>{info}</title></rect>
          if(kind==='bad')return <path key={key} d={`M${x(xv)-2.4},${y(yv)-2.4}l4.8,4.8m0,-4.8l-4.8,4.8`} stroke="currentColor" fill="none"><title>{info}</title></path>
          return <circle key={key} cx={x(xv)} cy={y(yv)} r={kind==='weak'?2.6:4.3} fill="currentColor"><title>{info}</title></circle>
        })}
      </g>
    })
    return {x,y,xr,yr,nodes}
  },[marks,w,h,line,zeroY,margins.l,margins.t])
  if(!draw)return <div ref={ref} className="empty">当前范围没有结果</div>
  const {x,y,xr,yr,nodes}=draw
  function point(e:PointerEvent<SVGSVGElement>){
    const r=e.currentTarget.getBoundingClientRect()
    const cx=e.clientX-r.left,cy=e.clientY-r.top
    let best=Infinity,id=-1
    for(const p of marks){
      const d=(x(p.x)-cx)**2+(line?0:(y(p.y)-cy)**2)
      if(d<best){id=p.index;best=d}
    }
    if(id>=0)choose(id)
  }
  const travel=(delta:number)=>{
    const ordered=Array.from(new Set(marks.map(m=>m.index)))
    const next=ordered[clamp(Math.max(0,ordered.indexOf(selected))+delta,0,ordered.length-1)]
    if(next!=null)choose(next)
  }
  const cursor=marks.filter(p=>p.index===selected)
  const px=cursor.length?x(cursor[0].x):0
  const py=cursor.length?y(cursor[0].y):0
  const boxW=clamp(Math.max(...cursor.map(p=>p.info.length*7.8+20),118),118,w)
  const boxH=10+18*cursor.length
  const tx=px+boxW+20>width?Math.max(margins.l,px-boxW-15):px+15
  const ty=clamp(py-boxH-16,8,size-margins.b-boxH)
  const tickText=(v:number,step:number)=>Math.abs(v)>1e5&&step<1000?fmt(v,2):compact(v,Math.max(1,Math.min(6,Math.ceil(-Math.log10(step))+2)))
  return <div ref={ref} className="chart">
    <svg role="img" aria-label={yLabel+' 对 '+xLabel} viewBox={`0 0 ${width} ${size}`} width="100%" height={size}
      tabIndex={0} onPointerDown={point} onPointerMove={e=>{if(e.buttons===1)point(e)}}
      onKeyDown={e=>{
        if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return
        e.preventDefault()
        travel(e.key==='ArrowLeft'?-1:e.key==='ArrowRight'?1:e.key==='Home'?-Infinity:Infinity)
      }}>
      <text x="1" y="13">{yLabel}</text>
      {yr.ticks.map(t=><g key={t}>
        <line x1={margins.l} x2={width-margins.r} y1={y(t)} y2={y(t)} className="gridline"/>
        <text x={margins.l-9} y={y(t)+4} textAnchor="end">{tickText(t,yr.step)}</text>
      </g>)}
      <path d={`M${margins.l} ${margins.t}v${h}h${w}`} className="axis" fill="none"/>
      {xr.ticks.map(t=><g key={t}>
        <line x1={x(t)} x2={x(t)} y1={size-margins.b} y2={size-margins.b+5} className="axis"/>
        <text x={x(t)} y={size-margins.b+18} textAnchor={x(t)>width-38?'end':'middle'}>{tickText(t,xr.step)}</text>
      </g>)}
      <text x={margins.l+w/2} y={size-1} textAnchor="middle">{xLabel}</text>
      {nodes}
      {cursor.length>0&&<g pointerEvents="none">
        <line className="axis" x1={px} x2={px} y1={margins.t} y2={size-margins.b} strokeDasharray="3 4"/>
        {cursor.map((q,i)=><circle key={i} cx={x(q.x)} cy={y(q.y)} r="5.3" className={'chart-'+q.kind} fill="currentColor" stroke="var(--text)" strokeWidth="1.4"/>)}
        {!phone&&<><path className="axis" d={`M${px} ${py}L${px<tx?tx:tx+boxW} ${ty+boxH/2}`} fill="none"/>
          <rect x={tx} y={ty} width={boxW} height={boxH} fill="var(--bg)" stroke="var(--muted)" rx="5"/>
          {cursor.map((q,i)=><text key={i} x={tx+9} y={ty+18+i*18} className={'tip-label chart-'+q.kind}>{q.info}</text>)}</>}
      </g>}
    </svg>
    {phone&&<small>{cursor.map(p=>p.info).join('　')}</small>}
  </div>
}
