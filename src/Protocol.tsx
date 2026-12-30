import {useMemo,useState} from 'react'
import {ClipboardList,Download} from 'lucide-react'
import {Dialog,Message,Field,Segments,Select} from './ui.tsx'
import {DataTable} from './Tables.tsx'
import type {Workspace} from './engine/workspace.ts'
import {neighboringTrials,startTrial} from './engine/protocol.ts'
import {findBenchmarks,type Boundary} from './engine/boundaries.ts'
import {headline} from './engine/analysis.ts'
import {download,fmt,stamp,errText} from './util.ts'

export function Protocol({w,commit,close,selected}:{selected?:Boundary;w:Workspace;commit:(next:Workspace,msg:string)=>void;close:()=>void}){
  const [condition,set]=useState(w.draft.condition),[name,rename]=useState('验证组 '+stamp().slice(4,12))
  const [mode,choose]=useState<'near'|'single'|'reverse'>(selected?'reverse':'near')
  const [index,pick]=useState(0),[error,fail]=useState('')
  const single=mode==='single'
  const options=useMemo(()=>selected?[selected]:mode==='reverse'?findBenchmarks(w.draft.config):[],[selected,w.draft.config,mode])
  const boundary=mode==='reverse'?options[index]:undefined
  const {list,dim}=useMemo(()=>neighboringTrials(w.draft),[w.draft])
  const shown=boundary?.samples??(mode==='reverse'?[]:list.filter(q=>!single||q.center))
  function save(){
    try{
      if(mode==='reverse'&&!boundary)return
      const plan=startTrial(w,name,condition,single,boundary)
      download('DCIM-测量表-'+stamp()+'.csv',plan.text,'text/csv;charset=utf-8')
      commit(plan.w,`已保存 ${plan.experiments.length} 项实验。回填 CSV 后，拖进工作台即可复核。`)
    }catch(e){fail(errText(e))}
  }
  return <Dialog wide title="安排下一轮验证" close={close} footer={<>
    <button onClick={close}>取消</button>
    <button className="primary" onClick={save} disabled={!shown.some(q=>!q.sim.issues.length)||!condition.trim()||!name.trim()}><Download size={17}/>保存实验组并下载测量表</button>
  </>}>
    <div className="line"><h3><ClipboardList size={20}/>{mode==='reverse'?(selected?'本次扫描的反转点':'哪些单项变化会改写结论'):single?'只测当前任务':'固定两侧实现，改变 '+dim}</h3>
      {!selected&&<Segments label="验证范围" value={mode} items={[[ 'near','相邻负载'],['single','只测当前任务'],['reverse','寻找反转条件']]} onChange={m=>{choose(m);pick(0);fail('')}}/>}
    </div>
    {mode==='reverse'&&(!boundary?<Message>当前两侧持平或搜索范围内未找到反转，试试相邻负载。</Message>:<>
      {!selected&&<Field title={`找到 ${options.length} 组单因素反例 · 只生成当前选择的两项`}>
        <Select label="反转条件" value={index} onChange={pick} items={options.map((o,i)=>[i,o.samples.map(s=>s.label).join('　↔　')] as const)}/>
      </Field>}
      <p className="hint">{boundary.reason} 两项都要按各自行内的实现与工况采集。只改变列出的条件，其余参数固定。未列出的变量仍可能存在反例。</p>
    </>)}
    <div className="paired">
      <Field title="组名"><input aria-label="验证组名" value={name} onChange={e=>rename(e.target.value)} maxLength={50}/></Field>
      <Field title="RTL 版本 / 工况 / 边界"><input aria-label="验证工况" value={condition} onChange={e=>set(e.target.value)} maxLength={240}/></Field>
    </div>
    <DataTable rows={shown} headers={[boundary?'试验条件':'任务','模型拍数 A / B','模型判断','B 持平 MHz','反转所需净等待']} render={q=>{
      const {a,b,delta,issues}=q.sim
      return [<span className={q.center?'b':''}>{q.label}{q.center?' · 当前':''}</span>,fmt(a.summary.cycles)+' / '+fmt(b.summary.cycles),headline(q.sim),
        issues.length?'—':fmt(delta.bMHz,6),issues.length?'不保存':(delta.winner?.toUpperCase()||'任一侧')+' +'+fmt(delta.loss)+' 拍']
    }}/>
    <Message>每项可行任务会单独保存一份快照。CSV 的预测列只用来校验原方案，实测栏全部留空。记录两侧从首块写入到末结果的拍数，已计入总数的停顿不要重复相加。</Message>
    <p>回填 <code>a_cycles, a_mhz, b_cycles, b_mhz</code>，可选填 <code>comment</code>。同一行使用相同输入、精度、工况和计时边界。没测的行保持空白，未知频率留空。</p>
    <p className="hint">把 CSV 拖回工作台可逐行查看变化。实验编号对应当前工作区，跨机器使用请一并带走工作区备份。请保留末尾的两列方案参数以便核对。</p>
    {error&&<Message error>{error}</Message>}
  </Dialog>
}
