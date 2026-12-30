import {useEffect,useMemo,useState} from 'react'
import {FileUp} from 'lucide-react'
import {batch,parseBatch,DEMO_BATCH} from './engine/explore.ts'
import type {ExploreProps,Table} from './Explore.tsx'
import {download,errText,fmt,timeLabel,energyLabel} from './util.ts'
import {Message} from './ui.tsx'
export function BatchView({c,load,batchText,setBatch,publish}:ExploreProps&{publish:(t:Table|null)=>void}){
  const [draft,setDraft]=useState(batchText)
  const [error,fail]=useState('')
  const result=useMemo(()=>{
    try{return batch(c,parseBatch(batchText))}catch(e){return errText(e)}
  },[batchText,c])
  useEffect(()=>{
    publish(typeof result==='string'?null:{name:'批量评估',rows:[
      ['name','M','K','N','bits','groups','repeat','A_cycles_per_task','B_cycles_per_task','A_total_ns','B_total_ns','A_total_pJ','B_total_pJ','winner','issues'],
      ...result.rows.map(({w,an,bn,ap,bp,delta,issues,config})=>[w.name,w.m,w.k,w.n,w.bits,w.groups,w.repeat,
        Math.round(delta.ta*config.a.freq/1000),Math.round(delta.tb*config.b.freq/1000),an,bn,ap,bp,
        issues.length?'':delta.winner?.toUpperCase()||'tie',issues.join(' / ')])
    ]})
  },[result,publish])
  return <div className="stack">
    <div className="line"><h2>整组负载</h2><div className="actions">
      <button onClick={()=>download('workloads.csv','\uFEFF'+DEMO_BATCH,'text/csv;charset=utf-8')}>下载模板</button>
      <label className="file-pick"><FileUp size={16}/>读取 CSV<input type="file" accept=".csv,.tsv,.txt" aria-label="读取负载表" onChange={async e=>{
        const f=e.target.files?.[0]
        if(!f)return
        e.target.value=''
        try{if(f.size>2e6)throw new Error('表格大于 2 MB')
          const text=await f.text();if(text.length>500000)throw new Error('批量表最多 500,000 个字符');parseBatch(text);setDraft(text);setBatch(text);fail('')}
        catch(e){fail(errText(e))}
      }}/></label>
      <button className="primary" onClick={()=>{try{parseBatch(draft);setBatch(draft);fail('')}catch(e){fail(errText(e))}}}>运行批量评估</button></div></div>
    <textarea className="mono batch-input" aria-label="负载 CSV" spellCheck={false} rows={7} value={draft} maxLength={500000} onChange={e=>setDraft(e.target.value)}/>
    <div className="line"><small>每行按等效 GEMM 评估。groups 为独立组数，repeat 为整项冷启动次数。芯片、端口和活动条件来自左栏。</small>
      <button className="text-link" onClick={()=>{setDraft(DEMO_BATCH);setBatch(DEMO_BATCH);fail('')}}>载入示例</button></div>
    {error&&<Message error>{error}</Message>}
    {batchText!==draft&&<Message>编辑尚未运行。下方为上次运行的表格。</Message>}
    {typeof result==='string'?<Message error>{result}</Message>:<>
      <div className="panel line">
        <div><b className="a">A · {result.totals.awins} 项领先</b><div>{timeLabel(result.totals.an)} / {energyLabel(result.totals.ap)}</div></div>
        <div><b className="b">B · {result.totals.bwins} 项领先</b><div>{timeLabel(result.totals.bn)} / {energyLabel(result.totals.bp)}</div></div>
        <div>{result.totals.invalid?<span className="warn">{result.totals.invalid} 项不满足约束，合计只供诊断</span>:
          <b>{Math.abs(result.totals.bn-result.totals.an)<1e-9?'累计时延持平':(result.totals.bn<result.totals.an?'B':'A')+' 累计节省 '+timeLabel(Math.abs(result.totals.bn-result.totals.an))}</b>}</div>
      </div>
      <div className="table-wrap"><table className="data"><thead><tr>
        {['负载','M × K × N','位宽','组 / 次','A 耗时','B 耗时','领先','打开'].map(n=><th key={n}>{n}</th>)}
      </tr></thead><tbody>{result.rows.map(({w,config,an,bn,delta,issues},i)=>
        <tr key={i}><td title={w.name}>{w.name.slice(0,32)}</td><td>{w.m} × {w.k} × {w.n}</td><td>INT{w.bits}</td><td>{w.groups} / {w.repeat}</td>
          <td>{fmt(an,2)} ns</td><td>{fmt(bn,2)} ns</td>
          <td className={issues.length?'warn':delta.winner||''} title={issues.join('，')}>{issues.length?'超限':delta.winner?.toUpperCase()||'持平'}</td>
          <td><button className="text-link" onClick={()=>load(config)}>载入单次</button></td></tr>)}</tbody></table></div>
    </>}
  </div>
}
