import {useState,useMemo,useEffect} from 'react'
import {ArrowRight,ChevronRight,Download,ListChecks,ShieldCheck,TriangleAlert} from 'lucide-react'
import type {NumericProps} from './BenchControls.tsx'
import {numTabs} from './BenchControls.tsx'
import type {Config} from './engine/config.ts'
import {type ProbeOf,probe} from './engine/probe.ts'
import type {SampleResult,SampleSpec} from './engine/sampling.ts'
import {type Bench} from './engine/bench.ts'
import {Toolbar,Message,ValueList,ABTable} from './ui.tsx'
import {fmt,errText,jsonFile,stamp,csvFile} from './util.ts'
import {RtlBridge} from './RtlBridge.tsx'
import {Metrics,DataTable} from './Tables.tsx'
import './numbers.css'

export function precise(n:number|null,digits=7){
  if(n===null||!Number.isFinite(n))return '—'
  if(!n)return '0'
  return Math.abs(n)>1e7||Math.abs(n)<1e-5?n.toExponential(digits-1):String(+n.toPrecision(digits))
}
export function Numbers(props:NumericProps&{c:Config;openInput:()=>void}){
  const {tab,setTab,value:b,set,c}=props
  const data=useMemo(()=>{
    if(tab==='mapping')return {}
    try{return {v:probe(b,tab)}}catch(e){return {error:errText(e)}}
  },[tab,b])
  const v=data.v
  const task:SampleSpec|undefined=tab==='mapping'?{mode:tab,config:c,seed:b.seed}:tab==='fault'?undefined:
    tab==='int'?{mode:tab,seed:b.seed,count:b.count,len:b.len,spec:b.int}:{mode:tab,seed:b.seed,count:b.count,len:b.len,spec:b.fp}
  const key=JSON.stringify(task??null)
  const [state,update]=useState<{key:string;error?:string;value?:SampleResult}>({key:''})
  useEffect(()=>{
    if(key==='null')return
    let job:Worker|undefined
    const id=setTimeout(()=>{
      try{
        job=new Worker(new URL('./sample.worker.ts',import.meta.url),{type:'module'})
        job.onmessage=e=>{update({...e.data,key});job?.terminate()}
        job.onerror=e=>{update({key,error:e.message||'抽样工作线程启动失败'});job?.terminate()}
        job.postMessage(JSON.parse(key))
      }catch(e){update({key,error:errText(e)})}
    },180)
    return ()=>{clearTimeout(id);job?.terminate()}
  },[key])
  const sample=state.key===key?state.value:null
  function output(){
    jsonFile('数值核对-'+tab+'-'+stamp(),{model:'dcim-lab/numeric/1',tab,probe:v,sampling:task,result:sample,capture:tab==='int'?b.capture:undefined})
  }
  return <>
    <Toolbar items={numTabs} current={tab} onChange={setTab}><button disabled={(!v&&tab!=='mapping')||!!task&&!sample} onClick={output}><Download size={16}/>导出向量</button></Toolbar>
    <div className="work-scroll" key={tab}><div className="stack numeric">
      {data.error&&<Message error>{data.error}</Message>}
      {v?.tab==='int'&&<IntegerView v={v} b={b} set={set} open={props.openInput}/>}
      {v?.tab==='float'&&<FloatView v={v} b={b} set={set}/>}
      {v?.tab==='fault'&&<FaultView v={v} b={b} set={set}/>}
      {task&&!sample&&(state.key===key&&state.error?<Message error>{state.error}</Message>:<div className="panel hint" role="status">正在核对样本…</div>)}
      {sample&&<Samples s={sample} p={props}/>}
    </div></div>
  </>
}
type Detail<T extends 'int'|'float'|'fault'>={v:ProbeOf<T>;b:Bench;set:(x:Bench)=>void}
function IntegerView({v,b,set,open}:Detail<'int'>&{open:()=>void}){
  const s=v.spec
  const title=v.deviation?'模型输出偏离参考值':v.overflow?'输出相同，曾发生溢出':b.capture?'模型输出与全精度参考一致':'逐位核对一致'
  return <>
    <section className="panel block">
      <div className="line"><h2>{title}</h2><span className="hint">{v.x.length} 对操作数 · {v.signed?'有符号':'无符号'}累加 · {v.width} bit</span></div>
      <Metrics items={[['全精度点积',fmt(v.exact)],['硬件累加',fmt(v.acc),v.overflow?'warn':''],['理想右移值',fmt(v.ideal)],['实际输出',fmt(v.out),v.deviation?'error':'b']]}/>
      <div className="line">
        <p>覆盖全部输入需要 <em>{v.need} bit</em>，数学范围为 {fmt(v.low)} 至 {fmt(v.high)}。</p>
        <button onClick={()=>set({...b,int:{...s,acc:s.acc&&s.acc<v.need?0:Math.max(1,Math.min(v.need-1,4))}})}>
          {s.acc&&s.acc<v.need?'恢复足够位宽':'试算窄累加器'}</button>
      </div>
    </section>
    <RtlBridge v={v} b={b} set={set} open={open}/>
    <section className="panel block">
      <div className="line"><h3>位片累加轨迹</h3><span className="hint">{s.order==='msb'?'高位先 · 累加器左移后相加':'低位先 · 位片加权后相加'} · 每次相加后{s.overflow==='wrap'?'回绕':'饱和'}</span></div>
      <DataTable label="逐拍核对" headers={['拍序','X 位片','位片点积','进入累加器','移位相加后','写回值','状态']} rows={v.planes} render={(p,i)=>[
        i+1,<span className={p.negative?'a':''}>[{p.offset+p.size-1}:{p.offset}] {p.negative?'有符号':''}</span>,fmt(p.sum),fmt(p.before),fmt(p.raw),
        <b className={p.lost?'warn':''}>{fmt(p.after)}</b>,<span className={p.lost?'warn':'dim'}>{p.lost?'溢出':'保留'}</span>]}/>
      <details className="advanced"><summary><ChevronRight size={18}/>展开输入补码和标量乘积</summary>
        <DataTable rows={v.lanes} headers={['下标','X','X 编码','W','W 编码','乘积']} render={p=>[p.i,p.x,<code>{p.xb}</code>,p.w,<code>{p.wb}</code>,p.product]}/>
      </details>
      <div className="hint">本页逐拍展开 X，权重全宽。波形对应算法步骤。宏实验室的 II、流水级延迟和供数停顿另行建模。</div>
    </section>
  </>
}
function FloatView({v,b,set}:Detail<'float'>){
  const s=b.fp
  const gone=v.rows.filter(p=>p.product&&p.actual===0).length
  const write=()=>csvFile('对齐误差-'+stamp(),[['index','x_cast','w_cast','product','exponent','bypass','shared_exp','actual','error'],
    ...v.rows.map(p=>[p.i,p.x,p.w,p.product,p.exp,Number(p.bypass),p.shared,p.actual,p.error])])
  return <>
    <section className="panel block">
      <div className="line"><h2>{gone?`${gone} 个非零乘积在对齐后变成了 0`:v.abs?'对齐改变了点积结果':'对齐前后点积相同'}</h2><span className="hint">{s.format} · {s.keep} 位有效精度</span></div>
      <Metrics items={[['原输入点积',precise(v.source)],['格式量化后参考值',precise(v.ref)],['对齐后输出',precise(v.actual),v.abs?'warn':'b'],['相对误差',v.relative===null?'—':precise(v.relative*100,5)+'%']]}/>
      <div className="line"><span>输入饱和 {v.clipped} 项 · 下溢归零 {v.underflow} 项 · 独立旁路 {v.bypass} 对</span>
        <div className="actions">
          <button onClick={()=>set({...b,fp:{...s,align:'block',group:2}})}>改为两两分组</button>
          <button className="accent" onClick={()=>set({...b,fp:{...s,outlier:s.outlier?0:6}})}>{s.outlier?'关闭异常旁路':'旁路高出 6 阶的乘积'}</button>
        </div>
      </div>
    </section>
    <section className="panel block">
      <div className="line"><h3>误差从哪里来</h3><button onClick={write}><Download size={16}/>逐项 CSV</button></div>
      <DataTable headers={['下标','X 量化','W 量化','参考乘积','乘积阶','共享阶','实际值','差值']} rows={v.rows} render={p=>[
        p.i,precise(p.x),precise(p.w),precise(p.product),precise(p.exp),p.bypass?<em>旁路</em>:precise(p.shared),precise(p.actual),<span className={p.error?'warn':'dim'}>{precise(p.error)}</span>]}/>
      <p className="hint">输入量化误差 {precise(v.castLoss)} · 对齐误差 {precise(v.delta)} · 等效输入格式 ULP 误差 {precise(v.ulp)}。参考值为量化后乘积的双精度补偿求和。参考值为零时不计算相对误差。</p>
      <details className="advanced"><summary><ChevronRight size={18}/>查看浮点假设</summary>
        <p className="hint">有限数按最近偶数转入目标格式，保留非正规数，溢出钳至最大有限值。先对齐操作数时分别取 X 和 W 的最大阶，表里显示二者之和。先乘时取组内乘积的最大阶。零的阶显示为横线。异常阈值比较非零乘积阶与组内下中位数，高出阈值或更多的乘积直接进入求和。未模拟最终格式打包、逐级浮点加法或旁路电路的额外面积。</p>
      </details>
    </section>
  </>
}
function FaultView({v,b,set}:Detail<'fault'>){
  const r=v.survey,h=v.spec,weight=h.target==='weight'
  const notice=v.uncorrectable?'检测到双错，禁止使用结果':v.secured!==v.ref?'错误穿过了存储保护':v.corrected?'存储纠错后恢复正确结果':'此次注入未改变点积'
  const rate=r.effective?fmt(100*r.found/r.effective,2)+'%':'—'
  return <>
    <section className="panel block">
      <div className="line"><h2>{notice}</h2><span className="hint">{h.target==='psum'?`部分和 ${v.width} bit`:`W[${h.index}] 由 ${v.before} 变为 ${v.after}`}</span></div>
      <Metrics items={[['正常输出',fmt(v.ref)],['故障输出',fmt(v.faulty),v.faulty!==v.ref?'warn':''],['存储保护后',v.secured===null?'拒绝':fmt(v.secured),v.secured===v.ref?'b':'warn'],['输出汉明距离',v.hamming]]}/>
    </section>
    <div className="paired">
      <section className="panel block">
        <h3><ShieldCheck size={19}/> SECDED · 64 + 8</h3>
        <ValueList rows={[['码字位置 · 从 1 开始',v.flipped.join('、')||'未翻转码字'],['校验综合值',v.syndrome],['纠正位置',v.corrected||'—']]}/>
        <p className="hint">{weight?'按下标从低位起连续装入 64 位字，末尾补零。数据位单错纠正，双错阻断。':'此次错误在正常码字路径之外。存储校验不会检测到正确码字被误选或计算通路出错。'}</p>
      </section>
      <section className="panel block">
        <h3><TriangleAlert size={19}/> 残数校验 · mod {h.mod}</h3>
        <ValueList rows={[['期望残数',v.expected],['故障残数',v.observed],['对原始故障输出的判定',v.detected?<em>检出</em>:v.faulty===v.ref?'无影响':<span className="warn">漏检</span>]]}/>
        <p className="hint">{h.target==='common'?'算术与参考共用出错的权重，残数一致也可能算错。':'按未纠正的输出检查。误差恰好是模数的整数倍时，两边的残数仍相同。'}</p>
      </section>
    </div>
    <section className="panel block">
      <div className="line"><h3>逐个翻转每一个权重数据位</h3>
        {r.blindExample&&<button className="accent" onClick={()=>set({...b,fault:r.blindExample!})}>载入首个漏检 <ArrowRight size={16}/></button>}</div>
      <p>共 {fmt(r.total)} 处单错，{fmt(r.effective)} 处影响输出。独立残数检出 {fmt(r.found)} 处，覆盖率 <em>{rate}</em>。</p>
      <div className="fault-bars">{r.rows.map(p=><div key={p.bit} title={`第 ${p.bit} 位  检出 ${p.detected} / 有效 ${p.affected}`}>
        <span>bit {p.bit}</span><div><i style={{width:(100*p.detected/(p.affected||1))+'%'}}/></div>
        <span>{p.detected} / {p.affected}</span></div>)}</div>
      <p className="hint">穷举仅限当前向量。这里的比例不代表阵列误码率、FIT 或实际低压故障分布。</p>
    </section>
  </>
}
function Samples({s,p}:{s:SampleResult;p:NumericProps}){
  const {value:b,set,sim}=p
  if(s.mode==='mapping'){
    const bad=s.a.mismatches+s.b.mismatches
    return <>
      <section className="panel block">
        <div className="line"><h2>{bad?'映射结果存在偏差':s.a.full?'全量输出一致':'抽检输出一致'}</h2><button onClick={p.openLab}>回到宏实验室 <ArrowRight size={16}/></button></div>
        {sim.issues.length>0&&<Message error>{sim.issues.join(' · ')}。此处仅验证索引与数值。</Message>}
        <ABTable className="results" rows={[
          ['方案',k=>sim[k].p.name],['全量输出数',k=>fmt(s[k].outputs)],['实际检查',k=>fmt(s[k].matches+s[k].mismatches)],
          ['与标量参考不符',k=><span className={s[k].mismatches?'warn':'b'}>{fmt(s[k].mismatches)}</span>],
          ['归约累加位宽',k=>sim[k].summary.g.acc+' bit']
        ]}/>
        <p className="hint">按宏实验室的 M、K、N、分组和分块索引取数。逐位相乘、按 K 块回绕累加，与直接整数点积核对。刺激由种子和矩阵坐标生成。{s.a.full?'':'大任务按首尾、连续全零边界和随机位置抽检。'}不验证 RTL 时序、物理端口或外部内存一致性。</p>
      </section>
      <section className="panel block"><h3>被检输出示例</h3>
        <DataTable headers={['组','M 下标','N 下标','标量参考','方案 A','方案 B']} rows={s.a.samples} render={row=>{
          const match=s.b.samples.find(q=>q.group===row.group&&q.m===row.m&&q.n===row.n)
          return [row.group,row.m,row.n,fmt(row.reference),<span className="a">{fmt(row.actual)}</span>,<span className="b">{fmt(match?.actual)}</span>]
        }}/>
      </section>
    </>
  }
  const example=s.mode==='int'?s.failure:s.worst?s.witness:null
  return <section className="panel block">
    <div className="line"><h3><ListChecks size={19}/>独立抽样 · 种子 {b.seed}</h3>
      {example&&<button className="accent" onClick={()=>{
        set(s.mode==='int'?{...b,a:example.a.join(', '),b:example.b.join(', ')}:{...b,fx:example.a.join(', '),fw:example.b.join(', ')})
        document.querySelector('.work-scroll')?.scrollTo({top:0})
      }}>载入误差最大的输入 <ArrowRight size={15}/></button>}</div>
    {s.mode==='int'?<>
      <Metrics items={[['向量总数',fmt(s.tested)],['发生溢出',fmt(s.overflows)],['输出不符',fmt(s.wrong),s.wrong?'warn':'b'],['最大绝对误差',fmt(s.worst)]]}/>
      <p className="hint">{b.int.bits===4?'包含全部 256 对 INT4 标量、':'包含'}9 组边界组合和 {b.count} 对长度为 {b.len} 的随机向量。输出均与全精度点积按同一规则右移后的结果比较。</p>
    </>:<>
      <Metrics items={[['向量总数',fmt(s.count)],['有对齐偏差',fmt(s.different)],['NRMSE',precise(s.nrmse)],['最大绝对误差',precise(s.worst)]]}/>
      <p className="hint">每对向量长度 {b.len}。指数在 −7 至 7 均匀采样，乘以 [−1, 1) 的随机系数。长度至少为 3 时，每四组引入一次大数抵消。NRMSE 为总平方误差与参考平方和之比的平方根。</p>
    </>}
  </section>
}
