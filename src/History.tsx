import {useMemo,useState} from 'react'
import {ArrowRight,ArrowUpRight,Bookmark,Check,ChevronRight,Download,FileText,FolderInput,History as HistoryIcon,RotateCcw,Trash2} from 'lucide-react'
import type {Workspace,Saved,Draft} from './engine/workspace.ts'
import {formText} from './engine/protocol.ts'
import {fileFor,asReading} from './engine/workspace.ts'
import {matches,decision,fitReading,snapshotDelta} from './engine/review.ts'
import type {Review} from './engine/review.ts'
import {simulate} from './engine/timing.ts'
import {MODEL,geometry} from './engine/config.ts'
import type {Evidence} from './io/evidence.ts'
import {kinds,readingText} from './io/evidence.ts'
import {SourceDetail,ReadingTable} from './SourceDetail.tsx'
import {Toolbar,Dialog,Select,Message,Empty,IconButton,ValueList} from './ui.tsx'
import {DataTable} from './Tables.tsx'
import {errText,localTime,fmt,jsonFile,stamp,download} from './util.ts'
import type {Modal} from './Chrome.tsx'
export type HistoryTab='saved'|'reviews'|'evidence'
export type HistoryProps={
  w:Workspace;set:(v:Workspace)=>void;restore:(d:Draft,msg:string)=>void;open:(m:Modal)=>void
  tab:HistoryTab;go:(v:HistoryTab)=>void;focus?:string;target:(id:string)=>void
  rows:Review[];report:(s:Saved)=>void;visit:(id:string)=>void;notify:(msg:string)=>void
}
function FitButton({e,d,restore}:{e:Evidence;d:Draft;restore:HistoryProps['restore']}){
  const [ready,confirm]=useState(false)
  const [error,fail]=useState('')
  if(!matches(d,e))return null
  let result:ReturnType<typeof fitReading>
  try{result=fitReading(d,e)}catch(ex){return <small className="warn">{errText(ex)}</small>}
  if(!result.changes.length)return <small>测量值与模型相同</small>
  return <>
    <button className="primary" onClick={()=>confirm(true)}>用复核值另开草稿 <ArrowRight size={16}/></button>
    {ready&&<Dialog title="把复核值带回宏实验室" close={()=>confirm(false)} footer={<>
      <button onClick={()=>confirm(false)}>取消</button><button className="primary" onClick={()=>{
        try{restore(result.draft,'已按记录生成新草稿。原实验未改动。')}catch(err){fail(errText(err))}
      }}>载入新草稿</button>
    </>}>
      <p>{e.title} · {e.file}</p>
      {result.changes.map(t=><strong className="b" key={t}>{t}</strong>)}
      <Message>将替换当前草稿，已保存的快照保留。模型用末尾的净等待补齐实测总拍数，具体的停顿位置仍以原始波形为准。</Message>
      {error&&<Message error>{error}</Message>}
    </Dialog>}
  </>
}
function Scope({d}:{d:Draft}){
  const s=d.config.shape
  let text=''
  try{const g=geometry(s);text=`${s.kind} · INT${s.bits} · M${g.m} K${g.k} N${g.n} × ${g.groups}`}catch{text='无效形状'}
  return <span>{text}</span>
}
function SavedDetail({s,p,remove,load,source}:{s:Saved;p:HistoryProps;remove:()=>void;load:()=>void;source:(e:Evidence)=>void}){
  const d=s.draft,{a,b}=d.config,diff=snapshotDelta(s,p.w.draft)
  const attached=p.w.evidence.filter(e=>d.sources.includes(e.id))
  const affected=p.rows.filter(r=>r.s.id===s.id)
  const describe=(q:typeof a)=>`${q.name} · ${q.rows}×${q.cols} · ${q.flow} · II ${q.ii} · ${q.write} B/拍`
  return <div className="block">
    <div className="line"><h2>{s.name}</h2><div className="actions">
      <button onClick={load}><RotateCcw size={16}/>载入草稿</button>
      <button onClick={()=>p.report(s)}><FileText size={16}/>导出报告</button>
      <IconButton label="删除实验" className="danger" onClick={remove}><Trash2 size={17}/></IconButton>
    </div></div>
    <small>{localTime(s.date)} · v{s.version} · {s.model} · <Scope d={d}/></small>
    <section className="panel block">
      <div className="line"><h3>保存时的判断</h3><strong className={s.issues.length?'warn':'b'}>{s.issues.length?'约束未满足':readingText(s.original)}</strong></div>
      <ReadingTable values={s.original}/>
      {!!s.issues.length&&<Message error>{s.issues.join(' · ')}</Message>}
      <p className="a">A　{describe(a)}</p><p className="b">B　{describe(b)}</p>
      <p>工况　{d.condition}</p>
      {s.memo&&<div className="memo">{s.memo}</div>}
    </section>
    {s.model!==MODEL&&<Message>历史版本采用不同模型，载入后将用当前版本复算。</Message>}
    {affected.length>0&&<section className="panel block"><h3>{affected.length} 条后续复核</h3>
      {affected.slice(0,6).map(q=><div key={q.id} className="line">
        <span>{q.e.title} · {q.after}</span><button className={q.flipped?'warn':'ghost'} onClick={()=>{p.target(q.id);p.go('reviews')}}>{q.state}<ChevronRight size={15}/></button>
      </div>)}
    </section>}
    <details className="advanced panel" open={diff.length>0}>
      <summary><ChevronRight size={17}/>{diff.length?`与当前草稿的 ${diff.length} 处差异`:'参数与当前草稿一致'}</summary>
      {diff.length>0&&<DataTable headers={['参数','快照','当前草稿']} rows={diff} render={r=>r} wrap/>}
    </details>
    {(!!d.pins.length||!!attached.length)&&<section className="panel block"><h3>随实验保存的依据</h3>
      {d.pins.map((c,i)=><div key={i}><button className="text-link" onClick={()=>p.visit(c.id)}>
        {c.venue} {c.year} · {c.id} · {c.mode}<ArrowUpRight size={14}/></button>
        <p className="hint">{c.locator}</p>
      </div>)}
      {attached.map(e=><div key={e.id}><button className="text-link" onClick={()=>source(e)}>{e.title} · {e.file}</button><p className="hint">{e.summary}</p></div>)}
    </section>}
    <div className="actions"><button onClick={()=>jsonFile(s.name+'-'+stamp(),fileFor(d,p.w.evidence,s))}><Download size={16}/>导出实验 JSON</button>
      <button onClick={()=>download('DCIM-测量表-'+stamp()+'.csv',formText([s]),'text/csv;charset=utf-8')}>下载空白测量表</button></div>
  </div>
}
function ReviewDetail({r,p,source}:{r:Review;p:HistoryProps;source:(e:Evidence)=>void}){
  const {s,e}=r
  const mark=()=>{
    const seen=new Set(p.w.seen)
    if(r.seen)seen.delete(r.id);else seen.add(r.id)
    if(seen.size>40000){p.notify('当前工作区复核标记已满，请备份并归档旧实验');return}
    p.set({...p.w,seen:[...seen]})
  }
  return <div className="block">
    <div className="line"><h2>{s.name}</h2><button onClick={mark}>{r.seen?<RotateCcw size={16}/>:<Check size={16}/>}{r.seen?'重新标为待复核':'标为已复核'}</button></div>
    <p className="hint"><Scope d={s.draft}/>　{s.draft.condition}</p>
    <section className="panel block"><h3 className={r.flipped?'warn':'b'}>{r.state}</h3>
      <div className="line verdict"><strong>{r.before}</strong><ArrowRight size={20}/><strong>{r.after}</strong></div>
      <ReadingTable original={s.original} values={r.next}/>
      <p>{r.held.length?'仍沿用原假设　'+r.held.join('、'):'使用同一组配对记录。缺失的字段保持为空。'}</p>
      <FitButton d={s.draft} e={e} restore={p.restore}/>
    </section>
    <section className="panel block">
      <div className="line"><h3>触发复核的原始依据</h3><button onClick={()=>source(e)}>查看来源 <ArrowUpRight size={15}/></button></div>
      <p>{e.title} · {e.summary}</p><p className="hint">{e.file} · {e.locator}</p>
      <p className="hint">{e.warning}</p>
      {e.memo&&<p className="memo">{e.memo}</p>}
    </section>
    <p className="hint">复核始终单独对照原快照。不同来源的频率和拍数不会自动拼成一个工作点。</p>
  </div>
}
export function History(p:HistoryProps){
  const {w,set,tab,go,rows,focus,target}=p,d=w.draft
  const [query,search]=useState(''),[filter,show]=useState('all')
  const [remove,ask]=useState<Saved|Evidence>(),[load,confirm]=useState<Saved>(),[eDialog,detail]=useState<Evidence>()
  const pending=rows.filter(r=>!r.seen).length
  const used=(id:string)=>w.saved.filter(s=>s.draft.sources.includes(id)).length
  const list=useMemo(()=>{
    const q=query.trim().toLowerCase()
    const match=(words:string[])=>words.join(' ').toLowerCase().includes(q)
    if(tab==='saved')return w.saved.filter(s=>match([s.name,s.memo,s.draft.condition,s.draft.config.a.name,s.draft.config.b.name])).map(s=>({
      id:s.id,label:s.name,subtitle:s.issues.length?'约束未满足':readingText(s.original),hint:localTime(s.date),s}))
    if(tab==='reviews')return rows.filter(r=>(filter==='all'||(filter==='flip'?r.flipped:!r.seen))&&match([r.s.name,r.e.file,r.e.title,r.state])).map(r=>({
      id:r.id,label:r.s.name,subtitle:(r.seen?'已读 · ':'待复核 · ')+r.state,hint:r.e.file+' · '+r.e.title,r}))
    return w.evidence.filter(e=>match([e.title,e.file,e.memo,e.summary,e.binding?.condition||'',kinds[e.kind]])&&
      (filter==='all'||(filter==='current'?d.sources.includes(e.id):e.kind===filter))).map(e=>({
        id:e.id,label:e.title,subtitle:kinds[e.kind]+' · '+e.file,hint:(d.sources.includes(e.id)?'草稿引用 · ':'')+localTime(e.date),e}))
  },[w,tab,query,filter,rows,d])
  const item=list.find(q=>q.id===focus)||list[0]
  const e=item&&'e' in item?item.e:undefined
  const change=(v:HistoryTab)=>{go(v);search('');show('all');target('')}
  const removeNow=()=>{
    if(!remove)return
    if('draft' in remove)set({...w,saved:w.saved.filter(s=>s.id!==remove.id),seen:w.seen.filter(id=>!id.startsWith(remove.id+':'))})
    else{
      if(used(remove.id))return
      set({...w,evidence:w.evidence.filter(e=>e.id!==remove.id),draft:{...d,sources:d.sources.filter(id=>id!==remove.id)},seen:w.seen.filter(id=>!id.endsWith(':'+remove.id))})
    }
    ask(undefined);p.notify('已删除所选本地记录')
  }
  const setRef=(e:Evidence)=>{
    const sources=d.sources.includes(e.id)?d.sources.filter(id=>id!==e.id):[...d.sources,e.id]
    if(sources.length>80){p.notify('一次最多引用 80 条来源');return}
    set({...w,draft:{...d,sources}})
  }
  const current=useMemo(()=>{
    if(!e||!matches(d,e))return undefined
    try{return decision(asReading(d.config),simulate(d.config).issues,e)}catch{return undefined}
  },[d,e])
  return <>
    <Toolbar<HistoryTab> items={[[ 'saved','已存实验 · '+w.saved.length],['reviews','待复核 · '+pending],['evidence','数据来源 · '+w.evidence.length]]} current={tab} onChange={change}>
      <button onClick={()=>jsonFile('临界点-工作区-'+stamp(),w)}><Download size={16}/>备份</button>
    </Toolbar>
    <div className="reading records">
      <div className="lib-list">
        <input type="search" aria-label="查找记录" placeholder="搜索实验、工况或来源…" value={query} onChange={e=>search(e.target.value)}/>
        {tab==='reviews'&&<Select label="复核状态" value={filter} onChange={show} items={[[ 'all','全部复核'],['pending','尚未标记'],['flip','仅结论改变']]}/>}
        {tab==='evidence'&&<Select label="来源类型" value={filter} onChange={show} items={[[ 'all','全部来源'],['current','当前草稿引用'],...Object.entries(kinds)]}/>}
        <div className="results-list">
          {list.map(q=><button className={'paper-select '+(item?.id===q.id?'current':'')} key={q.id} onClick={()=>target(q.id)} aria-pressed={item?.id===q.id}>
            <span>{q.subtitle}</span><strong>{q.label}</strong><small>{q.hint}</small></button>)}
        </div>
        <div className="line"><small>{fmt(list.length)} 条记录</small><button className="ghost" onClick={()=>p.open('import')}><FolderInput size={16}/>导入来源</button></div>
      </div>
      <article className="study records-body" key={item?.id||tab}>
        {!item&&<Empty title={filter!=='all'||query?'没有符合条件的记录':tab==='saved'?'把这次判断存下来':tab==='reviews'?'还没有匹配的后续记录':'还没有本地测量记录'}>
          {tab==='saved'?<><p>一起保存两个方案、扫描范围、数值向量与引用。新证据到来后，可以复核当初的选择。</p>
            <button className="primary" onClick={()=>p.open('save')}><Bookmark size={16}/>保存实验</button></>:<>
            <p>先保存实验，再导入同一实现和工况的配对拍数、时序或 VCD，并在预览里关联历史实验。</p>
            <button onClick={()=>p.open('import')}><FolderInput size={17}/>导入数据</button></>}
        </Empty>}
        {item&&'s' in item&&<SavedDetail p={{...p,go:v=>{go(v);search('');show('all')}}} s={item.s} remove={()=>ask(item.s)} load={()=>confirm(item.s)} source={detail}/>}
        {item&&'r' in item&&<ReviewDetail r={item.r} p={p} source={detail}/>}
        {e&&<>
          <div className="line"><h2><HistoryIcon size={20}/>来源详情</h2>
            <div className="actions">
              <button className={d.sources.includes(e.id)?'accent':''} onClick={()=>setRef(e)}>{d.sources.includes(e.id)?'从草稿移除':'引用到草稿'}</button>
              <IconButton label="删除来源" className="danger" onClick={()=>ask(e)}><Trash2 size={17}/></IconButton>
            </div>
          </div>
          {current&&<div className="panel block">
            <h3>与当前草稿比对</h3><p>{current.before} → <em>{current.after}</em></p>
            {current.held.length>0&&<p className="hint">沿用 {current.held.join('、')}</p>}
            <FitButton e={e} d={d} restore={p.restore}/>
          </div>}
          <SourceDetail e={e}/>
          <ValueList rows={[['被实验引用',used(e.id)+' 项'],['关联历史复核',rows.filter(r=>r.e.id===e.id).length+' 项']]}/>
        </>}
      </article>
    </div>
    {eDialog&&<Dialog wide title="引用的测量记录" close={()=>detail(undefined)}><SourceDetail e={eDialog}/></Dialog>}
    {load&&<Dialog small title="载入实验快照" close={()=>confirm(undefined)} footer={<>
      <button onClick={()=>confirm(undefined)}>取消</button>
      <button className="primary" onClick={()=>{confirm(undefined);p.restore(structuredClone(load.draft),'已恢复 '+load.name)}}>载入</button></>}>
      <p>用“{load.name}”替换当前草稿。之后的编辑会自动写入草稿，快照保持原样。</p>
    </Dialog>}
    {remove&&<Dialog small title="删除本地记录" close={()=>ask(undefined)} footer={<>
      <button onClick={()=>ask(undefined)}>取消</button>
      <button className="danger" disabled={!('draft' in remove)&&used(remove.id)>0} onClick={removeNow}>确认删除</button></>}>
      {'draft' in remove?<p>删除“{remove.name}”及它的复核标记。已导入的来源仍保留。</p>:
        used(remove.id)>0?<Message>有 {used(remove.id)} 项已保存实验引用了这条来源。为保留可复核的证据，此处不能删除。</Message>:
        <p>从工作区移除“{remove.title}”及相关复核。不会删除硬盘上的原始文件。</p>}
    </Dialog>}
  </>
}
