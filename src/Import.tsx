import {useEffect,useMemo,useRef,useState} from 'react'
import {ArrowRight,FileInput,FolderOpen,Table2,Upload} from 'lucide-react'
import {Dialog,Field,Message,Select,Toggle,Segments,NumberBox} from './ui.tsx'
import {DataTable} from './Tables.tsx'
import type {Slot} from './engine/config.ts'
import {type Workspace,mergeWorkspace,asReading,parseWorkspace} from './engine/workspace.ts'
import {bindingFor,decision,matches} from './engine/review.ts'
import {simulate} from './engine/timing.ts'
import {applyForm,previewForm} from './engine/protocol.ts'
import {probe} from './engine/probe.ts'
import {type Bench} from './engine/bench.ts'
import {readCapture,compareCapture,vectorsAt} from './io/rtl.ts'
import {sampleHashes} from './io/samples.ts'
import {newEvidence,isPrediction,type Note} from './io/evidence.ts'
import {type FileView,readFile} from './io/open.ts'
import {sampleVCD,vcdNote,guessSignals,type Selection} from './io/vcd.ts'
import {staReport,timingNote} from './io/sta.ts'
import {SourceLine,NoteBody} from './SourceDetail.tsx'
import {download,errText,fmt} from './util.ts'

type FileData<T extends FileView['type']>=Extract<FileView,{type:T}>
export type ImportResult={w:Workspace;action:'batch'|'load'|'merge'|'source'|'numeric';message:string;focus?:string}
type Props={w:Workspace;close:()=>void;commit:(r:ImportResult)=>void;start?:File}
const examples=[
  ['pairs.csv','配对拍数','7 组时延与未知时钟'],['layers.csv','批量层表','矩阵、卷积和注意力'],
  ['setup-B.rpt','时序报告','周期与单路径 slack'],['rtl-B.vcd','RTL 波形','B 的 538 拍与重叠回压'],['bitcell-demo.json','BitCell Lab','合成的读窗口与失效案例'],
  ['rtl-int4-demo.csv','整数对拍','默认 INT4 · 中间一拍与期望不同']
] as const
function Side({slot,set}:{slot:Slot;set:(v:Slot)=>void}){
  return <Segments label="测量所属方案" items={[[ 'a','方案 A'],['b','方案 B']]} value={slot} onChange={set}/>
}
function VcdControls({data,side,setSide,send}:{data:FileData<'vcd'>['data'];side:Slot;setSide:(s:Slot)=>void;send:(n:Note|undefined,block?:boolean)=>void}){
  const [s,edit]=useState(()=>guessSignals(data))
  const [index,choose]=useState(0)
  const [query,search]=useState('')
  const picks=useMemo(()=>{
    const sorted=data.signals.filter(sig=>sig.name.toLowerCase().includes(query.toLowerCase())||Object.values(s).includes(sig.id))
    const order=sorted.sort((a,b)=>+Object.values(s).includes(b.id)-+Object.values(s).includes(a.id))
    return [...new Map(order.map(v=>[v.id,v.name] as const)).entries()].slice(0,800)
  },[query,data,s])
  const sampled=useMemo(()=>{try{return {v:sampleVCD(data,s)}}catch(e){return {error:errText(e)}}},[data,s])
  const info=useMemo(()=>{
    try{return sampled.v?vcdNote(data,s,sampled.v,index,side):null}catch{return null}
  },[sampled,data,s,index,side])
  useEffect(()=>send(info?.n,info?.block),[info,send])
  function put(x:Partial<Selection>){edit({...s,...x});choose(0)}
  return <>
    <div className="line"><Side slot={side} set={setSide}/><small>{fmt(data.signals.length)} 个标量信号 · 默认按常用名称匹配，请核对</small></div>
    {data.signals.length>800&&<input aria-label="过滤信号" value={query} onChange={e=>search(e.target.value)} placeholder="输入层级名或信号名筛选，最多显示 800 个"/>}
    <div className="cols3">
      {([['clock','上升沿时钟'],['start','开始'],['done','完成'],['valid','有效 valid'],['ready','接收 ready'],['stall','停顿 stall']] as const).map(([key,title])=>
        <Field key={key} title={title}><Select label={title} items={[[ '','未选'],...picks]} value={s[key]} onChange={id=>put({[key]:id})}/></Field>)}
      <Field title="采样相位"><Select<Selection['sample']> label="采样相位" value={s.sample} items={[[ 'after','同时间更新后'],['before','上升沿前']]} onChange={sample=>put({sample})}/></Field>
      <Field title="区间边界"><Select label="区间边界" value={s.inclusive?'both':'diff'} items={[[ 'diff','含首不含尾'],['both','含首尾']]} onChange={mode=>put({inclusive:mode==='both'})}/></Field>
      <Field title={`任务序号 · 共 ${sampled.v?.windows.length||0}`}><NumberBox label="任务序号" value={index+1} min={1} max={sampled.v?.windows.length||1} onChange={n=>choose(n-1)}/></Field>
    </div>
    {sampled.error&&<Message error>{sampled.error}</Message>}
    {info?.block&&<Message error>边界含未知值、周期变化或存在并发事务。可保存作参考，暂不关联历史判断。</Message>}
  </>
}
function StaControls({text,side,setSide,send}:{text:string;side:Slot;setSide:(s:Slot)=>void;send:(n:Note|undefined)=>void}){
  const [unit,change]=useState<'ns'|'ps'>('ns'),[index,pick]=useState(0)
  const paths=useMemo(()=>staReport(text,unit),[text,unit]),path=paths[index]
  const [manual,toggle]=useState(false),[period,set]=useState(2)
  const info=useMemo(()=>{
    try{return {n:timingNote(path,side,manual?period:undefined,unit)}}catch(e){return {error:errText(e)}}
  },[path,side,manual,period,unit])
  useEffect(()=>send(info.n),[send,info])
  return <>
    <div className="line"><Side slot={side} set={setSide}/><div className="actions">
      无单位时间按 <Select<'ps'|'ns'> label="无单位时间" items={['ps','ns']} value={unit} onChange={change}/></div></div>
    <Field title={`识别到 ${paths.length} 条记录`}><Select label="选择路径" items={paths.map((p,i)=>[i,`L${p.line}　${p.group}　${p.direct==null?'slack '+fmt(p.slack,9)+' ns':'Fmax '+p.direct+' MHz'}　${p.to}`] as const)}
      value={index} onChange={n=>{pick(n);toggle(false)}}/></Field>
    {path.direct==null&&<div className="line">
      <Toggle label="手动指定周期" checked={manual} onChange={toggle}>手动指定约束周期 ns</Toggle>
      {manual&&<div className="manual-period"><NumberBox label="手动约束周期" decimals={8} min={.000001} max={1e7} step={.01} value={period} onChange={set}/></div>}
    </div>}
    {info.error&&<Message error>{info.error}</Message>}
  </>
}
function PairSelector({v,choose,current}:{v:FileData<'pair'>;choose:(n:number)=>void;current:number}){
  return <div className="block">
    <div className="line"><h3>选择对应当前任务的一行</h3><small>独立复算 {v.list.length} 组</small></div>
    <DataTable rows={v.list} limit={10} headers={['案例','A 拍','A MHz','B 拍','B MHz','复算结果']} select={(_,i)=>choose(i)}
      cls={(_,i)=>i===current?'selected':''} render={({title,values:r,summary},i)=>[
        <button className="text-link" aria-pressed={i===current} onClick={()=>choose(i)}>{title}</button>,fmt(r.ac),fmt(r.af,3),fmt(r.bc),fmt(r.bf,3),summary]}/>
  </div>
}
export function ImportDialog({w,close,commit,start}:Props){
  const [file,select]=useState<FileView>(),[busy,wait]=useState(false)
  const [error,issue]=useState(''),[demo,mark]=useState(false)
  const [side,setSide]=useState<Slot>('b'),[index,pick]=useState(0)
  const [incoming,prepare]=useState<{bench:Bench;title:string;hint:string}>()
  const [r,store]=useState<{n?:Note;block?:boolean}>({})
  const send=useMemo(()=>(n?:Note,block=false)=>store({n,block}),[])
  const [condition,scope]=useState(w.draft.condition)
  const [memo,write]=useState(''),[bind,link]=useState(false),[across,relax]=useState(false)
  const [pin,keep]=useState(true),[restore,load]=useState(true),[all,toggle]=useState(false)
  const input=useRef<HTMLInputElement>(null),seq=useRef(0)
  const [over,enter]=useState(false)
  const draft=w.draft
  async function accept(f:File,isDemo=false){
    const req=++seq.current
    select(undefined);prepare(undefined);wait(true);issue('');mark(isDemo);pick(0);link(false);relax(false);store({});write('');toggle(false);scope(draft.condition)
    try{
      const next=await readFile(f)
      if(req!==seq.current)return
      if(next.type==='vectors'||next.type==='capture'){
        const b=draft.bench
        if(next.type==='vectors'){
          const bench={...b,...vectorsAt(next.items,b.int),fault:{...b.fault,index:0}}
          const v=probe(bench,'int')
          if(v.tab!=='int')throw new Error('点积配置无效')
          prepare({bench,title:'载入 '+v.x.length+' 对 X、W 操作数',hint:`按 INT${v.spec.bits} 解释，完整点积为 ${fmt(v.exact)}，分片累加为 ${fmt(v.acc)}。替换当前数值草稿中的 X 和 W，保留精度设置。`})
        }else{
          const v=probe(b,'int')
          if(v.tab!=='int')throw new Error('请先配置整数位片')
          const capture=await readCapture(next.text,next.source,v)
          if(req!==seq.current)return
          const diff=compareCapture(v,capture)!
          prepare({bench:{...b,capture},title:diff.verdict,hint:(capture.tagged?'已核对刺激指纹。':'未携带完整指纹，请自行核对向量和设置。')+
            `一致 ${diff.equal}，偏差 ${diff.wrong}，未知 ${diff.unknown}，未采集 ${diff.missing}。仅更新当前数值草稿的 RTL 轨迹，保存实验可保留对拍依据。`})
        }
      }
      select(next)
      mark(isDemo||sampleHashes.has(next.source.sha))
      if(next.type==='backup')load(next.single||!w.saved.length)
    }catch(e){if(req===seq.current)issue(errText(e))}
    finally{if(req===seq.current)wait(false)}
  }
  useEffect(()=>{if(start)void accept(start)},[start])
  async function example(name:string,onlyDownload=false){
    try{
      const reply=await fetch('./samples/'+name)
      if(!reply.ok)throw new Error('模板文件读取失败')
      const buf=await reply.arrayBuffer()
      if(onlyDownload){download(name,buf,'application/octet-stream');return}
      await accept(new File([buf],name),true)
    }catch(e){issue(errText(e))}
  }
  const n=file?.type==='cell'?file.info:file?.type==='pair'?file.list[index]:r.n
  const canLink=n&&!isPrediction(n)&&n.kind!=='cell'&&!r.block&&!all
  const binding=bind&&canLink&&condition.trim()?bindingFor(draft,condition,across&&n.kind==='sta'):null
  const preview=useMemo(()=>{
    if(!binding||!n)return undefined
    const target={kind:n.kind,binding,values:n.values}
    const count=w.saved.filter(s=>matches(s.draft,target)).length
    try{
      const current=decision(asReading(draft.config),simulate(draft.config).issues,n)
      return {count,current}
    }catch{return {count}}
  },[w,binding,n,draft])
  const protocol=useMemo(()=>file?.type==='protocol'?previewForm(w,file.rows):null,[file,w])
  const numeric=file?.type==='vectors'||file?.type==='capture'
  const invalid=!file||(!numeric&&file.type!=='backup'&&file.type!=='batch'&&!protocol&&!n)||(canLink&&bind&&!condition.trim())||
    (protocol&&(protocol.some(q=>q.error)||!protocol.some(q=>q.result)))
  const action=numeric?(file?.type==='vectors'?'载入向量':'载入对拍轨迹'):protocol?'复核已填行':file?.type==='backup'?'合并并'+(restore?'载入草稿':'保留草稿'):file?.type==='batch'?'载入批量负载':all?'保存全部参考':binding?'关联并复核':'保存来源'
  function submit(){
    if(!file)return
    try{
      if(numeric&&incoming){
        commit({w:{...w,draft:{...draft,bench:incoming.bench}},action:'numeric',message:file.type==='capture'?'已载入 RTL 写回记录':incoming.title})
      }else if(file.type==='backup'){
        const result=mergeWorkspace(w,file.data,restore)
        commit({w:result,action:restore?'load':'merge',message:`合并完成。新增 ${result.saved.length-w.saved.length} 项实验和 ${result.evidence.length-w.evidence.length} 条来源。`})
      }else if(file.type==='protocol'){
        const result=applyForm(w,file.rows,file.source)
        commit({w:result.w,action:'source',message:`已按编号添加 ${result.entries.length} 条复核，未填行保留。`,focus:result.entries[0].id})
      }else if(file.type==='batch'){
        commit({w:{...w,draft:{...draft,batchText:file.text}},action:'batch',message:`已载入 ${file.items.length} 层负载`})
      }else if(n){
        const notes=all&&file.type==='pair'?file.list:[n]
        const items=notes.map((row,j)=>newEvidence(file.source,row,(demo?'教学示例 · 非实测\n':'')+memo,j===0?binding:null))
        const sources=pin&&!all?[...draft.sources,items[0].id]:draft.sources
        const latest={...w,draft:{...draft,sources,condition:binding?.condition??draft.condition},evidence:[...items,...w.evidence]}
        parseWorkspace(latest)
        commit({w:latest,action:'source',message:binding?`已关联 ${preview?.count||0} 项历史实验，原快照保留。`:`已保存 ${items.length} 条来源。`,focus:items[0].id})
      }
    }catch(e){issue(errText(e))}
  }
  return <Dialog title="导入实验数据" close={close} wide footer={<>
    {file&&<button className="ghost back" onClick={()=>{select(undefined);issue('');link(false);store({});toggle(false)}}>重新选文件</button>}
    <button onClick={close}>取消</button>
    {file&&<button className="primary" disabled={!!invalid} onClick={submit}>{action}<ArrowRight size={15}/></button>}
  </>}>
    <input type="file" hidden ref={input} aria-label="选择导入文件" accept=".csv,.tsv,.rpt,.log,.txt,.sta,.vcd,.json,.zip" onChange={e=>{const f=e.target.files?.[0];if(f)void accept(f);e.target.value=''}}/>
    {!file&&<>
      <button className={'drop-zone '+(over?'over':'')} onDragOver={e=>{e.preventDefault();enter(true)}} onDragLeave={()=>enter(false)}
        onDrop={e=>{e.preventDefault();e.stopPropagation();enter(false);const f=e.dataTransfer.files[0];if(f)void accept(f)}}
        disabled={busy} onClick={()=>input.current?.click()}>
        <Upload size={28}/><b>{busy?'正在读取并计算文件指纹…':'点击选择文件，或将文件拖到这里'}</b>
        <small>实验 JSON / ZIP、配对计数、层表、时序文本、VCD、BitCell Lab、向量与 RTL 轨迹</small>
      </button>
      <p className="hint">只读取所选文件，单文件最多 64 MiB。BitCell Lab 支持联合仿真、动态边界、保持、读失效采样、瞬态和 SA 统计。保存的是测量摘要、出处与预览，原始文件仍归你保管。</p>
      <small>整数位片支持 UTF-8 CSV / TSV。向量用 <code>x,w</code>，写回轨迹用 <code>step,cycle,rtl_acc</code>。可在数值验证页导出 RTL 激励包与空表。</small>
      <h3><Table2 size={19}/>用示例试跑</h3>
      <div className="example-list">{examples.map(([file,title,desc])=><div key={file}>
        <div><b>{title}</b><small>{desc}</small></div><div className="actions">
          <button className="ghost" aria-label={'下载'+title+'模板'} onClick={()=>example(file,true)}>下载</button>
          <button aria-label={'打开'+title+'示例'} onClick={()=>example(file)}><FileInput size={16}/>打开示例</button></div>
      </div>)}</div>
    </>}
    {file&&<SourceLine src={file.source}/>}
    {demo&&file&&<Message>教学输入，不能用作实测结论。可用它演练一次完整复核。</Message>}
    {numeric&&incoming&&<>
      <h3>{incoming.title}</h3><Message>{incoming.hint}</Message>
      {file?.type==='vectors'&&<DataTable headers={['lane','X','W']} limit={12} rows={file.items.x} render={(x,i)=>[i,x,file.items.w[i]]}/>}
    </>}
    {file?.type==='backup'&&<>
      <h3><FolderOpen size={20}/>{file.single?'复现实验包':'工作区备份'}</h3>
      <p>内含 {file.data.saved.length} 项实验、{file.data.evidence.length} 条来源和 {file.data.draft.pins.length} 条当前引用。</p>
      <p>草稿工况　{file.data.draft.condition}</p>
      {file.checked&&<small className="b">已核对 experiment.json 与包内 SHA-256 清单。其余文件可用 replay.py 检查。</small>}
      <Toggle label="载入备份草稿" checked={restore} onChange={load}>同时替换当前未命名草稿</Toggle>
      <Message>历史实验按编号合并，相同记录不重复添加。编号相同且内容不同会停止导入。</Message>
    </>}
    {protocol&&<>
      <h3>测量表 · 按实验编号复核</h3>
      <DataTable rows={protocol} headers={['实验','原判断','拍数变化 A / B','本次判断','匹配状态']} render={p=>[
        p.row.label,p.result?.before||'—',p.delta||'—',p.result?.after||'—',<b className={p.error?'error':p.result?.flipped?'warn':'b'}>{p.error||(p.duplicate?'已复核过此行':p.result?.state)||'尚未测量'}</b>]}/>
      <Message error={protocol.some(p=>!!p.error)}>请确认已填行使用同一计时边界和对应工况。只接收两侧都有总拍数的行，频率缺失时只显示门槛。模型列用于核对。与上次拍数、频率、备注均相同的行会跳过，重复测量可在 comment 列注明运行编号。</Message>
    </>}
    {file?.type==='batch'&&<>
      <h3>识别到 {file.items.length} 层独立负载</h3>
      <DataTable rows={file.items} headers={['名称','M','K','N','位宽','组数','重复数']} render={r=>[r.name,r.m,r.k,r.n,r.bits,r.groups,r.repeat]}/>
      <Message>会替换批量负载草稿。当前 A / B 宏参数保持不变。</Message>
    </>}
    {file?.type==='pair'&&<>
      <PairSelector v={file} choose={pick} current={index}/>
      {file.list.length>1&&file.list.length<=80&&<Toggle label="整表作为参考" checked={all} onChange={v=>{toggle(v);link(false)}}>整表保存为独立参考，不关联工况</Toggle>}
    </>}
    {file?.type==='vcd'&&<VcdControls data={file.data} side={side} setSide={setSide} send={send}/>}
    {file?.type==='sta'&&<StaControls text={file.text} side={side} setSide={setSide} send={send}/>}
    {n&&<>
      {!all&&<section className="panel"><NoteBody n={n}/></section>}
      {!all&&<div className="line">
        <Toggle label="引用到当前草稿" checked={pin} onChange={keep}>附在当前实验草稿</Toggle>
        {canLink&&<Toggle label="关联历史实验" checked={bind} onChange={link}>已核对工况和计时边界，关联历史实验</Toggle>}
      </div>}
      {canLink&&bind&&<>
        <Field title="项目 / RTL 版本 / 工况 / 计时边界 · 同名且实现匹配才会复核"><input maxLength={240} aria-label="关联工况" value={condition} onChange={e=>scope(e.target.value)}/></Field>
        {n.kind==='sta'&&<Toggle label="跨形状复用" checked={across} onChange={relax}>同一实现和位宽的任务跨形状使用此频率</Toggle>}
        {preview&&<Message>匹配 {preview.count} 项历史实验。{preview.current&&<>按当前设置试算，{preview.current.before} → {preview.current.after}。{preview.current.held.length>0?'仍沿用 '+preview.current.held.join('、')+'。':''}</>}保存只生成复核记录，宏参数保持原值。</Message>}
      </>}
      <Field title="来源补充 · 可选"><textarea aria-label="来源补充" rows={2} maxLength={3800} placeholder="工艺角、负载、时钟域、测量位置或报告版本" value={memo} onChange={e=>write(e.target.value)}/></Field>
    </>}
    {error&&<Message error>{error}</Message>}
  </Dialog>
}
