import {useEffect,useMemo,useRef,useState} from 'react'
import {BookMarked,ChevronRight,ExternalLink,FileCheck2,Pin,Search,X} from 'lucide-react'
import type {Slot} from './engine/config.ts'
import type {Catalog,Paper,Family,Citation,OperatingPoint} from './io/library.ts'
import {checkPoints,citation,citeKey,evidenceType,freq,publicCatalog,teachingCatalog,parseCatalog,metrics,publisher,temp,vdd} from './io/library.ts'
import {Dialog,Empty,IconButton,Message,Select,Toolbar,ValueList} from './ui.tsx'
import {errText,fmt} from './util.ts'
import './library.css'

type Mode='macro'|'papers'|'pins'
export type LibraryProps={
  pins:Citation[];setPins:(pins:Citation[])=>void;apply:(s:Slot,v:Citation)=>void
  initialId?:string
}
let session:Catalog|undefined
export function Library(props:LibraryProps){
  const [db,load]=useState<Catalog|undefined>(session)
  const [error,fail]=useState('')
  const input=useRef<HTMLInputElement>(null)
  useEffect(()=>{let live=true
    if(!session)publicCatalog().then(v=>{if(live){session=v;load(v)}}).catch(e=>{if(live)fail(errText(e))})
    return ()=>{live=false}
  },[])
  async function change(action:'default'|'demo'|File){
    try{
      if(typeof action!=='string'&&action.size>16*1024*1024)throw new Error('索引不能超过 16 MiB')
      const next=action==='default'?await publicCatalog():action==='demo'?await teachingCatalog():
        parseCatalog(JSON.parse((await action.text()).replace(/^\uFEFF/,'')))
      session=next;load(next);fail('')
    }catch(e){fail('导入失败，保留当前索引。'+errText(e))}
  }
  if(!db)return <Empty title={error||'正在加载本机文献索引'}/>
  return <>
    <input type="file" hidden ref={input} accept=".json" aria-label="文献索引文件" onChange={e=>{
      const file=e.currentTarget.files?.[0];e.currentTarget.value='';if(file)void change(file)
    }}/>
    <CatalogPage key={db.ledger+db.matrix} {...props} db={db} actions={<>
      <button onClick={()=>input.current?.click()}>导入本机索引</button>
      {db.records.length===0&&<button onClick={()=>change('demo')}>载入教学工作点</button>}
      {(db.records.length>0||db.papers[0]?.classification!=='公开书目')&&<button onClick={()=>change('default')}>返回公开书目</button>}
    </>}/>
    {error&&<Dialog title="无法导入索引" close={()=>fail('')} footer={<button onClick={()=>fail('')}>知道了</button>}><Message>{error}</Message></Dialog>}
  </>
}
const signature=(p:Paper)=>p.venue+' '+p.year+' · '+p.id
const paperState=(p:Paper)=>p.classification==='公开书目'?'仅元数据':'本次会话'
function CatalogPage({pins,setPins,apply,db,initialId,actions}:LibraryProps&{db:Catalog;actions:React.ReactNode}){
  const [mode,go]=useState<Mode>(initialId||!db.records.length?'papers':'macro')
  const [active,focus]=useState(initialId||'')
  const [query,search]=useState(''),[conference,setVenue]=useState(''),[category,setCat]=useState('')
  const [year,setYear]=useState(''),[availability,setAvailability]=useState('')
  const [pick,setPick]=useState<Citation>()
  const top=useRef<HTMLElement>(null)
  const sources=useMemo(()=>{
    const find=(id:string)=>db.records.find(f=>f.versions.some(v=>v.id===id))
    return db.papers.map(p=>{
      const family=find(p.id)
      return {p,family,text:JSON.stringify([p,family]).toLowerCase()}
    })
  },[db])
  const years=[...new Set(db.papers.map(p=>String(p.year)))].sort().reverse()
  const venues=[...new Set(db.papers.map(p=>p.venue))].sort()
  const classes=[...new Set(db.papers.map(p=>p.classification))].sort()
  const macro=mode==='macro'
  const matches=useMemo(()=>{
    const parts=query.toLowerCase().trim().split(/\s+/)
    return sources.filter(({p,text,family})=>{
      if(macro&&family?.id!==p.id)return false
      if(conference&&p.venue!==conference||year&&p.year!==Number(year)||category&&p.classification!==category)return false
      if(availability==='freq'&&!(family?.id===p.id&&family.work.some(w=>w.frequency_hz!=null)))return false
      if(availability==='miss'&&!(family?.id===p.id&&family.work.some(w=>w.frequency_hz===null)))return false
      return parts.every(term=>text.includes(term))
    }).sort((a,b)=>b.p.year-a.p.year||a.p.id.localeCompare(b.p.id))
  },[sources,macro,conference,category,year,availability,query])
  const entry=matches.find(o=>o.p.id===active)||matches[0]
  const p=entry?.p,f=entry?.family
  const primary=f&&p.id===f.id
  useEffect(()=>{top.current?.scrollTo(0,0)},[p?.id,mode])
  const clear=()=>{search('');setVenue('');setCat('');setYear('');setAvailability('')}
  function visit(id:string,tab:Mode='papers'){clear();focus(id);go(tab)}
  const has=(ref:Citation)=>pins.some(v=>citeKey(v)===citeKey(ref))
  const remove=(ref:Citation)=>setPins(pins.filter(v=>citeKey(v)!==citeKey(ref)))
  const total=db.records.flatMap(r=>r.work)
  const PinButton=({item}:{item:Citation})=><button className={has(item)?'accent':'selectable'} aria-pressed={has(item)}
    disabled={!has(item)&&pins.length>=12} onClick={()=>has(item)?remove(item):setPins([...pins,item])}>
    <Pin size={15}/>{has(item)?'已引用':pins.length>=12?'已满 12 条':item.row===-1?'引用文献':'引用此点'}</button>
  return <>
    <Toolbar<Mode> items={[[ 'macro','宏证据 · '+db.records.length],['papers','全部文献 · '+db.papers.length],['pins','引用对照 · '+pins.length]]}
      current={mode} onChange={next=>{if(next!==mode)clear();go(next)}}>
      <span className="hint lib-status">{total.length?total.length+' 个工作点':'公开书目 · 仅元数据'}</span>
      {actions}
    </Toolbar>
    {macro&&!db.records.length?<Empty title="当前索引仅提供出版信息"><p>请导入有权使用的 1.0 索引 JSON，或载入合成示例来比较工作点。</p></Empty>:mode==='pins'?<Pins pins={pins} db={db} visit={visit} remove={remove} tryPoint={setPick}/>:
      <div className="reading">
        <div className="lib-list">
          <div className="lib-search"><Search size={18}/><input aria-label="查找文献" placeholder="题名、作者、工艺、关键词…" value={query} onChange={e=>search(e.target.value)} maxLength={200}/>
            {query&&<IconButton label="清空搜索" onClick={()=>search('')}><X size={16}/></IconButton>}</div>
          <div className="cols2 filters">
            <Select label="会议或期刊" items={[[ '','全部会议与期刊'],...venues]} value={conference} onChange={setVenue}/>
            <Select label="论文年份" items={[[ '','全部年份'],...years]} value={year} onChange={setYear}/>
            <Select label="研究方向" items={[[ '','全部方向'],...classes.map(c=>[c,c.split('_').at(-1)!] as const)]} value={category} onChange={setCat}/>
            <Select label="证据筛选" items={[[ '','全部状态'],['freq','有同点频率'],['miss','含缺失频率']]} value={availability} onChange={setAvailability}/>
          </div>
          <div className="line"><span className="hint">找到 {matches.length} {macro?'个主版本':'篇文献'}</span><button className="ghost hint" onClick={clear}>重置筛选</button></div>
          <div className="results-list">
            {matches.map(({p:item,family})=><button key={item.id} onClick={()=>focus(item.id)} className={'paper-select '+(item.id===p.id?'current':'')}
              aria-pressed={item.id===p.id} title={item.title}>
              <span>{signature(item)}</span><strong>{item.title}</strong>
              <small>{macro&&family?family.process+' · '+family.work.length+' 个工作点':item.classification.split('_').at(-1)}　{paperState(item)}</small>
            </button>)}
          </div>
        </div>
        {!p?<Empty title="没有相符的文献"><button onClick={clear}>清除条件</button></Empty>:<article className="study" ref={top} key={p.id}>
          <div className="line">
            <b className="b">{signature(p)}</b>
            <div className="actions">{publisher(p.id)&&<a target="_blank" rel="noreferrer" href={publisher(p.id)}>IEEE <ExternalLink size={14}/></a>}
              <PinButton item={citation(db,p)}/></div>
          </div>
          <h2 lang="en">{p.title}</h2>
          <p className="muted">{p.authors.join(' · ')} {p.institutions.length?'　'+p.institutions.join(' · '):''}</p>
          <p className="hint">{p.classification.split('_').at(-1)}{p.doi?'　 DOI '+p.doi:''}</p>
          {f&&f.versions.length>1&&<section className="panel block">
            <h3><BookMarked size={19}/>同族版本</h3>
            {f.versions.map(version=>{
              const related=db.papers.find(o=>o.id===version.id)!
              return <div className="version" key={version.id}>
                <button disabled={version.id===p.id} className="text-link" title={related.title} onClick={()=>visit(version.id)}>
                  {signature(related)}{f.id===version.id?' · 主版本':''}</button>
                <p>{version.difference}</p>
              </div>
            })}
            {!primary&&<Message>本篇只显示自己的台账记录。切换到主版本可查该版本绑定的工作点。</Message>}
          </section>}
          {primary&&<><div className="lib-mini">
            {[['工艺',f.process],['存储单元',f.cell],['首结果 / II',fmt(f.cycles_or_ii.latency_cycles)+' / '+fmt(f.cycles_or_ii.ii_cycles)+' 拍']].map(([k,v])=>
              <div key={k}><small>{k}</small><b>{v}</b></div>)}
          </div>
          <p>{f.cycles_or_ii.condition}</p>
          <div className="line"><h3>{p.id==='0000000'?'合成工作点':'索引工作点'}</h3><small>每行沿用同一工作点的条件</small></div>
          {f.work.map((q,i)=>{
            const ref=citation(db,p,f,i)
            return <section className="paper-point" key={i}>
              <div className="line"><h3>{q.mode}</h3><span className="hint">{evidenceType(q.evidence_kind)} · {q.measure_scope}</span></div>
              <p className="point-metrics">{metrics(q)}</p>
              <p>{vdd(q)}　{temp(q)}　<span className={q.frequency_hz===null?'warn':''}>{freq(q)}</span></p>
              <p className="muted">{q.data_conditions}</p>
              <div className="line">
                <small>{q.source_locator}</small>
                <div className="actions">{q.frequency_hz!=null&&<button disabled={!has(ref)&&pins.length>=12} onClick={()=>setPick(ref)}>试用频率</button>}<PinButton item={ref}/></div>
              </div>
            </section>
          })}
          <details className="advanced panel"><summary><ChevronRight size={17}/>算子、容量、面积与测量边界</summary>
            <ValueList rows={[['算子',f.operator],['输入格式',f.formats.input],['权重格式',f.formats.weight],['输出格式',f.formats.output],
              ['容量',f.capacity_scope],['稀疏度',f.sparsity],['测量范围',f.measure_scope]]}/>
            <pre>{JSON.stringify(f.area_boundary,null,2)}</pre>
            {f.limitations.map(t=><p className="warn" key={t}>{t}</p>)}
          </details>
          <details className="advanced panel"><summary><ChevronRight size={17}/>原文图表定位</summary>
            {f.source_locators.map(t=><p key={t}>{t}</p>)}
          </details></>}
          <div className="paper-notes">
            {([['指标记录',p.metrics],['架构',p.architectures],['分析',p.analyses],['需要留意',p.caveats]] as [string,string[]][]).map(([title,lines])=>
              lines.length?<div key={title}><h3>{title}</h3>{lines.map((t,i)=><p key={i}>{t}</p>)}</div>:null)}
          </div>
          {p.related_publication_ids.length>0&&<div className="actions">台账关联
            {db.papers.filter(q=>p.related_publication_ids.includes(q.id)).map(q=><button className="text-link" key={q.id} onClick={()=>visit(q.id)}>{signature(q)}</button>)}
          </div>}
          <div className="panel block">
            <h3><FileCheck2 size={19}/>{paperState(p)}</h3>
            <p className="hint">{p.reading_level}</p>
            <p className="hint">导入的索引仅在本次会话中使用。保存引用后，题名和工作点摘述将随实验保留。应用不会查找本机原文。</p>
          </div>
        </article>}
      </div>}
    {pick&&<Dialog title="把文献频率作为试算输入" close={()=>setPick(undefined)} footer={<>
      {(['a','b'] as const).map(s=><button key={s} className={s} onClick={()=>{apply(s,pick);setPick(undefined)}}>试用于方案 {s.toUpperCase()}</button>)}
    </>}>
      <h3>{pick.title}</h3><p>{pick.mode} · {pick.detail}</p>
      <Message>将引用该工作点，并把 {fmt(pick.mhz,3)} MHz 填到所选方案。频率取至 1 kHz。工艺、精度、路径和计数边界仍需你核实，此处只做假设试算。</Message>
    </Dialog>}
  </>
}
function Pins({db,pins,visit,remove,tryPoint}:{
  db:Catalog;pins:Citation[];visit:(id:string,mode?:Mode)=>void;remove:(c:Citation)=>void;tryPoint:(c:Citation)=>void
}){
  const views=pins.map(c=>{
    const family=db.records.find(r=>r.id===c.id)
    const q=family?.work[c.row]
    return family&&q&&c.hash===db.matrix?{family,q,c}:null
  }).filter((v):v is {family:Family;q:OperatingPoint;c:Citation}=>!!v)
  const flags=[...new Set(views.slice(1).flatMap(o=>checkPoints(views[0],o)))]
  return <div className="work-scroll"><div className="stack">
    {!pins.length?<Empty title="选两条工作点，逐项核对能否比较"><p className="hint">也可以先引用整篇文献，随实验一同保存。</p>
      <button onClick={()=>visit(db.records[0]?.id??db.papers[0].id,db.records.length?'macro':'papers')}>浏览文献</button></Empty>:<>
      <div className="line"><h2>当前实验的引用</h2><span className="hint">共 {pins.length} / 12 条 · 保存实验后保留当时的引文和版本指纹</span></div>
      {views.length>1&&<Message>{flags.length?'这些条件不同或未给出，不能直接按峰值排名。'+flags.join('、')+'。':'字段一致。仍需核对测试向量和测量边界。'}</Message>}
      {views.length>0&&<div className="panel table-wrap matrix-compare">
        <table className="data"><thead><tr><th>对应工作点</th>{views.map(({c})=><th key={citeKey(c)}>{c.venue} {c.year} · {c.id}</th>)}</tr></thead>
          <tbody>{(['模式','工艺','算子','电压','温度','频率','数据条件','实测范围','证据','指标','位置'] as const).map((key,index)=>
            <tr key={key}><th>{key}</th>{views.map(({family:f,q,c})=><td key={citeKey(c)} className="wrap">
              {[q.mode,f.process,f.operator,vdd(q),temp(q),freq(q),q.data_conditions,f.measure_scope,evidenceType(q.evidence_kind),metrics(q),q.source_locator][index]}</td>)}</tr>)}</tbody>
        </table>
      </div>}
      {pins.map(c=><div key={citeKey(c)} className="panel block">
        <div className="line"><button className="text-link" onClick={()=>visit(c.id)}>{c.venue} {c.year} · {c.id} · {c.row<0?'整篇':'工作点 '+(c.row+1)}</button>
          <div className="actions">{c.mhz!=null&&views.some(v=>v.c===c)&&<button onClick={()=>tryPoint(c)}>试用频率</button>}<button onClick={()=>remove(c)}>移除引用</button></div></div>
        <strong>{c.title}</strong><p>{c.detail}</p><small>{c.locator} · 数据版 {c.hash.slice(0,12)}</small>
        {c.hash!==(c.row<0?db.ledger:db.matrix)&&<Message>快照来自不同版本，仅保留当时的引用。请到当前索引重新核对。</Message>}
      </div>)}
    </>}
  </div></div>
}
