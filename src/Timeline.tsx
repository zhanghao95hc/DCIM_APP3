import {useMemo,useRef,useState,useEffect} from 'react'
import type {PointerEvent as ReactPointer} from 'react'
import {Pause,Play,SkipBack,SkipForward,ZoomIn,ZoomOut,ChevronDown,ChevronUp,LocateFixed} from 'lucide-react'
import type {Slot} from './engine/config.ts'
import {SLOTS} from './engine/config.ts'
import type {Plan,Simulation} from './engine/timing.ts'
import {inspect} from './engine/timing.ts'
import {cycleAt as cycleOf,attribution} from './engine/attribution.ts'
import {IconButton,NumberBox,Select,Segments,useWidth} from './ui.tsx'
import {clamp,compact,fmt,timeLabel} from './util.ts'

type Cursor={t:number;slot:Slot}
type View={start:number;span:number}

const nsOf=(cycle:number,p:Plan)=>cycle*1000/p.p.freq
function rangeAt(p:Plan,view:View){
  const first=p.idAt(cycleOf(view.start,p))
  const last=Math.min(p.summary.count-1,p.idAt(cycleOf(view.start+view.span,p))+1)
  return {first,last}
}
function eventSpans(plan:Plan,view:View,width:number){
  const {first,last}=rangeAt(plan,view)
  const segments:{x:number;length:number;row:number;type:string;tip:string;opacity:number}[]=[]
  const start=view.start*plan.p.freq/1000,rate=width/(view.span*plan.p.freq/1000)
  function add(lo:number,hi:number,row:number,type:string,title:string,opacity=1){
    const x=Math.max(0,(lo-start)*rate),end=Math.min(width,(hi-start)*rate)
    if(end<=x||hi<=lo)return
    const gap=Math.min(end-x>8?1.4:.4,(end-x)/9)
    segments.push({x:x+gap/2,length:end-x-gap,row,type,tip:title+' · '+fmt(hi-lo)+' 拍 · '+timeLabel(nsOf(lo,plan))+' – '+timeLabel(nsOf(hi,plan)),opacity})
  }
  const r=plan.summary
  const dense=last-first>Math.max(200,width*.9)
  if(dense){
    const step=Math.ceil((last-first+1)/Math.max(1,width/5))
    for(let i=first;i<=last;i+=step){
      const a=plan.tileAt(i),b=plan.tileAt(Math.min(i+step-1,last))
      const block='聚合块 '+(i+1)+'–'+(b.id+1)+' · 放大查看真实事件'
      const period=Math.max(b.until-a.ready,1)
      add(a.writeStart,b.writeEnd,0,'weight',block,Math.max(.15,Math.min(1,r.load*(b.id-i+1)/period)))
      add(a.ready,b.finish,1,'core',block,Math.max(.15,Math.min(1,a.core*(b.id-i+1)/period)))
    }
  }else{
    for(let i=first;i<=last;i++){
      const b=plan.tileAt(i),prefix=`块 ${i+1} · G${b.group} K${b.ki} N${b.ni} · `
      add(b.writeStart,b.writeEnd,0,'weight',prefix+'权重槽 '+b.bank)
      const z=b.ready
      add(z,z+b.issue,1,'memory',prefix+'输入 / PSUM 预取')
      add(z+b.issue,z+b.done,1,'core',prefix+'计算与流水')
      if(b.step>plan.p.ii&&b.step*rate>=2&&b.issued>1){
        const left=z+b.issue
        const j0=Math.max(0,Math.floor((start-left)/b.step))
        const j1=Math.min(b.issued-1,Math.ceil((start+width/rate-left)/b.step))
        for(let j=j0;j<j1;j++)add(left+j*b.step+plan.p.ii,left+(j+1)*b.step,1,'wait',prefix+'等待下一向量')
      }
      add(z+b.done,z+b.postStart,1,'wait',prefix+'等待共享写口')
      add(z+b.postStart,b.finish,1,'memory',prefix+(b.post?'PSUM 写回':'输出'))
    }
  }
  add(r.activeCycles,r.activeCycles+r.time.repair,1,'wait','保护恢复')
  add(r.activeCycles+r.time.repair,r.cycles,1,'wait','净增等待')
  return {segments,dense}
}
function Bars({plan,view,slot,width}:{plan:Plan;view:View;slot:Slot;width:number}) {
  const {segments,dense}=useMemo(()=>eventSpans(plan,view,width),[plan,view,width])
  return <svg className={'bars '+slot} role="img" aria-label={slot.toUpperCase()+' 排程 · '+fmt(plan.summary.cycles)+' 拍'}
    viewBox={`0 0 ${width} 100`} preserveAspectRatio="none">
    {segments.map(({x,length,row,type,tip,opacity},i)=><rect key={i} x={x} y={row*50+11} width={length}
      height="28" rx={length<4||dense?0:2.5} opacity={opacity} className={type}><title>{tip}</title></rect>)}
  </svg>
}
function fraction(e:ReactPointer<HTMLElement>){
  const box=e.currentTarget.getBoundingClientRect()
  return clamp((e.clientX-box.left)/box.width,0,1)
}
function tickPositions(w:number,view:View){
  const ideal=view.span/Math.max(2,Math.floor(w/98))
  const e=10**Math.floor(Math.log10(ideal))
  const step=([1,1.25,1.6,2,2.5,3.2,4,5,6.4,8,10].find(n=>n*e>=ideal)||10)*e
  const result:number[]=[]
  for(let v=Math.ceil(view.start/step)*step;v<=view.start+view.span+1e-10;v+=step){
    if(result.length>50)break
    result.push(v)
  }
  return result
}
const zoomLevels=[1,2,4,8,16,32,64,128,256,512,1024,4096,16384,65536]
export function Timeline({sim,cursor,setCursor}:{sim:Simulation;cursor:Cursor;setCursor:(c:Cursor)=>void}){
  const {t,slot}=cursor,chosen=sim[slot]
  const total=Math.max(sim.a.summary.ns,sim.b.summary.ns)
  const ref=useRef<HTMLDivElement>(null)
  const width=Math.max(1,useWidth(ref))
  const [zoom,setZoom]=useState(1)
  const [center,setCenter]=useState(t)
  const [playing,play]=useState(false)
  const [detail,show]=useState(false)
  const [speed,rate]=useState(1)
  const maxZoom=Math.max(1,Math.min(2**43,Math.floor(total*Math.max(sim.a.p.freq,sim.b.p.freq)/1000/4)))
  const scale=clamp(zoom,1,maxZoom)
  const view=useMemo(()=>{
    const span=total/scale
    return {start:clamp(center-span/2,0,total-span),span}
  },[center,scale,total])
  const now=Math.min(t,total)
  const ticks=tickPositions(width,view)
  const relative=view.span<total/500||total>1e9&&scale>12
  const xp=(n:number)=>100*(n-view.start)/view.span
  const pos=xp(now)
  const at=cycleOf(now,chosen)
  const enough=scale<maxZoom
  const setScale=(z:number)=>{setZoom(clamp(z,1,maxZoom));setCenter(now)}
  function move(next:number,side:Slot=slot){
    const value=clamp(next,0,total)
    if(value<view.start||value>view.start+view.span)setCenter(value)
    setCursor({slot:side,t:value})
  }
  function advance(d:number) {
    play(false)
    const step=now*chosen.p.freq/1000
    const tol=Math.max(1e-8,Math.abs(step)*Number.EPSILON*4)
    const target=d<0?Math.ceil(step-tol)-1:Math.floor(step+tol)+1
    move(nsOf(target,chosen))
  }
  useEffect(()=>{
    if(!playing)return
    const begin=performance.now(),start=now>=total?0:now
    let raf:number
    const frame=(stamp:number)=>{
      const value=start+Math.max(0,stamp-begin)*view.span*speed/11000
      setCursor({slot,t:Math.min(total,value)})
      if(scale>1)setCenter(Math.min(total,value))
      if(value<total)raf=requestAnimationFrame(frame)
      else play(false)
    }
    raf=requestAnimationFrame(frame)
    return ()=>cancelAnimationFrame(raf)
  },[playing,sim,scale,speed,slot])
  function scrub(e:ReactPointer<HTMLDivElement>,side:Slot){
    if(e.type==='pointerdown'){
      e.currentTarget.setPointerCapture(e.pointerId)
      play(false)
    }
    if(!e.currentTarget.hasPointerCapture(e.pointerId))return
    const target=view.start+fraction(e)*view.span
    move(target,side)
    if(e.type==='pointerdown'){
      const info=attribution(sim[side],cycleOf(target,sim[side]))
      if(info.delayed)show(true)
    }
  }
  function pan(e:ReactPointer<HTMLDivElement>){
    if(e.type==='pointerdown'){e.currentTarget.setPointerCapture(e.pointerId);play(false)}
    if(!e.currentTarget.hasPointerCapture(e.pointerId))return
    const value=fraction(e)*total
    setCenter(value)
    setCursor({t:value,slot})
  }
  const dense=SLOTS.some(side=>{
    const {first,last}=rangeAt(sim[side],view)
    return last-first>Math.max(200,width*.9)
  })
  const detailData=inspect(chosen,at)
  const who=attribution(chosen,at)
  const focusTile=()=>{
    const b=detailData.tile,from=nsOf(b.writeStart,chosen),until=nsOf(b.finish,chosen)
    setZoom(clamp(total/Math.max(.0001,until-from)/1.35,1,maxZoom));setCenter((from+until)/2)
  }
  return <section className="panel timeline" aria-label="逐拍回放" onKeyDown={e=>{
    if(e.target instanceof HTMLInputElement||e.target instanceof HTMLSelectElement)return
    if(e.key==='ArrowLeft'||e.key==='ArrowRight'){advance(e.key==='ArrowLeft'?-1:1);e.preventDefault()}
    if(e.key==='Home'||e.key==='End'){play(false);move(e.key==='Home'?0:total);e.preventDefault()}
  }}>
    <div className="time-tools">
      <h2>逐拍回放</h2>
      <div className="transport">
        <IconButton label="上一拍" onClick={()=>advance(-1)} disabled={now<=0}><SkipBack size={18}/></IconButton>
        <IconButton label={playing?'暂停':'播放'} className="accent" onClick={()=>play(!playing)}>
          {playing?<Pause fill="currentColor" size={17}/>:<Play fill="currentColor" size={17}/>}
        </IconButton>
        <IconButton label="下一拍" onClick={()=>advance(1)} disabled={now>=total}><SkipForward size={18}/></IconButton>
      </div>
      <button className="cursor-readout ghost" aria-expanded={detail} aria-label="定位与事件详情" title="切换步进时钟、查看两个方案的事件和精确定位" onClick={()=>show(!detail)}>
        <span className={slot}>{slot.toUpperCase()}</span> {fmt(at)} / {fmt(chosen.summary.cycles)} 拍
        <span className="cursor-clock">（{timeLabel(now)}）</span>{detail?<ChevronUp size={14}/>:<ChevronDown size={14}/>}
      </button>
      <div className="zoom">
        <IconButton label="缩小" disabled={scale<=1} onClick={()=>setScale(scale/2)}><ZoomOut size={19}/></IconButton>
        <Select<number> label="缩放比例" value={scale} onChange={setScale} items={Array.from(new Set([...zoomLevels.filter(z=>z<=maxZoom),scale])).sort((a,b)=>a-b).map(z=>[z,z<100?fmt(z*100)+'%':compact(z,1)+'×'] as const)}/>
        <IconButton label="放大" disabled={!enough} onClick={()=>setScale(scale*2)}><ZoomIn size={19}/></IconButton>
      </div>
    </div>
    {detail&&<div className="timing-inspect">
      <div className="actions">
        <Segments<Slot> label="步进时钟" value={slot} items={[[ 'a','A 时钟'],['b','B 时钟']]} onChange={side=>{play(false);move(now,side)}}/>
        <label>第 <NumberBox label="定位拍" value={at} max={chosen.summary.cycles} onChange={n=>{play(false);move(nsOf(n,chosen))}}/> 拍</label>
        <Select<number> label="播放速度" value={speed} items={[[.1,'0.1×'],[.5,'0.5×'],[1,'1×'],[2,'2×'],[5,'5×']]} onChange={rate}/>
        <button onClick={focusTile}><LocateFixed size={15}/>聚焦当前块</button>
      </div>
      <div className="timing-events">{SLOTS.map(key=>{
        const plan=sim[key],info=inspect(plan,cycleOf(now,plan)),b=info.tile
        return <button key={key} className="ghost" onClick={()=>move(now,key)}><b className={key}>{key.toUpperCase()} · {fmt(info.cycle)} 拍</b>
          <span>{info.event}</span>{info.cycle<plan.summary.activeCycles&&<small>块 {fmt(b.id+1)} · {b.rows}×{b.cols} · K{b.ki} / N{b.ni}{info.writing?' · 写槽 '+info.writing.bank:''}</small>}</button>
      })}</div>
      <div className="attribution">
        <div className="line"><b className={who.delayed?'warn':slot}>{slot.toUpperCase()}　{who.event}</b>
          {who.remaining>0&&<button className="ghost" onClick={()=>{play(false);move(nsOf(who.until,chosen))}}>跳到第 {fmt(who.until)} 拍 · 还剩 {fmt(who.remaining)} 拍 <SkipForward size={14}/></button>}</div>
        <p>资源占用　{who.owner}　 /　{who.delayed?'等待请求':'当前请求'}　{who.request}</p>
        <p className="hint">{who.reason}</p>
      </div>
    </div>}
    <div className="plot">
      <div className="ruler-area" ref={ref}>
        {ticks.map((tick,i)=>{
          const offset=tick-view.start
          const label=relative?'+'+compact(Math.max(0,offset),3):compact(tick,3)
          const limit=Math.min(width,Math.max(42,label.length*8+25))
          const left=width*offset/view.span
          const shift=clamp(-limit/2,-left,width-left-limit)
          return <div className="tick" key={i} style={{left:xp(tick)+'%'}}><span title={timeLabel(tick)} style={{transform:`translateX(${shift}px)`}}>{label} ns</span></div>
        })}
        {pos>=-0.001&&pos<100.001&&<div className="needle" style={{left:pos+'%'}}>
          <span style={{transform:pos>90?'translateX(-99%)':pos<10?'none':undefined}}>{timeLabel(now)}</span>
        </div>}
      </div>
      {SLOTS.map(side=>{
        const plan=sim[side]
        return <div key={side} className="plot-row">
          <button className="row-name" aria-label={'以 '+side.toUpperCase()+' 步进'} aria-pressed={side===slot}
            title={'切换步进时钟到 '+side.toUpperCase()+' · '+plan.p.name}
            onClick={()=>{move(now,side);show(true)}}>
            <b className={'bg-'+side}>{side.toUpperCase()}</b><span>{plan.p.name||'方案 '+side.toUpperCase()}</span>
          </button>
          <div className="lane-keys"><span>写入</span><span>计算</span></div>
          <div className="lanes" role="slider" aria-label={side.toUpperCase()+' 排程时间'} aria-valuemin={0} aria-valuemax={total} aria-valuenow={now}
            aria-valuetext={timeLabel(now)} tabIndex={0} onFocus={()=>{if(side!==slot)move(now,side)}}
            onPointerDown={e=>scrub(e,side)} onPointerMove={e=>scrub(e,side)} onDoubleClick={()=>{setScale(scale*4);show(true)}}>
            <Bars plan={plan} view={view} width={width} slot={side}/>
          </div>
        </div>
      })}
    </div>
    <div className="overview-row"><span>{dense?'聚合视图':'全局视图'}</span>
      <div className="overview" onPointerDown={pan} onPointerMove={pan} title="拖动定位 · 双击恢复全景" onDoubleClick={()=>setScale(1)}>
        {SLOTS.map(side=><div key={side} className={'overview-fill bg-'+side} style={{width:100*sim[side].summary.ns/total+'%'}}/>)}
        <i style={{left:100*view.start/total+'%',width:100/scale+'%'}}/>
        <b style={{left:100*now/total+'%'}}/>
      </div>
    </div>
    {relative&&<small>刻度相对窗口左端，起点 {timeLabel(view.start)}</small>}
    {(dense||SLOTS.some(side=>{const t=sim[side].summary.time;return t.conflict||t.prefill||t.extra||t.repair||t.psumWrite||t.drain||t.starved}))&&
      <div className="strip-note">{dense?'缩放以查看单块事件 · ':''}<span>预取 / 写回</span><span>冲突 / 净等待</span><button className="ghost" onClick={()=>show(!detail)}>{detail?'收起事件':'查看资源占用'}</button></div>}
  </section>
}
