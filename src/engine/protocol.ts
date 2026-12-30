import {geometry,label} from './config.ts'
import type {Config,Chip} from './config.ts'
import type {Boundary} from './boundaries.ts'
import {propose} from './analysis.ts'
import {compareClocks,simulate} from './timing.ts'
import {withConfig,saveExperiment,sameTiming,ensurePortable} from './workspace.ts'
import type {Draft,Workspace,Saved} from './workspace.ts'
import {decision,bindingFor} from './review.ts'
import {identifier,newEvidence,parseMHz,note,readingText} from '../io/evidence.ts'
import type {Source,Note} from '../io/evidence.ts'
import {numberIn,records} from '../io/csv.ts'
import {csvText,fmt} from '../util.ts'

export type PlanRow={id:string;label:string;n:Note|null;fields:Record<string,string>}
const fields=['case','a_cycles','a_mhz','b_cycles','b_mhz','dcim_experiment_id','condition','kind','m','k','n','bits','groups','acc','zero_percent','model_a_cycles','model_b_cycles','comment']
function describe(v:Chip){
  return [v.rows+'x'+v.cols,v.cell,v.flow+(v.flow==='OS'?'('+v.osWindow+')':''),v.dual?'dual':'single',
    'write='+v.write,'ii='+v.ii,'lat='+v.latency,'pipe='+v.stages,'psum='+v.ps+'/'+v.psPort,'input='+v.input,'output='+v.output,
    v.mac,v.tree,v.skip,v.protection,'repair='+v.repair,'extra='+v.extra,'MHz='+v.freq].join(' ')
}
const escapeCell=(v:string)=>/^\s*[=+@-]/.test(v)?"'"+v:v
export function neighboringTrials(d:Draft){
  const cfg=d.config
  const dim=geometry(cfg.shape).conv?'w':'m'
  const keyed=new Map<string,Config>()
  for(const diff of [-1,0,1]){
    const value=cfg.shape[dim]+diff
    if(value<1||value>(dim==='w'?4096:65536))continue
    const c={...cfg,shape:{...cfg.shape,[dim]:value}}
    try{
      const g=geometry(c.shape)
      const key=[g.m,g.k,g.n,g.groups].join(':')
      if(!keyed.has(key)||diff===0)keyed.set(key,c)
    }catch{continue}
  }
  const list=[]
  for(const c of keyed.values()){
    try{
      const s=simulate(c),g=s.a.summary.g
      const label=`${c.shape.kind} · M${g.m} K${g.k} N${g.n}`
      list.push({label,config:c,sim:s,center:c.shape[dim]===cfg.shape[dim]})
    }catch{continue}
  }
  return {dim:dim.toUpperCase(),list}
}
function signature(s:Saved){
  const {config:c,condition}=s.draft,g=geometry(c.shape)
  return {condition,kind:c.shape.kind,m:g.m,k:g.k,n:g.n,bits:c.shape.bits,groups:g.groups,acc:g.acc,zero_percent:c.shape.zero,
    model_a_cycles:s.original.ac,model_b_cycles:s.original.bc}
}
export function formText(snapshots:Saved[]){
  const rows=snapshots.map(s=>[s.name,'','','','',s.id,...Object.values(signature(s)),'',describe(s.draft.config.a),describe(s.draft.config.b)])
  return csvText([[...fields,'model_design_a','model_design_b'],...rows])
}
export function startTrial(w:Workspace,name:string,condition:string,single:boolean,boundary?:Boundary){
  const clean=label(name,50).trim(),scope=label(condition,240).trim()
  if(!clean||!scope)throw new Error('请填写验证组名和工况')
  const d={...w.draft,condition:scope}
  const list=boundary?.samples??neighboringTrials(d).list
  const experiments=list.filter(q=>(boundary||q.center||!single)&&!q.sim.issues.length).map(q=>{
    const {sim:r,config:c}=q
    const memo=`验证组　${clean}\n${boundary?boundary.reason+'\n':''}${propose(r).text}\n单次任务从首块权重写入到末结果。仅记录净总拍数。`
    return saveExperiment(withConfig(d,c),clean+' · '+q.label,memo)
  })
  if(!experiments.length)throw new Error('未找到满足约束的任务，请调整参数')
  if(w.saved.length+experiments.length>1500)throw new Error('实验数量超过工作区上限')
  const next={...w,draft:d,saved:[...experiments,...w.saved]}
  ensurePortable(next)
  return {w:next,experiments,text:formText(experiments)}
}
export function parseForm(text:string):PlanRow[]{
  const ids=new Set<string>()
  return records(text,80).map((r,i)=>{
    if(fields.some(k=>!(k in r)))throw new Error('测量表缺少生成的列。请保留原表头，填入两侧拍数和频率。')
    const id=identifier(r.dcim_experiment_id)
    if(ids.has(id))throw new Error('表内重复实验编号，请每项只保留一行')
    ids.add(id)
    const entry={id,label:label(r.case,130),fields:r}
    if(!r.a_cycles&&!r.b_cycles)return {...entry,n:null}
    const n=note('pair',entry.label,'测量表 · 数据行 '+(i+1))
    const cycles=(v:string)=>numberIn(v,1,Number.MAX_SAFE_INTEGER,'数据行 '+(i+1)+' 的两侧总拍数',true)
    n.values={ac:cycles(r.a_cycles),af:parseMHz(r.a_mhz),bc:cycles(r.b_cycles),bf:parseMHz(r.b_mhz)}
    n.summary=readingText(n.values)
    n.details=[['实验编号',id],['工况',label(r.condition,242)],['实测备注',label(r.comment,1000)||'—']]
    n.warning='配对记录按实验编号和原表条件核对。不从模型字段补填未知频率。'
    return {...entry,n}
  })
}
export function previewForm(w:Workspace,rows:PlanRow[]){
  return rows.map(row=>{
    const s=w.saved.find(v=>v.id===row.id)
    if(!s)return {row,error:'找不到原实验，请先恢复工作区备份'}
    for(const [k,v] of Object.entries(signature(s))){
      if(row.fields[k]!==escapeCell(String(v)))return {row,error:'原表条件已变动 · '+k}
    }
    for(const k of ['a','b'] as const){
      const detail=row.fields['model_design_'+k]
      if(detail!=null&&detail!==describe(s.draft.config[k]))return {row,error:'原方案参数已变动 · '+k.toUpperCase()}
    }
    if(row.n===null)return {row,s}
    const result=decision(s.original,s.issues,row.n)
    const d=compareClocks(s.original.ac,s.original.af,s.original.bc,s.original.bf)
    const deltaA=row.n.values.ac!-s.original.ac,deltaB=row.n.values.bc!-s.original.bc
    const last=w.evidence.find(e=>e.binding?.experiment===s.id)
    const duplicate=!!last&&sameTiming(row.n.values,last.values)&&last.memo===row.fields.comment
    return {row,s,result,duplicate,was:d.winner,delta:fmt(deltaA)+' / '+fmt(deltaB)}
  })
}
export function applyForm(w:Workspace,rows:PlanRow[],src:Source){
  const preview=previewForm(w,rows)
  if(preview.some(p=>p.error))throw new Error('存在未匹配行，已停止导入。请使用原始测量表和对应的实验工作区。')
  const entries=preview.filter(v=>v.result&&!v.duplicate).map(v=>{
    const s=v.s!
    return newEvidence(src,v.row.n!,v.row.fields.comment,{...bindingFor(s.draft,s.draft.condition),experiment:s.id})
  }).filter(v=>!w.evidence.some(e=>e.sha===src.sha&&e.binding?.experiment===v.binding?.experiment))
  if(!entries.length)throw new Error('没有新增完整拍数。已导入的行保持原样。独立重复测量可在 comment 列注明运行编号。')
  if(entries.length+w.evidence.length>1000)throw new Error('测量来源超过工作区上限')
  return {w:{...w,evidence:[...entries,...w.evidence]},entries}
}
