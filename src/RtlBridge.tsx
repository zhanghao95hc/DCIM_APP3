import {useState,useMemo} from 'react'
import {CircuitBoard,ChevronRight,Download,Upload} from 'lucide-react'
import {strToU8,zipSync} from 'fflate'
import type {ProbeOf} from './engine/probe.ts'
import type {Bench} from './engine/bench.ts'
import {sampleHashes} from './io/samples.ts'
import {compareCapture,comparisonCSV,rtlKit} from './io/rtl.ts'
import {stamp,download,errText} from './util.ts'
import {Message} from './ui.tsx'
import {DataTable} from './Tables.tsx'

export function RtlBridge({v,b,set,open}:{v:ProbeOf<'int'>;b:Bench;set:(value:Bench)=>void;open:()=>void}){
  const [error,fail]=useState(''),[busy,wait]=useState(false)
  const c=b.capture
  const info=useMemo(()=>{
    if(!c)return {}
    try{return {data:compareCapture(v,c)}}catch(e){return {error:errText(e)}}
  },[v,c])
  const r=info.data
  async function kit(){
    fail('');wait(true)
    try{
      const files=await rtlKit(v)
      const data=zipSync(Object.fromEntries(Object.entries(files).map(([name,text])=>[name,strToU8(text)])))
      download('DCIM-RTL-INT'+v.spec.bits+'-'+stamp()+'.zip',data.slice().buffer,'application/zip')
    }catch(e){fail(errText(e))}finally{wait(false)}
  }
  return <section className="panel block">
    <div className="line">
      <h3><CircuitBoard size={19}/>RTL 对拍</h3>
      <div className="actions">
        <button onClick={open}><Upload size={16}/>导入向量或轨迹</button>
        <button className="accent" onClick={kit} disabled={busy}><Download size={16}/>{busy?'生成中…':'导出 RTL 激励'}</button>
      </div>
    </div>
    {error&&<Message error>{error}</Message>}
    {!c?<p className="hint">导出 X、W 和每次有效写回的 MEMH。把仿真值填入 observed.csv，拖回这里查找首次偏差。</p>:<>
      {r?<div className="block">
        <div className="line">
          <strong className={r.wrong?'error':r.unknown||r.missing?'warn':'b'}>{r.verdict}</strong>
          <small>一致 {r.equal}　偏差 {r.wrong}　未知 {r.unknown}　未采集 {r.missing}</small>
        </div>
        {r.first&&<Message error>第 {r.first.step} 次写回{r.first.cycle!==null?'，时钟 '+r.first.cycle:''}，X {r.first.slice}。应为 {r.first.expected}，读到 {r.first.actual}。差异位 {r.first.bits.join('、')}，最低位编号 0。</Message>}
        {!c.tagged&&<Message>文件未携带完整刺激指纹。此对照依赖导入时的向量与参数，请核对仿真输入。</Message>}
        <details className="advanced" open={r.wrong>0}>
          <summary><ChevronRight size={17}/>有效写回逐拍对照</summary>
          <DataTable label="RTL 对拍明细" headers={['拍序','实际时钟','X 位片','期望值','读数','补码解码','差异位','状态']} rows={r.rows} render={row=>[
            row.step,row.cycle??'—',row.slice,row.expected,<code>{row.observed||'—'}</code>,row.actual||'—',row.bits.join(' ')||'—',
            <span className={row.state==='一致'?'b':row.state==='偏差'?'error':'warn'}>{row.state}</span>]}/>
          <button onClick={()=>download('写回对照-'+stamp()+'.csv',comparisonCSV(r),'text/csv;charset=utf-8')}>导出对照 CSV</button>
        </details>
      </div>:<Message error>{info.error||'已改变输入或位片设置。原轨迹暂不参与对照，恢复原设置可重新对拍。'}</Message>}
      <div className="line">
        <small title={'SHA-256 '+c.sha} style={{overflowWrap:'anywhere'}}>{sampleHashes.has(c.sha)?'教学示例 · ':''}{c.file} · {c.sha.slice(0,12)}　刺激 {c.stimulus.slice(0,12)}</small>
        <button className="ghost" onClick={()=>{const next={...b};delete next.capture;set(next)}}>移除轨迹</button>
      </div>
    </>}
  </section>
}
