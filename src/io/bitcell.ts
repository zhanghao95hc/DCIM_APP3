import {unzipSync,strFromU8} from 'fflate'
import {label,numeric,record} from '../engine/config.ts'
import {note,type Note,type Trace} from './evidence.ts'
import {fmt} from '../util.ts'

type Obj=Record<string,unknown>
function optional(x:unknown):Obj{return x&&typeof x==='object'&&!Array.isArray(x)?x as Obj:{}}
function list(x:unknown):Obj[]{return Array.isArray(x)?x.map(record):[]}
function show(v:unknown,d=5){
  if(typeof v==='string')return label(v,500)
  if(typeof v==='number'&&Number.isFinite(v))return Math.abs(v)<1e-4&&v!==0?v.toExponential(5):fmt(v,d)
  if(typeof v==='boolean')return v?'是':'否'
  return '—'
}
const outcome=(val:unknown)=>val===true||val==='pass'?'通过':val===false||val==='fail'?'失效':val==='error'?'求解失败':'未知'
const frac=(v:unknown)=>typeof v==='number'?show(v*100)+'%':'—'
const range=(values:unknown[],min=true)=>{
  const xs=values.filter((v):v is number=>typeof v==='number'&&Number.isFinite(v))
  return !xs.length?'—':show(xs.reduce((a,b)=>min?Math.min(a,b):Math.max(a,b)))
}
export function readZipReport(bytes:Uint8Array){
  if(bytes.length>64*1024**2)throw new Error('压缩文件超过 64 MiB。请直接导入 report.json')
  let found=0,match='',tooBig=false
  const zip=unzipSync(bytes,{filter:f=>{
    if(!/^(?:[^/\\]+\/)?report\.json$/i.test(f.name))return false
    found++
    if(f.originalSize>64*1024**2){tooBig=true;return false}
    match=f.name
    return found===1
  }})
  if(tooBig)throw new Error('解压后的报告超过 64 MiB')
  if(found!==1)throw new Error(found?'压缩包中有多份 report.json，请单独导入':'未找到 report.json。请使用 BitCell Lab 的结果包')
  return JSON.parse(strFromU8(zip[match]).replace(/^\uFEFF/,'')) as unknown
}
function wave(values:unknown,title:string,header:unknown):Trace|undefined{
  if(!Array.isArray(values)||values.length<2||!Array.isArray(header)||header[0]!=='time_ps')return
  const labels=['WLcell_V','SAE_V','sense_V','senseb_V','Q_V','QB_V'].filter(k=>header.includes(k))
  const slots=[0,...labels.map(k=>header.indexOf(k))]
  if(!labels.length)return
  const rows:number[][]=[]
  // Preserve endpoints. This preview does not feed any threshold calculation.
  const n=Math.min(values.length,840)
  for(let i=0;i<n;i++){
    const r=values[Math.round((values.length-1)*i/(n-1))]
    if(!Array.isArray(r)||slots.some(j=>!Number.isFinite(r[j])))return
    const item=slots.map(j=>Number(r[j].toPrecision(8)))
    if(rows.length&&item[0]<rows.at(-1)![0])return
    rows.push(item)
  }
  return {title,unit:'ps',labels,rows}
}
function describe(n:Note,root:Obj,p:Obj,d:Obj){
  const model=typeof root.model==='string'?root.model:p.model
  const tag=(key:string,value:unknown)=>{if(value!=null)n.details.push([key,show(value)])}
  tag('仿真器',root.engine);tag('模型',model);tag('角落',p.corner);tag('标称电压 V',p.vdd)
  tag('标称温度 °C',p.temp);tag('列深',p.columnDepth);tag('电路数',d.deckCount??root.decks)
  tag('导出时间',root.createdAt)
  if(p.vdd==null||p.corner==null||p.temp==null)n.warning+=' 未绑定完整 PVT。'
  n.warning+=' 只用于约束电路实验，不能从这些结果推算完整宏频率。'
  return n
}
function joint(d:Obj,p:Obj,n:Note){
  const cases=list(d.cases)
  if(!cases.length||!cases.some(c=>Array.isArray(c.operations)||c.failures))throw new Error('缺少联合仿真的操作记录')
  const s=optional(d.stats)
  const bad=cases.filter(c=>c.status==='fail'),ok=cases.filter(c=>c.status==='pass').length
  const rest=cases.length-bad.length-ok
  const error=typeof d.errors==='number'?d.errors:Array.isArray(d.errors)?d.errors.length:null
  n.title='联合仿真'+(p.jointMode?' · '+show(p.jointMode):'')
  n.summary=`${cases.length} 个用例，${bad.length} 个设计失效，${rest} 个未判定`
  n.details.push(['用例通过 / 失效 / 未知',`${ok} / ${bad.length} / ${rest}`],['求解错误（报告值）',show(error)])
  if(s.n!=null){
    const total=numeric(s.n,1,1e9,'样本数'),failed=numeric(s.failed,0,total,'失效数')
    const unknown=s.unknown==null?null:numeric(s.unknown,0,total-failed,'未知数')
    n.summary=`${failed} / ${total} 个样本失效 · `+n.summary
    n.details.push(['样本失效 / 未知',`${failed} / ${show(unknown)}`],['报告中的 95% 上界',frac(s.upper95)])
    n.warning='同一样本的多个操作可能共同失败。样本计数沿用原报告，逐用例的失败不能相加为概率。'
    if(Array.isArray(s.pairs)){
      const both=list(s.pairs).filter(row=>Number(row.count)>0).slice(0,12)
      if(both.length)n.details.push(['同样本共同失败',both.map(pair=>show(pair.a)+' + '+show(pair.b)+' × '+show(pair.count)).join(' · ')])
    }
  }else n.warning='这是离散用例覆盖，未将失效用例占比解释为器件失效率。'
  for(const [k,t] of Object.entries({jointSeed:'随机种子',jointCapture:'采样偏移 ps',jointSae:'SAE 偏移 ps',jointWrite:'写脉宽 ps',jointPeripheral:'外围模型'})){
    if(p[k]!=null)n.details.push([t,show(p[k])])
  }
  const ordered=[...bad,...cases.filter(c=>c.status!=='fail'&&c.status!=='pass'),...cases.filter(c=>c.status==='pass')]
  const ops=cases.flatMap(c=>list(c.operations))
  n.details.push(['最小操作裕量 mV',range(ops.map(o=>o.marginMv))],['最大 WL 延迟 ps',range(ops.map(o=>o.wlDelayPs),false)])
  n.headers=['用例','样本','行 / 抽头','判定','失败阶段','操作与原因','最小裕量 mV','压降 / 相位']
  n.rows=ordered.slice(0,512).map(c=>{
    const operations=list(c.operations)
    const reasons=operations.filter(o=>o.pass===false).map(o=>show(o.name)+' · '+show(o.reason)).join('，')
    return [show(c.name),show(c.sample),show(c.row)+' / '+show(c.tap),outcome(c.status),
      Array.isArray(c.failures)?c.failures.map(x=>show(x)).join('、')||'—':'—',reasons||show(c.holdReason),
      range(operations.map(o=>o.marginMv)),show(c.drop)+' / '+show(c.phase)]
  })
  const first=ordered.find(c=>Array.isArray(c.wave)&&c.wave.length>1)
  if(first){
    n.trace=wave(first.wave,show(first.name),d.waveHeader)
    if(n.trace)n.locator+=' · '+show(first.name)
  }
  if(ordered.length>n.rows.length)n.warning+=' 原表过长，优先保留失效用例和未判定用例，最多 512 条。'
}
function boundary(d:Obj,n:Note){
  const studies=list(d.studies)
  if(!studies.length)throw new Error('缺少读写边界扫描')
  n.title='动态边界'
  let ok=0,fail=0,unknown=0,gaps=0,irregular=0
  const rows:string[][]=[]
  for(const s of studies){
    const metric=show(s.metric)
    const unit= /Vmin/i.test(metric)?'V':metric==='writeWidth'||metric==='sae'?'ns':''
    const both=optional(optional(s.reports).both)
    if(both.nonMonotonic)irregular++
    const cover=optional(s.coverage)
    if(typeof cover.largestGap==='number'&&typeof cover.limit==='number'&&cover.largestGap>cover.limit)gaps++
    const points=list(s.points)
    for(const q of points){
      if(q.both==='pass')ok++;else if(q.both==='fail')fail++;else unknown++
    }
    const bounds=list(both.intervals).map(t=>'['+show(t.start)+', '+show(t.end)+']').join('，')
    const details=points.map(t=>show(t.value)+(t.both==='pass'?'✓':t.both==='fail'?'×':'?')).join('  ')
    rows.push([show(s.corner),show(s.temp),show(s.row),metric+' '+unit,bounds||'未给出',
      String(points.filter(q=>q.both!=='pass'&&q.both!=='fail').length),both.nonMonotonic?'非单调':both.unknown?'有未知':'—',details.length>480?details.slice(0,476)+'…':details])
  }
  n.summary=`${studies.length} 组读写边界，${ok} 个双极性通过点，${fail} 个失效点，${unknown} 个未知点`
  n.details.push(['非单调区间',String(irregular)],['超过覆盖间隔限制',String(gaps)])
  n.headers=['角落','温度 °C','行','扫描','双极性通过区间','未知数','提示','取样点']
  n.rows=rows.slice(0,512)
  n.warning='区间沿用原报告中的 both 判据。离散通过点之间不保证连续可行，未覆盖的角落和间隔不能解释为通过。'
}
function readtail(d:Obj,n:Note){
  n.title='读失效尾部采样'
  const data=d.stats?[record(d.stats)]:['fixed','adaptive'].map(key=>optional(optional(d.comparison)[key]).stats).filter(Boolean).map(record)
  if(!data.length)throw new Error('缺少尾部采样统计量')
  n.headers=['方法','样本数','命中','加权估计','计入未知','未知命中','相对标准误','有效命中','最大贡献','零命中上界']
  n.rows=data.map((s,i)=>{
    const union=optional(s.union)
    return [d.stats?show(s.method):i===0?'fixed':'adaptive',show(s.n),show(union.hits),show(union.contribution),show(optional(s.includingUnknown).contribution),
      show(optional(s.unknown).hits),frac(s.relativeSE),show(union.effectiveHits),frac(union.largestShare),show(s.zeroFailure95Upper)]
  })
  n.summary=n.rows.map(r=>r[0]+' · 加权估计 '+r[3]+' · 相对标准误 '+r[6]).join('，')
  n.warning='沿用原报告中的统计和验证权重。重要性采样时，命中数除以样本量不能替代加权估计。零命中不能证明零风险。有效命中不足或标准误过大时需追加验证。'
}
function transient(d:Obj,n:Note){
  const ops=list(d.operations)
  if(!ops.length)throw new Error('缺少瞬态操作')
  n.title='位单元瞬态'
  n.summary=`${ops.length} 项操作，${ops.filter(o=>o.pass===false).length} 项失败，${ops.filter(o=>o.pass==null).length} 项未知`
  n.headers=['操作','开始 ns','结束 ns','延迟 ns','保持','判定']
  n.rows=ops.slice(0,512).map(o=>[show(o.key),show(o.start),show(o.stop),show(o.delay),show(o.retained),outcome(o.pass)])
  n.warning='只显示原报告中的操作窗口和通过判据。'
}
function retention(d:Obj,n:Note){
  const cases=list(d.cases)
  if(!cases.length)throw new Error('缺少保持电压扫描')
  n.title='保持电压边界'
  const b=Array.isArray(d.bracket)?d.bracket.map(t=>show(t,8)).join(' – ')+' V':'—'
  n.summary=`${cases.length} 个扫描点 · ${show(d.bound)} · ${b}`
  n.headers=['序号','工艺角','温度 °C','电压 V','SNM 原值','上叶','下叶']
  n.rows=cases.slice(0,512).map(c=>[show(c.index),show(c.corner),show(c.temp),show(c.vdd,8),show(c.snm),show(c.upper),show(c.lower)])
  n.warning='保持边界只约束静态保持条件。原报告未给出端点时不推断阈值。'
}
function sa(d:Obj,n:Note){
  const stats=optional(d.statistics),cases=list(stats.samples)
  if(!cases.length)throw new Error('缺少灵敏放大器的统计采样')
  n.title='灵敏放大器 · 输入阈值'
  n.summary=`${cases.length} 个失配样本 · 分位数 ${show(stats.percentile)}`
  n.headers=['样本','读 1 状态','读 1 需求 mV','读 0 状态','读 0 需求 mV']
  n.rows=cases.slice(0,512).map(c=>{
    const one=optional(optional(c.thresholds).read1),zero=optional(optional(c.thresholds).read0)
    return [show(c.sample),show(one.state),show(one.requiredMv),show(zero.state),show(zero.requiredMv)]
  })
  n.warning='需求值与采样时刻、共模和负载有关，空值保持未知。'
}
export function readCell(body:unknown):Note{
  const root=record(body)
  const flat=!root.data&&(Array.isArray(root.cases)&&root.cases.some(c=>Array.isArray(optional(c).operations)))
  if(!flat&&root.schema!==1)throw new Error('不是支持的 BitCell Lab Schema 1 结果')
  const d=flat?root:record(root.data),p=optional(root.params)
  const analysis=flat?'joint':root.analysis
  const n=note('cell','BitCell Lab',flat?'cases':'report.json · '+show(analysis))
  if(analysis==='joint')joint(d,p,n)
  else if(analysis==='boundary')boundary(d,n)
  else if(analysis==='retention')retention(d,n)
  else if(analysis==='readtail')readtail(d,n)
  else if(analysis==='transient')transient(d,n)
  else if(analysis==='sa')sa(d,n)
  else throw new Error('目前可读 joint、boundary、retention、readtail、transient 和 sa 结果包')
  return describe(n,root,p,d)
}
