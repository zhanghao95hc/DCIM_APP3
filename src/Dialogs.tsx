import {useMemo,useState} from 'react'
import {createPortal} from 'react-dom'
import {ArrowRight,BookOpen,Download,FolderInput,PackageOpen,Printer,RotateCcw,Save} from 'lucide-react'
import {Dialog,Field,Message,ValueList,Toolbar} from './ui.tsx'
import type {Workspace,Draft,Saved} from './engine/workspace.ts'
import {saveExperiment,fileFor} from './engine/workspace.ts'
import {MODEL,VERSION} from './engine/config.ts'
import {simulate} from './engine/timing.ts'
import {headline} from './engine/analysis.ts'
import {download,errText,jsonFile,stamp} from './util.ts'
import {native,openHelp,printReport} from './io/desktop.ts'
import {bundle,buildReview,paperStyle} from './io/report.ts'
import {readingText} from './io/evidence.ts'
import './dialogs.css'

export function defaultName(d:Draft){
  const s=d.config.shape
  try{
    const g=simulate(d.config).a.summary.g
    return `${s.kind} INT${s.bits} · M${g.m} K${g.k} N${g.n}`
  }catch{return '宏实验'}
}
export function SaveDialog({d,close,commit,preview}:{d:Draft;close:()=>void;commit:(s:Saved)=>void;preview:boolean}){
  const [name,type]=useState(defaultName(d)),[condition,scope]=useState(d.condition)
  const [memo,write]=useState(''),[error,fail]=useState('')
  const items=useMemo(()=>{try{return {sim:simulate(d.config)}}catch(e){return {error:errText(e)}}},[d])
  function save(){
    try{commit(saveExperiment({...d,condition:condition.trim()},name,memo))}catch(e){fail(errText(e))}
  }
  return <Dialog title="保存实验快照" close={close} footer={<>
    <button onClick={close}>取消</button><button className="primary" disabled={!name.trim()||!condition.trim()||!items.sim} onClick={save}><Save size={17}/>保存快照</button>
  </>}>
    {items.sim?<p className="b">{headline(items.sim)}　·　{d.pins.length} 条文献引用　·　{d.sources.length} 条测量来源</p>:<Message error>{items.error}</Message>}
    {preview&&<Message>正在试算反转条件，将按画面中的试算值保存，原始草稿不变。</Message>}
    <Field title="实验名称"><input data-focus aria-label="实验名称" value={name} maxLength={120} onFocus={e=>e.currentTarget.select()} onChange={e=>type(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing)save()}}/></Field>
    <Field title="项目 / RTL 版本 / 工况 / 计时边界"><input aria-label="实验工况" maxLength={240} value={condition} onChange={e=>scope(e.target.value)}/></Field>
    <small>在同一个计时边界下使用稳定的工况名称。新证据仅影响名称相同且参数匹配的实验。</small>
    <Field title="这次决定了什么，下一步要核对什么"><textarea aria-label="实验备注" rows={4} maxLength={5000} placeholder="例如，先验证 B 的 PSUM 写回是否带来至少 6 拍净等待。" value={memo} onChange={e=>write(e.target.value)}/></Field>
    <p className="hint">快照会保存当前方案、已执行的扫描区间、候选与约束、批量负载、数值参数和引用。同名快照按时间分别保留。</p>
    {error&&<Message error>{error}</Message>}
  </Dialog>
}
export function ReportDialog({w,d,saved,close}:{w:Workspace;d:Draft;saved?:Saved;close:()=>void}){
  const [title,set]=useState(saved?.name||defaultName(d)+' · 宏方案评审')
  const [memo,edit]=useState(saved?.memo||''),[at]=useState(Date.now)
  const [error,issue]=useState(''),[status,message]=useState(''),[busy,wait]=useState(false)
  const req=useMemo(()=>({draft:d,evidence:w.evidence,saved,title:title.trim()||defaultName(d),memo,at}),[w,d,saved,title,memo,at])
  const report=useMemo(()=>{try{return {data:buildReview(req)}}catch(e){return {error:errText(e)}}},[req])
  const valid=report.data
  async function archive(){
    wait(true);issue('');message('')
    try{
      const data=await bundle(req)
      download('DCIM-复现-'+stamp()+'.zip',data.bytes,'application/zip')
      message('复现包已生成。'+data.log.join('　'))
    }catch(e){issue(errText(e))}finally{wait(false)}
  }
  const markup={__html:valid?.markup||''}
  return <Dialog title="导出评审材料" close={close} wide footer={<>
    <button disabled={!valid} onClick={()=>valid&&download('DCIM-评审-'+stamp()+'.md',valid.markdown,'text/markdown;charset=utf-8')}>Markdown</button>
    <button disabled={!valid} onClick={()=>valid&&download('DCIM-评审-'+stamp()+'.html',valid.htmlFile,'text/html;charset=utf-8')}>单页 HTML</button>
    <button disabled={!valid} onClick={printReport}><Printer size={16}/>打印 / PDF</button>
    <button className="primary" disabled={!valid||busy} onClick={archive}><PackageOpen size={17}/>{busy?'正在打包…':'下载复现包'}</button>
  </>}>
    <style>{paperStyle}</style>
    <Field title="标题"><input aria-label="报告标题" value={title} maxLength={120} onChange={e=>set(e.target.value)}/></Field>
    <Field title="评审备注"><textarea aria-label="报告备注" rows={2} maxLength={5000} value={memo} onChange={e=>edit(e.target.value)}/></Field>
    <small>复现包包含评审页、原始快照或草稿、已引用的来源摘要、参数和数据表，以及独立复算脚本。标题与备注的编辑只影响这次报告。单页长文本自动摘录。</small>
    {saved&&saved.model!==MODEL&&<Message>此处按当前模型重新生成。保存时结果为 {readingText(saved.original)}。</Message>}
    {(error||report.error)&&<Message error>{error||report.error}</Message>}
    {status&&<Message>{status}</Message>}
    {valid&&<div className="print-preview" dangerouslySetInnerHTML={markup}/>}
    {valid&&createPortal(<div id="print-target"><style>{paperStyle}</style><div dangerouslySetInnerHTML={markup}/></div>,document.body)}
  </Dialog>
}
export function Settings({w,close,reset,startImport,overview,issue,recovery}:{w:Workspace;close:()=>void;reset:()=>void;startImport:()=>void;overview:()=>void;issue:string;recovery?:unknown}){
  const [mode,set]=useState<'go'|'model'|'data'>('go')
  const [sure,confirm]=useState(false)
  return <Dialog title="设置与帮助" close={close}>
    <Toolbar<typeof mode> items={[[ 'go','开始使用'],['model','模型口径'],['data','本地数据']]} current={mode} onChange={set}/>
    {issue&&<Message error>{issue}。请下载工作区备份后再退出。{recovery!=null&&<button onClick={()=>jsonFile('本地恢复副本-'+stamp(),recovery)}>导出原数据副本</button>}</Message>}
    {mode==='go'&&<>
      <div className="prose"><h3>先回答一个问题，B 能多等几拍</h3>
        <p>打开默认实验，选择“B +5 拍”和“B +6 拍”。拖动时序游标，核对当时在写哪一块权重、部分和是否等待端口。</p>
        <p>恢复原排程并保存实验。打开“导入”里的 RTL 波形示例，核对起止信号，开启关联历史实验。进入实验记录，查看这 538 拍怎样改变判断。</p>
        <p>在架构探索里扫描 M，找到两个获胜方不同的相邻形状。把候选带回实验室，再用数值验证里的映射核对检查分块。</p>
      </div>
      <ValueList rows={[['保存 / 导入','Ctrl + S　/　Ctrl + O'],['导出 / 帮助','Ctrl + P　/　F1'],['切换工作页','Alt + 1 至 5'],['关闭面板','Esc']]}/>
      <div className="actions">
        {native?<button onClick={openHelp}><BookOpen size={16}/>完整使用手册</button>:<a download="临界点-使用手册.html" href="./manual.html">下载使用手册</a>}
        <button className="accent" onClick={overview}>回到宏实验室 <ArrowRight size={16}/></button>
      </div>
    </>}
    {mode==='model'&&<div className="prose">
      <h3>从首块写入到末结果</h3>
      <p>工作负载统一为 M×K 与 K×N 的整数乘加。WS 每个权重块服务全部 M，OS 每个驻留窗口重新加载，K 分块间本地累加。物理权重按完整阵列装载，输入、输出与 PSUM 按有效维度计数。</p>
      <p>II 是向量启动间隔，首向量延迟另计。输入、输出和 PSUM 带宽填 0，表示相应传输不额外占拍。串行写口与双槽重叠受仲裁规则约束。零比例只指完整全零向量。</p>
      <p>一个逻辑 MAC 计 2 OP。延迟为拍数 × 1000 / MHz。胜负使用整数 kHz 交叉相乘。面积和能量是可调系数估算。频率、工艺、电压、布线以及位单元可靠性需由外部实测或签核工具确认。</p>
      <p>试算与历史复核不覆盖原快照。时序报告按单周期约束减去 slack 估算。配对 CSV 的缺失频率保持为空。晶体管数据独立保存。</p>
    </div>}
    {mode==='data'&&<>
      <ValueList rows={[['已存实验',w.saved.length],['记录来源',w.evidence.length],['当前文献引用',w.draft.pins.length],['当前工况',w.draft.condition]]}/>
      <p className="hint">草稿和记录自动保存到本机 {native?'WebView2 用户目录':'此浏览器的当前地址'}。切换用户、清除站点数据或更换电脑前请导出备份。备份含实验参数和来源摘要，请按项目保密要求保管。</p>
      <div className="actions">
        <button onClick={()=>jsonFile('临界点-备份-'+stamp(),w)}><Download size={16}/>备份工作区</button>
        <button onClick={()=>jsonFile('DCIM-草稿-'+stamp(),fileFor(w.draft,w.evidence))}>导出草稿</button>
        <button onClick={startImport}><FolderInput size={16}/>导入备份</button>
      </div>
      <div className="actions">
        {!sure?<button onClick={()=>confirm(true)}><RotateCcw size={16}/>重置当前草稿</button>:<>
          <button onClick={()=>confirm(false)}>取消</button><button className="danger" onClick={reset}>确认重置草稿，保留快照</button>
        </>}
      </div>
    </>}
    <small>临界点 · DCIM Lab　{VERSION}　/　{MODEL}　/　{native?'Windows x64':'本地网页'}　<a href="./notices.txt" download="第三方许可.txt">第三方许可</a></small>
  </Dialog>
}
