import {useState,useEffect,useMemo} from 'react'
import {ArrowUpRight,FileText,Download,ArrowRight,ArrowDown,SlidersHorizontal} from 'lucide-react'
import type {Slot,Config} from './engine/config.ts'
import {SLOTS} from './engine/config.ts'
import {inspect} from './engine/timing.ts'
import type {Simulation,Plan,Summary} from './engine/timing.ts'
import {challenge,explainBalance,headline,latencyKeys,ioKeys,areaKeys,energyKeys,propose,targetText} from './engine/analysis.ts'
import type {Scenario} from './engine/analysis.ts'
import {ABTable,Badge,Dialog,Help,Message,NumberBox,Segments,Toolbar,ValueList} from './ui.tsx'
import {Coefficients} from './Inspector.tsx'
import {Timeline} from './Timeline.tsx'
import type {Study} from './engine/workspace.ts'
import {stress} from './engine/review.ts'
import {bankState,cycleAt} from './engine/attribution.ts'
import {bytesLabel,fmt,timeLabel,energyLabel,other,csvFile,stamp} from './util.ts'

export const labTabs=[['time','时序对比'],['path','数据通路'],['cost','开销明细']] as const
export type LabTab=typeof labTabs[number][0]
export type Scene={c:Config;sim:Simulation;base:Simulation;draft:Config;mode:Scenario}
export function CompareBand({sim}:{sim:Simulation}){
  const winner=sim.delta.winner
  return <div className="panel compare-band" data-testid="comparison">
    {SLOTS.map(side=>{
      const {p,summary:r}=sim[side]
      return <div key={side} className="compare-item">
        <h3 title={p.name}><Badge slot={side}/><span>{side.toUpperCase()} {p.name}</span></h3>
        <strong className="hero-number" data-testid={'duration-'+side}>{timeLabel(r.ns,true)}</strong>
        <span>{fmt(r.cycles)} 拍 · {fmt(p.freq,3)} MHz</span>
      </div>
    })}
    <div className="compare-item" aria-live="polite" title={headline(sim)}>
      <h3>{sim.issues.length?'未满足约束':!winner?'时延持平':winner.toUpperCase()+' 领先'}</h3>
      <strong className={'hero-number '+(sim.issues.length?'warn':winner||'')} data-testid="gap">{timeLabel(sim.delta.gap,true)}</strong>
      <span title="相对较慢方案的耗时缩短比例">{sim.issues.length?'仅显示模型差值':fmt(sim.delta.percent,2,2)+'%'}</span>
    </div>
  </div>
}
export function Lab({scene,tab,setTab,tryMode,explore,exportReport,change,study,adjust,arrange}:{
  study:Study;adjust:(s:Partial<Study>)=>void;arrange:()=>void
  scene:Scene;tab:LabTab;setTab:(v:LabTab)=>void;tryMode:(v:Scenario)=>void;explore:()=>void;exportReport:()=>void;change:(c:Config)=>void
}){
  const {sim,base,draft,mode}=scene,d=base.delta
  const [cursor,seek]=useState<{slot:Slot;t:number}>({slot:'a',t:Math.min(640,sim.a.summary.ns*.5)})
  const [costs,setCosts]=useState(false)
  const [stressOpen,open]=useState(false)
  const {edge,edgeLabel,flip,flipLabel}=challenge(draft,base)
  const winner=d.winner
  useEffect(()=>{
    seek(old=>old.t<=Math.max(sim.a.summary.ns,sim.b.summary.ns)?old:{...old,t:0})
  },[sim])
  return <>
    <Toolbar items={labTabs} current={tab} onChange={setTab}><button onClick={exportReport}><FileText size={17}/>导出报告</button></Toolbar>
    <div className="work-scroll" key={tab}><div className={'stack lab '+tab}>
      <CompareBand sim={sim}/>
      {sim.issues.length>0&&<Message error>{sim.issues.join(' · ')}</Message>}
      {mode!=='original'&&<div className="preview-notice"><span>正在试算 {mode==='edge'?edgeLabel:flipLabel}。左侧显示原始参数。</span><button onClick={()=>tryMode('original')}>恢复原排程</button>
        <button onClick={()=>change(scene.c)}>应用到参数</button></div>}
      {tab==='time'?<>
        <Timeline sim={sim} cursor={cursor} setCursor={seek}/>
        <section className="panel conclusions">
          <div><div className="line"><h3>反转条件</h3><button className="ghost range-link" disabled={!!sim.issues.length} onClick={()=>open(true)}>波动分析 <ArrowUpRight size={15}/></button></div>
            <div className="reverse-title">{base.issues.length?'先修正约束':winner?<>{winner.toUpperCase()} 再等 <em>{fmt(d.loss)}</em> 拍，{other(winner).toUpperCase()} 反超</>:'任一侧再等 1 拍即落后'}</div>
            <div className="actions scenarios">
              <button className={mode==='original'?'accent':''} onClick={()=>tryMode('original')}>原排程</button>
              {edge&&<button className={mode==='edge'?'accent':''} onClick={()=>tryMode('edge')}>{edgeLabel}</button>}
              {flip&&<button className={mode==='flip'?'accent':''} onClick={()=>tryMode('flip')}>{flipLabel}</button>}
            </div>
            <div className="muted">{targetText(sim.delta)}{!flip&&!base.issues.length?' · 超出可试算上限':''}</div>
          </div>
          <div><h3>下一步验证</h3><p>{propose(sim).text}</p><div className="actions next-steps"><button className="text-link" onClick={explore}>{mode==='original'?'查看反例':'应用并扫描试算值'} <ArrowUpRight size={18}/></button>
            <button className="ghost" disabled={!!sim.issues.length} onClick={arrange}>安排验证 <ArrowRight size={16}/></button></div></div>
        </section>
      </>:tab==='path'?<>
        <DataPath sim={sim} cursor={cursor} seek={seek}/>
        <Timeline sim={sim} cursor={cursor} setCursor={seek}/>
      </>:<Costs sim={sim} edit={()=>setCosts(true)}/>}
    </div></div>
    {costs&&<Dialog title="面积与能量校准" close={()=>setCosts(false)}><Coefficients c={draft} change={change}/></Dialog>}
    {stressOpen&&<StressDialog sim={sim} study={study} adjust={adjust} close={()=>open(false)}/>}
  </>
}

function StressDialog({sim,study,adjust,close}:{sim:Simulation;study:Study;adjust:(v:Partial<Study>)=>void;close:()=>void}){
  const {a,b}=sim
  const r=stress({ac:a.summary.cycles,bc:b.summary.cycles,af:a.p.freq,bf:b.p.freq},study.margin,study.wait)
  const min=Math.min(r.a.min,r.b.min),max=Math.max(r.a.max,r.b.max)
  const where=(ns:number)=>((ns-min)/(max-min||1))*100
  return <Dialog title="频率与净等待波动" close={close}>
    <p>对当前排程独立改变两侧的时钟与净等待。变化范围会保存到快照及评审报告。</p>
    <div className="cols2">
      <label>频率上下浮动 %<NumberBox label="频率上下浮动" value={study.margin} min={0} max={99} decimals={3} step={.1} onChange={margin=>adjust({margin})}/></label>
      <label>最多额外等待拍数<NumberBox label="最多额外等待" value={study.wait} min={0} max={1e9} onChange={wait=>adjust({wait})}/></label>
    </div>
    <h2 className={r.text.includes('始终')?'b':'warn'}>{r.text}</h2>
    {SLOTS.map(k=><div key={k} className="block">
      <div className="line"><b className={k}>{k.toUpperCase()}　{sim[k].p.name}</b><span>{k==='a'?r.aText:r.bText}</span></div>
      <div className="interval-track"><i className={'bg-'+k} style={{left:where(r[k].min)+'%',width:(where(r[k].max)-where(r[k].min))+'%'}}/></div>
    </div>)}
    <p className="hint">横轴共用同一时间范围。最快时间取最高频率和零新增等待，最慢时间取最低频率及全部新增等待。只有最慢一端仍早于另一方案的最快一端才算始终领先。这是区间检查，不估计概率。</p>
  </Dialog>
}
function DataPath({sim,cursor,seek}:{sim:Simulation;cursor:{slot:Slot;t:number};seek:(c:{slot:Slot;t:number})=>void}){
  const {slot,t}=cursor,p=sim[slot],r=p.summary,c=p.p
  const cycle=cycleAt(t,p)
  const {tile:b,event,phase,vec,writing,running}=inspect(p,cycle)
  const active=cycle<r.activeCycles
  const step=(id:number)=>seek({slot,t:p.tileAt(id).ready*1000/c.freq})
  const weight=writing?'写入块 '+fmt(writing.id+1):'当前无写入'
  const bank=(i:number)=>{
    const {state,filled,tile}=bankState(p,cycle,i)
    return <div className={'bank '+state} key={i} title={tile<0?'空闲':'权重块 '+(tile+1)}>
      <div><b>槽 {i}</b><small>{state==='writing'?'写入 '+fmt(filled*100)+'%':state==='using'?'计算中':state==='ready'?'已就绪':'空闲'}</small></div>
      <div className="bits-grid" aria-hidden>{Array.from({length:80},(_,j)=><i key={j} style={{opacity:j<filled*80?1:.17}}/>)}</div>
      <small>{c.rows} × {c.cols} · {c.cell}</small>
    </div>
  }
  return <section className={'panel datapath scheme-'+slot}>
    <div className="line"><h2>数据通路</h2><div className="actions">
      <Segments<Slot> label="查看方案" value={slot} items={[[ 'a','A 方案'],['b','B 方案']]} onChange={v=>seek({slot:v,t})}/>
      <span>第 {fmt(cycle)} 拍 · <b className={slot}>{event}</b></span>
    </div></div>
    <div className="circuit">
      <div className="node-column">
        <div className={'node '+(writing?'running':'')}>权重写口 · {c.write} B/拍<small>{weight}</small></div><ArrowDown/>
        <div className="banks">{bank(0)}{c.dual&&bank(1)}</div>
      </div>
      <ArrowRight/>
      <div className="node-column">
        <div className={'node '+(running||event==='输入预取'?'running':'')}>INT{p.s.bits} 输入 <small>{vec>=0?'发出序号 '+(vec+1)+' / '+b.issued:'每块 '+fmt(b.vectors)+' 个向量'}</small></div><ArrowDown/>
        <div className={'node '+(running?'running':'')}>乘积阵列 · {b.rows} × {b.cols}<small>{phase>=0?'向量内偏移 '+phase+' 拍':'II '+c.ii+' 拍'}</small></div>
      </div>
      <ArrowRight/>
      <div className="node-column">
        <div className={'node '+(running?'running':'')}>{c.tree==='binary'?'二叉归约树':'压缩归约树'}<small>{c.stages} 级附加流水</small></div>
        <ArrowDown/>
        <div className={'node '+(event.includes('冲突')?'stall':event.includes('PSUM')||running?'running':'')}>
          {r.g.acc} b 部分和<small>{c.flow==='OS'?'输出驻留':c.psPort==='shared'?'共享端口':'独立端口'}</small>
        </div>
      </div>
      <ArrowRight/>
      <div className={'node output '+(event==='输出结果'?'running':'')}>结果<small>{b.cols} 列</small></div>
    </div>
    <div className="tile-position"><label>权重块 <NumberBox label="定位权重块" value={b.id+1} min={1} max={r.count} onChange={n=>step(n-1)}/> / {fmt(r.count)}</label>
      <span>{active?`G${b.group} · K [${b.ki*c.rows}, ${b.ki*c.rows+b.rows}) · N [${b.ni*c.cols}, ${b.ni*c.cols+b.cols}) · M [${b.startM}, ${b.startM+b.vectors})`:'有效计算已结束'}</span>
      <small>首结果延迟 {b.first} 拍</small>
    </div>
  </section>
}
function table<K extends keyof Summary>(title:string,sim:Simulation,key:K,keys:Record<string,string>,format:(n:number)=>string){
  return <div className="panel" key={title}><h3>{title}</h3><ABTable className="results" rows={Object.entries(keys).map(([id,text])=>
    [text,side=>format((sim[side].summary[key] as unknown as Record<string,number>)[id])])}/></div>
}
function Costs({sim,edit}:{sim:Simulation;edit:()=>void}){
  const [slot,set]=useState<Slot>('a')
  const plan=sim[slot],r=plan.summary
  const [index,select]=useState(0)
  const i=Math.min(index,r.count-1)
  const b=useMemo(()=>plan.tileAt(i),[plan,i])
  const rows:[string,(p:Plan)=>string][]=[
    ['总能量',p=>energyLabel(p.summary.totalPJ)],
    ['估计面积',p=>fmt(p.summary.mm2,6)+' mm²'],
    ['平均功率',p=>fmt(p.summary.totalPJ/p.summary.ns,3)+' mW'],
    ['有效吞吐',p=>fmt(p.summary.tops,6)+' TOPS'],
    ['等效能效',p=>p.summary.ee===null?'—':fmt(p.summary.ee,3)+' TOPS/W'],
    ['计算密度',p=>p.summary.density===null?'—':fmt(p.summary.density,3)+' TOPS/mm²'],
    ['权重槽容量',p=>bytesLabel(p.summary.weightStorage)],
    ['中间状态',p=>bytesLabel(p.summary.usedState)],
    ['逻辑 MAC',p=>fmt(p.summary.g.macs)],
    ['发出 MAC 槽位',p=>fmt(p.summary.issuedMac)],
    ['尾块利用率',p=>fmt(p.summary.occupancy*100,2)+'%']
  ]
  const exportTile=()=>{
    const body:unknown[][]=[['scheme','block','group','K_block','N_block','M_start','W_start','W_end','ready','issue','core_end','finish','bank','rows','cols','vectors']]
    for(const side of SLOTS){
      const p=sim[side]
      for(let j=0;j<p.summary.count;j++){
        const tile=p.tileAt(j)
        body.push([side.toUpperCase(),j+1,tile.group,tile.ki,tile.ni,tile.startM,tile.writeStart,tile.writeEnd,tile.ready,tile.ready+tile.issue,tile.ready+tile.done,tile.finish,tile.bank,tile.rows,tile.cols,tile.vectors])
      }
    }
    csvFile('DCIM-逐块事件-'+stamp(),body)
  }
  return <>
    <div className="line"><span className="hint">以下系数为可编辑模型参数，默认值仅作方法演示。
      <Help title="评估边界"><p>从第一块写入到最后一块输出。每次密集 MAC 计两次运算。总耗时按关键路径分解，重叠的等待只计一次。数据流量按真实装载次数累计，包括重复传输。</p>
        <p>能量以每项活动乘指定单价，再加时钟与静态开销。位宽按相对 INT8 的平方缩放，OS 本地部分和按外部单价的 0.25 倍估算。面积采用存储位、算术通路与外围的参数模型。完整公式和假设见导出报告。</p>
        <p>候选结果须在相同条件下进行综合和电路验证。数值验证中的溢出、浮点及故障实验单独计量。</p></Help></span>
      <button onClick={edit}><SlidersHorizontal size={16}/>校准系数</button></div>
    <div className="paired">
      <div className="panel"><h3>资源与效率</h3><ABTable className="results" rows={rows.map(([name,calc])=>[name,s=>calc(sim[s])])}/></div>
      {table('耗时分解 · 拍',sim,'time',latencyKeys,n=>fmt(n))}
      {table('能量分解',sim,'energy',energyKeys,energyLabel)}
      {table('传输量 · 含本地访问',sim,'io',ioKeys,bytesLabel)}
      {table('面积分解 · µm²',sim,'area',areaKeys,n=>fmt(n,2))}
      <div className="panel"><div className="line"><h3>分块核对</h3>
        <Segments<Slot> label="核对方案" value={slot} items={[[ 'a','A'],['b','B']]} onChange={set}/></div>
        <ValueList rows={[
          ['第几块',<NumberBox label="核对权重块" value={i+1} min={1} max={r.count} onChange={n=>select(n-1)}/>],
          ['权重写入',`[${fmt(b.writeStart)}, ${fmt(b.writeEnd)})`],
          ['计算区间',`[${fmt(b.ready+b.issue)}, ${fmt(b.ready+b.done)})`],
          ['结果完成',fmt(b.finish)+' 拍'],['覆盖情况',explainBalance(plan)]
        ]}/></div>
    </div>
    <div className="actions">
      {sim.a.summary.count+sim.b.summary.count<=100000?<button onClick={exportTile}><Download size={17}/>导出逐块事件 CSV</button>:<small>超过 10 万块，保留在线定位。导出明细前请分组。</small>}
      <span className="hint">报表使用当前参数。门控仅改变活动数，压紧同时改变发出向量数。</span>
    </div>
  </>
}
