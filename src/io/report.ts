import {zipSync,strToU8} from 'fflate'
import {MODEL,SLOTS,VERSION} from '../engine/config.ts'
import type {Slot} from '../engine/config.ts'
import {findBenchmarks} from '../engine/boundaries.ts'
import {axes,headline,propose,sweep,latencyKeys,areaKeys,energyKeys,ioKeys} from '../engine/analysis.ts'
import {simulate} from '../engine/timing.ts'
import {fileFor,asReading,sameTiming} from '../engine/workspace.ts'
import type {Draft,Saved} from '../engine/workspace.ts'
import {stress,matches,decision} from '../engine/review.ts'
import {batch,parseBatch,inverse,classify,enumerateSpace} from '../engine/explore.ts'
import {verifyMapping} from '../engine/integer.ts'
import type {Goal} from '../engine/explore.ts'
import {probe} from '../engine/probe.ts'
import {csvText,energyLabel,errText,escapeText,fmt,localTime,timeLabel,other,digest} from '../util.ts'
import {MODEL_PREFIX,isPrediction,type Evidence} from './evidence.ts'
import {sampleHashes} from './samples.ts'
import {compareCapture,comparisonCSV,rtlKit,tagFor,csvWord} from './rtl.ts'
import {publisher} from './library.ts'

export type ReportRequest={draft:Draft;evidence:Evidence[];saved?:Saved;title:string;memo:string;at:number}
function md(v:string){return v.replace(/\\/g,'\\\\').replace(/([`|[\]*_<>])/g,'\\$1').replace(/[\r\n]+/g,' ')}
const html=escapeText
export const paperStyle=`
.dcim-sheet{box-sizing:border-box;font-family:"Microsoft YaHei UI","Microsoft YaHei","Segoe UI",sans-serif;color:#172127;background:white;border:1px solid #dde4e7;border-radius:4px;margin:0 auto;max-width:880px;padding:30px 38px;line-height:1.52;overflow-wrap:anywhere;font-size:14px;font-variant-numeric:tabular-nums}
.dcim-sheet .banner{display:flex;align-items:center;justify-content:space-between;gap:8px;color:#345b57;font-weight:600;font-size:.9em;border-bottom:2px solid #216957;padding-bottom:8px}
.dcim-sheet .banner span:first-child{white-space:nowrap}
.dcim-sheet .banner span:last-child{text-align:right}
.dcim-sheet .evidence-delta{margin-top:4px;font-size:.92em}
.dcim-sheet h1,.dcim-sheet h2,.dcim-sheet p,.dcim-sheet div{margin:0}
.dcim-sheet h1{font-size:1.65em;line-height:1.32;margin:14px 0 7px}
.dcim-sheet h2{font-size:1.12em;display:block;color:#103b37;margin:15px 0 6px}
.dcim-sheet .byline{color:#465662;font-size:.9em}
.dcim-sheet .verdict{display:block;background:#eef6f3;border-left:3px solid #15785e;margin:12px 0;padding:9px 12px;font-size:1em}
.dcim-sheet strong{font-weight:700}
.dcim-sheet .verdict strong{font-size:1.24em;color:#104e45}
.dcim-sheet table{border-spacing:0;border-collapse:collapse;width:100%;font-size:.95em;table-layout:fixed}
.dcim-sheet td,.dcim-sheet th{border-bottom:1px solid #ccd5db;vertical-align:middle;padding:4px 8px;text-align:left;font-weight:400;overflow-wrap:anywhere}
.dcim-sheet th{font-weight:bold;background:#f0f4f6}
.dcim-sheet th:first-child{width:27%}
.dcim-sheet .fine{font-size:.86em;color:#41505a}
.dcim-sheet .end{border-top:1px solid #bbc8ce;margin-top:14px;padding-top:8px}
.dcim-sheet .row{display:flex;justify-content:space-between;gap:14px;font-weight:600}
@media(max-width:680px){.dcim-sheet{font-size:12px;padding:15px}.dcim-sheet td,.dcim-sheet th{padding:4px}}
@page{size:A4 portrait;margin:14mm;background:#fff}
@media print{.dcim-sheet.brief{font-size:10.8pt}.dcim-sheet{color:black;font-size:9.7pt;padding:0;border:0;max-width:none;border-radius:0;line-height:1.43;-webkit-print-color-adjust:exact;print-color-adjust:exact}.dcim-sheet h1{margin:9px 0 4px}.dcim-sheet h2{margin:10px 0 5px}.dcim-sheet td,.dcim-sheet th{padding:3px 6px}.dcim-sheet tr,.dcim-sheet h2{break-inside:avoid}}
`
const trim=(s:string,n:number)=>s.length<=n?s:s.slice(0,n-1)+'…'
export function buildReview(req:ReportRequest){
  const {draft:d,saved,memo,title,at}=req
  const sources=req.evidence.filter(e=>d.sources.includes(e.id))
  const c=d.config,r=simulate(c),{delta:v}=r,g=r.a.summary.g
  const version='临界点 DCIM Lab '+VERSION+' · '+MODEL
  const context=`${c.shape.kind}　INT${c.shape.bits} × INT${c.shape.bits}　M ${g.m} / K ${g.k} / N ${g.n}　${g.groups} 组　${fmt(g.macs)} MAC　${g.acc} 位累加`
  const verdict=headline(r)
  const band=stress(asReading(c),d.study.margin,d.study.wait)
  const tolerance=`两侧频率各浮动 ±${d.study.margin}%，各自再等 0–${fmt(d.study.wait)} 拍，${band.text}。`
  const note=r.issues.length?r.issues.join('。'):v.winner&&v.budget===0?
    `${v.winner.toUpperCase()} 的优势不足一拍。只要多等 1 拍，${other(v.winner).toUpperCase()} 就会反超。`:v.winner?
    `${v.winner.toUpperCase()} 允许净增 ${fmt(v.budget)} 拍仍不落后，再等到第 ${fmt(v.loss)} 拍将由 ${other(v.winner).toUpperCase()} 反超。`:'当前耗时相同，任意一侧再等 1 拍即落后。'
  const assumptions='时延从首块权重写入到最后结果及净等待结束。带宽 0 表示供给理想。频率为指定输入。面积与能量来自可编辑的单价模型，默认值仅作教学演示。'
  const reason=propose(r).text
  const rows:[string,(s:Slot)=>string][]=[
    ['阵列 / 数据流',k=>`${c[k].rows}×${c[k].cols} · ${c[k].flow} · ${c[k].dual?'双槽':'单槽'}`],
    ['写口 / II',k=>`${fmt(c[k].write)} B/拍 · ${fmt(c[k].ii)} 拍`],
    ['权重分块 / 装载',k=>`${fmt(r[k].summary.count)} 块 · ${fmt(r[k].summary.load)} 拍/块`],
    ['拍数 / 频率',k=>`${fmt(r[k].summary.cycles)} 拍 · ${fmt(c[k].freq,3)} MHz`],
    ['任务耗时',k=>timeLabel(r[k].summary.ns,true)],
    ['持平频率',k=>fmt(k==='a'?v.aMHz:v.bMHz,6)+' MHz'],
    ['存储 / 逻辑吞吐',k=>fmt(r[k].summary.memory)+' B · '+fmt(r[k].summary.tops,6)+' TOPS'],
    ['能量 / 面积估计',k=>energyLabel(r[k].summary.totalPJ)+' · '+fmt(r[k].summary.mm2,7)+' mm²'],
    ['波动时延区间',k=>k==='a'?band.aText:band.bText]
  ]
  const table=[['模型项目','A　'+c.a.name,'B　'+c.b.name],...rows.map(([label,f])=>[label,f('a'),f('b')])]
  const associated=sources.map(e=>{
    const status=matches(d,e)?' · 当前对照 '+decision(asReading(c),r.issues,e).after:' · 独立参考'
    return e.file+' · '+e.locator+' · '+e.summary+status+' · SHA-256 '+e.sha
  })
  const transitions=sources.flatMap(e=>{
    if(!e.binding||!matches(d,e)||e.kind==='cell')return []
    try{
      const initial=e.binding.config
      const old=asReading(initial)
      const result=decision(old,simulate(initial).issues,e)
      if(result.unchanged||!sameTiming(asReading(c),result.next)||r.issues.length||simulate(initial).issues.length)return []
      const change=SLOTS.flatMap(k=>{
        const before=k==='a'?old.ac:old.bc,after=k==='a'?result.next.ac:result.next.bc
        return [before!==after?k.toUpperCase()+' '+fmt(before)+' → '+fmt(after)+' 拍':'',
          initial[k].freq!==c[k].freq?k.toUpperCase()+' '+fmt(initial[k].freq,3)+' → '+fmt(c[k].freq,3)+' MHz':''].filter(Boolean)
      })
      return [`关联时模型　${headline(simulate(initial))}。${change.join('，')}。${result.state}。`]
    }catch{return []}
  })
  const refs=d.pins.map(p=>p.venue+' '+p.year+' · '+p.id+' · '+p.mode+' · '+p.locator)
  const origins=SLOTS.filter(k=>d.origins[k]).map(k=>k.toUpperCase()+' 频率来自 '+d.origins[k])
  const teaching=sources.some(e=>e.memo.startsWith('教学示例 · 非实测')||sampleHashes.has(e.sha))||sampleHashes.has(d.bench.capture?.sha||'')
  const captured=d.bench.capture
  let trace=''
  if(captured){
    try{
      const v=probe(d.bench,'int')
      const test=v.tab==='int'?compareCapture(v,captured):null
      if(test)trace='独立点积 INT'+d.bench.int.bits+' · '+test.verdict+' · '+(captured.tagged?'含刺激标识':'无完整标识')+' · '+captured.file+' · '+captured.sha.slice(0,12)
      else trace='整数轨迹与当前设置不匹配，未判定'
    }catch{trace='整数轨迹未能复核'}
  }
  const proof=[...(trace?[trace]:[]),...origins,...sources.map(e=>(isPrediction(e)?'模型预测 · ':'')+e.file+' · '+e.locator+' · '+e.summary+' · '+e.sha.slice(0,10)),...refs]
  const phases=SLOTS.map(k=>{
    const t=r[k].summary.time
    const bars=[t.loadWait,t.prefill+t.starved+t.conflict,t.body+t.pipe,t.psumWrite+t.drain,t.extra+t.repair]
    const colors=['#50669a','#bb8535','#18816b','#6d568b','#bd504c']
    const active=bars.map((b,i)=>'<span style="height:9px;width:'+(100*b/r[k].summary.cycles)+'%;background:'+colors[i]+'"></span>').join('')
    return '<div style="display:flex;gap:10px;align-items:center;font-size:.91em"><b>'+k.toUpperCase()+'</b><div style="display:flex;flex:1">'+active+'</div><span>'+bars.map(v=>fmt(v)).join(' / ')+'</span></div>'
  }).join('')
  const caveat=proof.length?proof.slice(0,3).map(t=>trim(t,96)).join('　')+(proof.length>3?'　其余见复现包。':''):'尚未引用测量记录或文献工作点。'
  const info=`${localTime(at)} · ${saved?'快照 '+trim(saved.name,35):'当前草稿'}`
  const brief=title.length<=50&&d.condition.length<=70&&memo.length<140&&c.a.name.length<=15&&c.b.name.length<=15&&caveat.length<155&&r.issues.length<=2
  const markup=`<article class="dcim-sheet${brief?' brief':''}"><div class="banner"><span>${html(version)}</span><span>${html(info)}</span></div>
  <h1>${html(trim(title,86))}</h1><p class="byline">${html(context)}</p><p class="byline">工况　${html(trim(d.condition,156))}</p>
  <div class="verdict"><strong>${teaching?'教学示例　':''}${html(verdict)}</strong><p>${html(note)}</p>${transitions.length?'<p class="evidence-delta">'+html(transitions[0])+'</p>':''}</div>
  <table>${table.map((row,i)=>'<tr>'+row.map(v=>i?'<td>'+html(v)+'</td>':'<th>'+html(v)+'</th>').join('')+'</tr>').join('')}</table>
  <h2>关键路径分摊　<span style="font-weight:400;font-size:.83em">权重等待 / 供数与冲突 / 计算 / 写回 / 额外等待　单位为拍</span></h2>
  ${phases}
  <h2>结论边界与下一步</h2>
  <p>${html(r.issues.length?'':tolerance)}${html(reason)}</p>
  ${memo?'<h2>评审备注</h2><p>'+html(trim(memo,210))+'</p>':''}
  <h2>依据与适用范围</h2><p class="fine">${html(caveat)}</p>
  <p class="end fine">${html(assumptions)} 长备注和完整来源请查 Markdown 或复现包。</p></article>`
  const htmlFile=`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline'"><title>${html(title)}</title><style>${paperStyle}body{margin:16px;background:#edf0f2}@media print{body{margin:0;background:white}}</style></head><body>${markup}</body></html>`
  const mdTable=(t:string[][])=>t.map((row,i)=>'| '+row.map(md).join(' | ')+' |'+(i===0?'\n|'+row.map(()=>'---|').join(''):'')).join('\n')
  const costTable=(key:'energy'|'area'|'time'|'io',terms:Record<string,string>)=>mdTable([['项目','A','B'],
    ...Object.entries(terms).map(([k,t])=>[t,...SLOTS.map(slot=>String((r[slot].summary[key] as Record<string,number>)[k]))])])
  const markdown=[
    '# '+md(title),version+'　'+md(info),context,'工况　'+md(d.condition),'## '+verdict,
    note,...transitions.map(t=>md(t)),mdTable(table),r.issues.length?'先修正当前约束。':tolerance,'**下一次验证**　'+reason,
    memo?'## 评审备注\n\n'+md(memo):'','## 数据来源与假设',assumptions,...origins.map(t=>md(t)),
    '每个逻辑 MAC 计乘、加各一项操作。口径相同才可比较。持平频率仅改变一侧时钟，其他输入保持不变。用整数 kHz 交叉相乘判定胜负，正文显示有舍入。',
    teaching?'**含教学示例数据，不能作为芯片实测结论。**':'',trace?md(trace):'',...associated.map(t=>'- '+md(t)),...sources.map(e=>e.memo?md(e.memo):''),
    ...d.pins.map((p,i)=>'- '+(p.id==='0000000'?md(refs[i]):'['+md(refs[i])+']('+publisher(p.id)+')')+'　'+md(p.title)+'　'+md(p.detail)+'　索引指纹 '+p.hash),
    !proof.length?caveat:'','## 关键路径拍数分摊',costTable('time',latencyKeys),'## 搬运量 B',costTable('io',ioKeys),
    '## 能量估计 pJ',costTable('energy',energyKeys),'## 面积估计 µm²',costTable('area',areaKeys),
    '## 复现范围',`${axes[d.scan.axis]}　${d.scan.lo}–${d.scan.hi}　步长 ${d.scan.step}。详见 experiment.json 及复现包内各 CSV。`
  ].filter(Boolean).join('\n\n')+'\n'
  return {markup,markdown,htmlFile,table,sources}
}

export async function bundle(req:ReportRequest){
  const {draft:d,evidence,saved}=req
  const r=simulate(d.config)
  const review=buildReview(req)
  const files:Record<string,Uint8Array>={}
  const add=(name:string,txt:string)=>{files[name]=strToU8(txt)}
  const file=(name:string,obj:unknown)=>add(name,JSON.stringify(obj,null,2)+'\n')
  const table=(name:string,rows:unknown[][])=>add(name,csvText(rows))
  const log:string[]=[]
  function attempt(name:string,fn:()=>void){try{fn()}catch(e){log.push(name+'　'+errText(e))}}
  add('review.html',review.htmlFile)
  add('review.md',review.markdown)
  add('experiment.json',JSON.stringify(fileFor(d,evidence,saved))+'\n')
  file('model.json',{version:VERSION,model:MODEL,a:r.a.summary,b:r.b.summary,issues:r.issues,delta:r.delta,report:{at:req.at,title:req.title,memo:req.memo}})
  table('comparison.csv',review.table)
  table('paired.csv',[['case','a_cycles','a_mhz','b_cycles','b_mhz'],[MODEL_PREFIX+req.title,r.a.summary.cycles,d.config.a.freq,r.b.summary.cycles,d.config.b.freq]])
  for(const k of SLOTS){
    const p=r[k],count=p.summary.count
    const rows:unknown[][]=[['tile','group','K_block','N_block','M_start','bank','write_begin','write_end','ready','issue','done','psum_write','finish','release','K_valid','N_valid','vectors','issued','zeros']]
    for(let j=0;j<count;j++){
      if(count>25000&&j===12500)j=count-12500
      const t=p.tileAt(j)
      rows.push([j+1,t.group,t.ki,t.ni,t.startM,t.bank,t.writeStart,t.writeEnd,t.ready,t.ready+t.issue,t.ready+t.done,t.ready+t.postStart,t.finish,t.until,t.rows,t.cols,t.vectors,t.issued,t.zeros])
    }
    if(count>25000)log.push(k.toUpperCase()+' 的分块表只列首尾各 12,500 个分块，全部分块由实验参数复算。')
    table('schedule-'+k+'.csv',rows)
    file('mapping-'+k+'.json',{seed:d.bench.seed,...verifyMapping(p,d.bench.seed)})
    attempt('目标反推 '+k,()=>file('limits-'+k+'.json',inverse(p,d.study.inverse)))
  }
  attempt('范围扫描',()=>{
    const result=sweep(d.config,d.scan)
    table('sweep.csv',[[d.scan.axis,'a_cycles','b_cycles','a_ns','b_ns','gap_ns','winner','issues'],
      ...result.points.map(q=>[q.x,q.a,q.b,q.at,q.bt,q.gap,q.verdict,q.issues.join(' / ')])])
    file('boundaries.json',result.changes.map(pair=>({before:result.points[pair.before],after:result.points[pair.after]})))
  })
  attempt('单因素反例',()=>{
    const bench=findBenchmarks(d.config)
    const samples=bench.map(q=>({title:q.title,reason:q.reason,values:q.values,samples:q.samples.map(t=>({
      label:t.label,config:t.config,winner:t.sim.delta.winner,cycles:[t.sim.a.summary.cycles,t.sim.b.summary.cycles],ns:[t.sim.delta.ta,t.sim.delta.tb]}))}))
    file('recommended-tests.json',samples)
  })
  attempt('候选空间',()=>{
    const [x,y]=d.study.goals.split(',') as Goal[]
    const list=classify(enumerateSpace(d.config,d.study.side,d.study.space,d.study.limits),x,y,d.study.all)
    table('space.csv',[['id','rows','cols','II','write_B','flow','dual','cycles','ns','nJ','mm2','bytes','tops','front','issues'],
      ...list.map(q=>[q.id+1,q.chip.rows,q.chip.cols,q.chip.ii,q.chip.write,q.chip.flow,q.chip.dual,q.cycles,q.ns,q.nj,q.area,q.byte,q.tops,q.front,q.reasons.join(' / ')])])
  })
  attempt('层表',()=>{
    const steps=parseBatch(d.batchText),list=batch(d.config,steps)
    table('layers.csv',[['name','m','k','n','bits','groups','repeat','a_ns','b_ns','a_pJ','b_pJ','issues'],
      ...list.rows.map(q=>[q.w.name,q.w.m,q.w.k,q.w.n,q.w.bits,q.w.groups,q.w.repeat,q.an,q.bn,q.ap,q.bp,q.issues.join(' / ')])])
  })
  for(const tab of ['int','fault','float'] as const)attempt('数值实验 '+tab,()=>file('probe-'+tab+'.json',probe(d.bench,tab)))
  try{
    const v=probe(d.bench,'int')
    if(v.tab==='int'){
      const stimuli=await rtlKit(v)
      for(const [name,content] of Object.entries(stimuli))add('rtl/'+name,content)
      const trace=d.bench.capture
      if(trace){
        const test=compareCapture(v,trace)
        if(test&&trace.stimulus===await tagFor(v)){
          table('rtl/captured.csv',[['step','cycle','rtl_acc','stimulus_sha256'],...trace.rows.map(row=>[
            row.step,row.cycle,csvWord(row.word,v.width),trace.tagged?trace.stimulus:''])])
          add('rtl/comparison.csv',comparisonCSV(test))
          file('rtl/comparison.json',test)
        }else log.push('激励与对拍轨迹不匹配。原记录保留在实验 JSON 中，未生成差异表。')
      }
    }
  }catch(e){log.push('RTL 激励　'+errText(e))}
  for(const k of review.sources){
    if(k.rows.length)table('data/'+k.id+'.csv',[k.headers,...k.rows])
    if(k.trace)table('data/'+k.id+'-wave.csv',[['time_'+k.trace.unit,...k.trace.labels],...k.trace.rows])
  }
  const replay=await fetch('./replay.py')
  if(!replay.ok)throw new Error('离线复算脚本缺失')
  add('replay.py',await replay.text())
  add('README.txt',[
    '临界点 · DCIM Lab '+VERSION+'　模型 '+MODEL,'',
    '在软件的“导入”中选择此 ZIP 或 experiment.json，载入草稿后可重算。解压后也可用 Python 3.10+ 运行 python replay.py 做独立核对。',
    'review.html 适合 A4 打印。review.md 含完整备注、引用和计算分项。model.json 含未做显示舍入的模型结果。',
    'paired.csv 的 [DCIM_MODEL] 行只包含模型估算，可供独立命令行复算。请使用软件生成的空白测量表记录实测值。',
    'schedule 使用 0 起始时钟边界，区间含首不含尾，tile 编号从 1 起。额外等待和保护恢复在最后分块之后。',
    'recommended-tests.json 为有限搜索得到的单因素反例，保留两侧完整配置与预测值。空表表示未找到可用反转。',
    'sweep 和 boundaries 对应当前已执行的扫描范围。space 按当前候选空间和目标枚举。layers 是独立层的总时间和能量。',
    'rtl 包含独立整数点积的 MEMH 与空轨迹表，若存在匹配的仿真记录会同时生成对照表。有效写回按 step 编号。',
    'mapping 的坐标刺激由种子生成。probe 对应独立的手工点积实验，不代表宏的实际 RTL 吞吐。',
    '原始波形和 PDF 未打包。来源仅包含指纹、定位、摘要和有限预览。校验表用于检测文件改变，不能证明数据的来源真实性。',
    '',log.length?'以下项目已省略或截短':'各分析项目均已导出。',...log
  ].join('\r\n'))
  const checks:Record<string,string>={}
  for(const [name,body] of Object.entries(files))checks[name]=await digest(body.slice().buffer)
  file('sha256.json',checks)
  const data=zipSync(files,{level:5})
  return {bytes:data.slice().buffer,log}
}
