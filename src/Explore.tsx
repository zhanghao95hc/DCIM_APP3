import {useEffect,useMemo,useRef,useState} from 'react'
import {ArrowDownToLine,Play} from 'lucide-react'
import {atScan,axes,axisBounds,commonAxis,generateScan,sweep} from './engine/analysis.ts'
import type {Axis,Scan} from './engine/analysis.ts'
import {scanPair,type Boundary} from './engine/boundaries.ts'
import type {Config,Slot} from './engine/config.ts'
import {SLOTS} from './engine/config.ts'
import type {Simulation} from './engine/timing.ts'
import {classify,enumerateSpace,goals,inverse,noLimits} from './engine/explore.ts'
import type {Study} from './engine/workspace.ts'
import type {Goal,Limits} from './engine/explore.ts'
import {BatchView} from './Workloads.tsx'
import {Chart} from './Chart.tsx'
import type {Mark} from './Chart.tsx'
import {ABTable,Badge,Field,Help,Message,NumberBox,Segments,Select,Toolbar,ValueList} from './ui.tsx'
import {bytesLabel,csvFile,energyLabel,eq,errText,fmt,stamp,timeLabel} from './util.ts'
import './explore.css'

export const expTabs=[['scan','反例扫描'],['front','Pareto 前沿'],['inverse','PPA 反推'],['batch','批量负载']] as const
export type ExpTab=typeof expTabs[number][0]
export type ExploreProps={
  arrange:(boundary:Boundary)=>void;study:Study;adjust:(s:Partial<Study>)=>void
  c:Config;sim:Simulation;tab:ExpTab;setTab:(v:ExpTab)=>void;load:(c:Config)=>void
  scan:Scan;setScan:(s:Scan)=>void;batchText:string;setBatch:(text:string)=>void
}
export type Table={name:string;rows:unknown[][]}
type WithCSV=ExploreProps&{publish:(table:Table|null)=>void}
export function Explore(props:ExploreProps) {
  const [table,provide]=useState<Table|null>(null)
  const {tab,setTab}=props
  return <>
    <Toolbar items={expTabs} current={tab} onChange={setTab}>
      <button disabled={!table} onClick={()=>table&&csvFile(table.name+'-'+stamp(),table.rows)}><ArrowDownToLine size={16}/>导出 CSV</button>
    </Toolbar>
    <div className="work-scroll" key={tab}>
      {tab==='scan'?<ScanView {...props} publish={provide}/>:tab==='front'?<Pareto {...props} publish={provide}/>:
        tab==='inverse'?<Inverse {...props} publish={provide}/>:<BatchView {...props} publish={provide}/>}
    </div>
  </>
}
function SidePicker({side,choose}:{side:Slot;choose:(s:Slot)=>void}){
  return <Segments<Slot> label="扫描方案" value={side} onChange={choose} items={[[ 'a','A'],['b','B']]}/>
}
function ScanView({c,scan,setScan,load,publish,arrange}:WithCSV){
  const [form,update]=useState(scan)
  const [at,pick]=useState<number|null>(null)
  const [revision,rev]=useState(0)
  const [page,paginate]=useState(0)
  const [order,sort]=useState(1)
  const dirty=!eq(form,scan)
  const result=useMemo(()=>{
    try{
      const {points,changes}=sweep(c,scan)
      const marks:Mark[]=points.flatMap((p,i)=>SLOTS.map(side=>({
        x:p.x,y:side==='a'?p.at:p.bt,index:i,kind:side,info:side.toUpperCase()+'  '+timeLabel(side==='a'?p.at:p.bt,true)
      })))
      const key=axes[scan.axis].split(' ·')[0]
      return {points,changes,marks,key}
    }catch(e){return errText(e)}
  },[c,scan,revision])
  const tbl=useRef<HTMLDivElement>(null)
  useEffect(()=>{
    publish(typeof result==='string'?null:{name:'反例扫描',rows:[
      [axes[scan.axis], 'A_cycles','B_cycles','A_ns','B_ns','领先方案','差值_ns','未满足条件'],
      ...result.points.map(p=>[p.x,p.a,p.b,p.at,p.bt,p.verdict,p.gap,p.issues.join(' / ')])
    ]})
    pick(null);paginate(0);sort(1)
  },[result,publish,scan])
  const [min,max]=axisBounds(form.axis)
  const common=commonAxis(form.axis)
  const controls=<div className="scan-form">
    <div className="field-inline"><b>扫描变量</b>
      <Select<Axis> label="扫描变量" value={form.axis} items={Object.entries(axes).map(([id,label])=>[id as Axis,label] as const)}
        onChange={axis=>update(generateScan(axis,c,form.side))}/>
    </div>
    {!common&&<SidePicker side={form.side} choose={s=>update(generateScan(form.axis,c,s))}/>}
    {([['lo','从'],['hi','至'],['step','步长']] as const).map(([key,title])=>
      <label key={key}>{title}<NumberBox label={'扫描'+title} value={form[key]} min={key==='step'?1:min} max={max}
        onChange={n=>update({...form,[key]:n})}/></label>)}
    <button className="primary" onClick={()=>{setScan(form);rev(n=>n+1);tbl.current?.scrollTo(0,0)}}><Play fill="currentColor" size={15}/>开始扫描</button>
  </div>
  if(typeof result==='string')return <div className="stack">{controls}<Message error>{result}</Message></div>
  const {points,marks,changes,key}=result
  const idx=Math.min(points.length-1,at??changes[0]?.after??0)
  const selected=points[idx],first=changes[0],size=60
  const shown=points.map((_,i)=>order===1?i:points.length-1-i).slice(page*size,(page+1)*size)
  const apply=(x:number)=>load(atScan(c,scan,x))
  const point=(index:number)=>{
    pick(index)
    const row=order===1?index:points.length-1-index
    paginate(Math.floor(row/size))
    requestAnimationFrame(()=>{
      const container=tbl.current
      const current=container?.querySelector<HTMLTableRowElement>('tr.selected')
      if(!container||!current)return
      if(current.offsetTop+current.offsetHeight>container.scrollTop+container.clientHeight||current.offsetTop<container.scrollTop+40)
        container.scrollTop=current.offsetTop-container.clientHeight/2
    })
  }
  const currentChange=changes.find(k=>k.after===idx||k.before===idx)??first
  const warnings=points.filter(p=>p.issues.length).length
  return <div className="stack scan-pane">
    {controls}
    {dirty&&<Message>扫描范围已修改，下方仍为上次范围。点击“开始扫描”更新结果。</Message>}
    {(c.shape.kind==='Conv2D'||c.shape.kind==='Depthwise')&&['m','k','n'].includes(scan.axis)&&
      <Message>按等效 GEMM 形状扫描，载入后会切换为展开后的矩阵任务。</Message>}
    <section className="panel analysis-plot">
      <div className="chart-body">
        <div className="legend-line"><h2>冷启动耗时</h2>
          {SLOTS.map(s=><span key={s}><Badge slot={s}/>{s.toUpperCase()} {c[s].name}</span>)}</div>
        <Chart marks={marks} xLabel={key} yLabel="耗时 ns" line selected={idx} choose={point} size={232}/>
      </div>
      <div className="chart-aside">
        <h3>{at===null?'首次反转':'所选条件'}</h3>
        <strong>{first||at!==null?key+' = '+fmt(selected.x):'未发现'}</strong>
        <hr/>
        {at===null&&first?<>{[first.before,first.after].map(i=>
          <button className="ghost" key={i} onClick={()=>point(i)}>{key} = {fmt(points[i].x)} · {points[i].verdict} 领先</button>)}</>:
          <><span>{selected.issues.length?'超出约束':selected.win?selected.verdict+' 领先 '+timeLabel(selected.gap):'耗时相同'}</span>
          <small>{selected.issues.join(' · ')||`范围内有 ${changes.length} 处反转`}</small></>}
        <button className="take" onClick={()=>apply(selected.x)}>载入实验</button>
      </div>
    </section>
    {warnings>0&&<Message>{warnings} 个点不满足约束。图中保留其时延以便检查，反转只在连续可行区间内判断。</Message>}
    <section className="panel result-panel">
      <div className="line"><h2>扫描结果</h2>
        {changes.length>1&&<Select<number> label="反转位置" items={changes.map((r,i)=>[r.after,`反转 ${i+1} · ${key} ${points[r.after].x}`] as const)}
          value={currentChange.after} onChange={point}/>}
        {currentChange&&!dirty&&<button className="text-link" onClick={()=>arrange(scanPair(c,scan,points[currentChange.before].x,points[currentChange.after].x))}>验证反转两侧 · {key} {points[currentChange.before].x} / {points[currentChange.after].x}</button>}
        <Pager size={size} page={page} total={points.length} set={n=>{paginate(n);tbl.current?.scrollTo(0,0)}}/>
      </div>
      <div className="table-wrap" ref={tbl}><table className="data scan-data"><thead><tr>
        <th><button className="ghost" aria-label="切换排列顺序" onClick={()=>{sort(-order);paginate(0)}}>{key} {order===1?'↑':'↓'}</button></th>
        <th>A 拍数</th><th>B 拍数</th><th>A 耗时 ns</th><th>B 耗时 ns</th><th>领先方案</th><th>载入</th>
      </tr></thead><tbody>
        {shown.map(i=>{
          const r=points[i]
          return <tr key={i} onClick={()=>point(i)} className={'clickable '+(idx===i?'selected':'')}>
            <td>{fmt(r.x)}</td><td>{fmt(r.a)}</td><td>{fmt(r.b)}</td><td>{fmt(r.at,3,3)}</td><td>{fmt(r.bt,3,3)}</td>
            <td className={r.win||(r.issues.length?'warn':'')} title={r.issues.join('，')}>{r.verdict}</td>
            <td><button className="text-link" aria-label={'载入 '+key+' '+r.x} onClick={e=>{e.stopPropagation();apply(r.x)}}>载入</button></td>
          </tr>
        })}
      </tbody></table></div>
    </section>
  </div>
}
export function Pager({total,page,size,set}:{total:number;page:number;size:number;set:(n:number)=>void}){
  if(total<=size)return null
  return <div className="actions pager"><button onClick={()=>set(page-1)} disabled={page<=0}>上一页</button>
    <small>{page+1} / {Math.ceil(total/size)}</small><button onClick={()=>set(page+1)} disabled={page>=Math.ceil(total/size)-1}>下一页</button></div>
}
function LimitsForm({value,change}:{value:Limits;change:(v:Limits)=>void}){
  return <div className="limits">
    {([['ns','时延上限 ns'],['tops','最低 TOPS'],['nj','能量上限 nJ'],['area','面积上限 mm²']] as const).map(([key,title])=>
      <Field title={title} key={key}><NumberBox label={title} min={0} max={1e12} decimals={8} step={key==='area'||key==='tops'?.001:1}
        value={value[key]} onChange={n=>change({...value,[key]:n})}/></Field>)}
  </div>
}
function Pareto({c,load,publish,study,adjust}:WithCSV){
  const {side,space,limits,goals:axes,all}=study
  const [fields,edit]=useState(space)
  const set=(side:Slot)=>adjust({side}),apply=(space:Study['space'])=>adjust({space})
  const budget=(limits:Limits)=>adjust({limits}),choose=(goals:Study['goals'])=>adjust({goals}),triple=(all:boolean)=>adjust({all})
  const [scope,filter]=useState('front')
  const [sel,select]=useState<number|null>(null)
  const [page,turn]=useState(0)
  const [x,y]=axes.split(',') as [Goal,Goal]
  const raw=useMemo(()=>{try{return enumerateSpace(c,side,space,limits)}catch(e){return errText(e)}},[c,side,space,limits])
  const rows=useMemo(()=>typeof raw==='string'?[]:classify(raw,x,y,all),[raw,x,y,all])
  const valid=rows.filter(r=>!r.reasons.length),front=valid.filter(p=>p.front)
  const shown=rows.filter(p=>scope==='all'||(scope==='valid'?!p.reasons.length:p.front))
  const row=rows.find(p=>p.id===sel)||front[0]||rows[0]
  const marks=useMemo(()=>rows.map(r=>({x:r[x],y:r[y],index:r.id,
    kind:r.reasons.length?'bad' as const:r.front?'b' as const:'weak' as const,
    info:fmt(r[x],5)+' / '+fmt(r[y],5)})).sort((a,b)=>Number(a.kind==='b')-Number(b.kind==='b')),[rows,x,y])
  const size=36
  useEffect(()=>{
    turn(0);select(null)
    publish(rows.length?{name:'Pareto',rows:[
      ['编号','行','列','数据流','双槽','II','写入 B/拍','耗时 ns','能量 nJ','面积 mm²','存储 B','有效 TOPS','前沿','约束'],
      ...rows.map(r=>[r.id+1,r.chip.rows,r.chip.cols,r.chip.flow,r.chip.dual,r.chip.ii,r.chip.write,r.ns,r.nj,r.area,r.byte,r.tops,r.front,r.reasons.join(' / ')])
    ]}:null)
  },[rows,publish])
  function take(id:number){
    const r=rows.find(p=>p.id===id)!
    load({...c,[side]:{...r.chip,name:'候选 '+(id+1)}})
  }
  return <div className="stack">
    <div className="line"><div className="actions"><h2>候选空间</h2><SidePicker side={side} choose={set}/>
      <Help title="Pareto 筛选规则"><p>固定所选方案的频率、工况、端口和单价，枚举行列、II、写入字节数、数据流与缓冲方式。用逗号分隔候选值。II 按自定义实现估计，不推断其可达频率。</p>
        <p>仅在可行方案之间比较。默认同时最小化图中两个指标。三目标模式同时比较耗时、能量和面积。数值完全相同的候选均保留。</p><p>0 表示不限。标称频率固定的面积、能耗均为模型估算，候选还需综合和仿真验证。</p></Help></div>
      <button className="primary" onClick={()=>apply({...fields})}><Play size={15} fill="currentColor"/>枚举候选</button></div>
    <div className="limits">
      {([['rows','行 rK'],['cols','列 rN'],['ii','启动间隔 II'],['write','写入 B/拍']] as const).map(([k,t])=>
        <Field key={k} title={t}><input aria-label={'候选'+t} value={fields[k]} maxLength={200} onChange={e=>edit({...fields,[k]:e.target.value})}/></Field>)}
    </div>
    <div className="actions">
      <Select<'both'|'fixed'> label="枚举数据流" items={[[ 'both','WS 与 OS'],['fixed','固定数据流']]} value={fields.flow} onChange={flow=>edit({...fields,flow})}/>
      <Select<'both'|'fixed'> label="枚举缓冲" items={[[ 'both','单槽与双槽'],['fixed','固定缓冲']]} value={fields.dual} onChange={dual=>edit({...fields,dual})}/>
      <Select<typeof axes> label="目标指标" items={[[ 'ns,nj','时延 × 能量'],['ns,area','时延 × 面积'],['nj,area','能量 × 面积']]} value={axes} onChange={choose}/>
      <label><input type="checkbox" checked={all} onChange={e=>triple(e.target.checked)}/> 三目标筛选</label>
    </div>
    <details className="bounds"><summary>约束条件 · 0 表示不限</summary><LimitsForm value={limits} change={budget}/></details>
    {!eq(fields,space)&&<Message>候选范围已修改，点击“枚举候选”更新结果。</Message>}
    {typeof raw==='string'?<Message error>{raw}</Message>:<>
      <section className="panel analysis-plot">
        <div className="chart-body"><div className="legend-line"><h3>{rows.length} 个候选</h3>
          <span className="b">前沿 {front.length}</span><span className="muted">被支配 {valid.length-front.length}</span><span className="warn">超限 {rows.length-valid.length}</span></div>
          <Chart marks={marks} xLabel={goals[x]} yLabel={goals[y]} selected={row.id} choose={select}/>
        </div>
        <div className="chart-aside">
          <h3>候选 {row.id+1} · {row.chip.flow}</h3>
          <span>{row.chip.rows}×{row.chip.cols} · II {row.chip.ii} · {row.chip.write} B/拍</span>
          <span>{timeLabel(row.ns)} · {energyLabel(row.nj*1000)}</span>
          <small>{fmt(row.area,6)} mm² · {bytesLabel(row.byte)}</small>
          <small className={row.reasons.length?'warn':row.front?'b':''}>{row.reasons.join('、')||(row.front?'位于前沿':'存在更优候选')}</small>
          <button className="take" onClick={()=>take(row.id)}>载入方案 {side.toUpperCase()}</button>
        </div>
      </section>
      <div className="line">
        <Segments<string> label="候选范围" value={scope} items={[[ 'front','仅前沿'],['valid','所有可行'],['all','全部']]} onChange={v=>{filter(v);turn(0)}}/>
        <Pager total={shown.length} size={size} page={page} set={turn}/>
      </div>
      {!shown.length?<Message>当前没有符合条件的候选。可查看全部方案的超限原因。</Message>:
      <div className="table-wrap"><table className="data"><thead><tr>{['编号','几何','数据流','槽','II','B/拍','耗时 ns','能量 nJ','面积 mm²','状态',''].map(t=><th key={t}>{t}</th>)}</tr></thead>
        <tbody>{shown.slice(page*size,(page+1)*size).map(r=><tr key={r.id} className={'clickable '+(row.id===r.id?'selected':'')} onClick={()=>select(r.id)}>
          <td>{r.id+1}</td><td>{r.chip.rows}×{r.chip.cols}</td><td>{r.chip.flow}</td><td>{r.chip.dual?2:1}</td><td>{r.chip.ii}</td><td>{r.chip.write}</td>
          <td>{fmt(r.ns,3)}</td><td>{fmt(r.nj,5)}</td><td>{fmt(r.area,6)}</td>
          <td className={r.reasons.length?'warn':r.front?'b':''}>{r.reasons.join('、')||(r.front?'前沿':'被支配')}</td>
          <td><button className="text-link" onClick={()=>take(r.id)}>载入</button></td>
        </tr>)}</tbody></table></div>}
    </>}
  </div>
}
function Inverse({sim,publish,study,adjust}:WithCSV){
  const limits=study.inverse,set=(inverse:Limits)=>adjust({inverse})
  const result=useMemo(()=>({a:inverse(sim.a,limits),b:inverse(sim.b,limits)}),[sim,limits])
  const rows=useMemo<[string,(s:Slot)=>string][]>(
    ()=>[
      ['当前约束',s=>result[s].reasons.join(' · ')||'满足'],
      ['实际时延上限',s=>result[s].finite?timeLabel(result[s].timeLimit):'不限'],
      ['最低频率 MHz',s=>fmt(result[s].minMHz,5)],
      ['最多总拍数',s=>fmt(result[s].maxCycles)],
      ['富余拍数',s=>fmt(result[s].margin)],
      ['允许最大 II',s=>result[s].maxII?.toString()??(result[s].finite?'无解':'不限')],
      ['最低写入 B/拍',s=>result[s].minWrite?.toString()??(result[s].finite?'无解':'不限')],
      ['MAC 剩余预算',s=>limits.nj?energyLabel(result[s].availablePJ!):'不限'],
      ['基准 MAC 单价上限 pJ',s=>fmt(result[s].maxMac,6)],
      ['静态功率上限 mW',s=>fmt(result[s].maxLeak,5)],
      ['面积余量 mm²',s=>fmt(result[s].areaLeft,7)],
      ['存储余量 B',s=>fmt(result[s].byteLeft)]
    ],[limits,result])
  useEffect(()=>{publish({name:'PPA反推',rows:[['项目','A','B'],...Object.entries(limits).map(([k,v])=>[k,v,v]),...rows.map(([name,f])=>[name,f('a'),f('b')])]})},[limits,rows,publish])
  return <div className="stack">
    <div className="line"><h2>从目标反推设计条件</h2><button onClick={()=>set(noLimits)}>解除约束</button></div>
    <LimitsForm value={limits} change={set}/>
    <div className="paired inverse">
      <div className="panel"><ABTable className="results" rows={rows}/></div>
      <div className="block">
        <div className="panel prose"><h3>先看哪些条件决定可行性</h3>
          {SLOTS.map(s=><div key={s}><b className={s}>{s.toUpperCase()} · {sim[s].p.name}</b>
            <ValueList rows={[
              ['当前耗时',timeLabel(sim[s].summary.ns)],['有效吞吐',fmt(sim[s].summary.tops,6)+' TOPS'],
              ['总能量',energyLabel(sim[s].summary.totalPJ)],['存储占用',bytesLabel(sim[s].summary.memory)]
            ]}/></div>)}
        </div>
        <div className="prose hint"><p>0 表示不设限。时延取外部期限和吞吐要求中更严格的一个。负数表示现状已经超出预算。</p>
          <p>每次只改变一个条件。最大 II 在 1–256 内穷举，最低写入在 1–4,096 B/拍内求解，两项只约束耗时。单价与静态功率上限分别扣除其余能量，不能同时用满。</p>
          <p>面积与能量采用开销明细页的校准参数。这里固定每拍带宽，不外推工艺、电压与频率的关系。</p></div>
      </div>
    </div>
  </div>
}
