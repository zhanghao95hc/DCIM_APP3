import {VERSION,MODEL,initial,parseConfig,label,record,choice,numeric,SLOTS} from './config.ts'
import type {Config,Slot} from './config.ts'
import {simulate} from './timing.ts'
import {axes,defaultScan} from './analysis.ts'
import type {Scan,Axis} from './analysis.ts'
import {DEMO_BATCH,noLimits,defaultSpace} from './explore.ts'
import type {Space,Limits} from './explore.ts'
import {initialBench,parseBench} from './bench.ts'
import type {Bench} from './bench.ts'
import {citeKey,parseCitation,type Citation} from '../io/library.ts'
import {parseEvidence,parseReading,array,identifier} from '../io/evidence.ts'
import type {Reading,Evidence} from '../io/evidence.ts'
import {eq,uid} from '../util.ts'

export const FILE_VERSION='dcim-workspace/1'
export const SINGLE='dcim-experiment/1'
export type Study={
  side:Slot;space:Space;limits:Limits;goals:'ns,area'|'ns,nj'|'nj,area';all:boolean;inverse:Limits
  margin:number;wait:number
}
export type Draft={
  config:Config;condition:string;bench:Bench;pins:Citation[];sources:string[];scan:Scan;study:Study
  batchText:string;origins:Record<Slot,string>
}
export type Saved={
  id:string;date:number;version:string;model:string;name:string;memo:string;draft:Draft
  original:RequiredReading;issues:string[]
}
export type RequiredReading={ac:number;bc:number;af:number;bf:number}
export type Workspace={schema:typeof FILE_VERSION;draft:Draft;saved:Saved[];evidence:Evidence[];seen:string[]}

export function defaultDraft():Draft{
  return {config:initial(),condition:'教学基准 · 首块写入到末结果',bench:structuredClone(initialBench),pins:[],sources:[],scan:{...defaultScan},
    study:{side:'b',space:{...defaultSpace},limits:{...noLimits},goals:'ns,area',all:false,inverse:{...noLimits,ns:1320,nj:18,area:.004},margin:1,wait:6},
    batchText:DEMO_BATCH,origins:{a:'',b:''}}
}
export function emptyWorkspace():Workspace{return {schema:FILE_VERSION,draft:defaultDraft(),saved:[],evidence:[],seen:[]}}
function parseLimits(obj:unknown):Limits{
  const l=record(obj),n=(k:string)=>numeric(l[k],0,1e12,k,true)
  return {ns:n('ns'),nj:n('nj'),area:n('area'),tops:n('tops')}
}
function parseStudy(obj:unknown):Study{
  const s=record(obj),p=record(s.space)
  if(typeof s.all!=='boolean')throw new Error('目标个数无效')
  return {side:choice(s.side,SLOTS,'方案'),goals:choice(s.goals,['ns,area','ns,nj','nj,area'] as const,'Pareto 指标'),all:s.all,
    limits:parseLimits(s.limits),inverse:parseLimits(s.inverse),
    space:{ii:label(p.ii),write:label(p.write),rows:label(p.rows),cols:label(p.cols),
      flow:choice(p.flow,['both','fixed'] as const,'数据流'),dual:choice(p.dual,['both','fixed'] as const,'缓冲选择')},
    margin:numeric(s.margin,0,99,'频率变化',true),wait:numeric(s.wait,0,1e9,'额外等待')}
}
export function parseDraft(raw:unknown):Draft{
  const r=record(raw),s=record(r.scan),origins=record(r.origins)
  const scan:Scan={axis:choice(s.axis,Object.keys(axes) as Axis[],'轴'),side:choice(s.side,SLOTS,'方案'),
    lo:numeric(s.lo,0,1e9,'扫描起点'),hi:numeric(s.hi,0,1e9,'扫描终点'),step:numeric(s.step,1,1e9,'扫描步长')}
  const pins=array(r.pins,12,parseCitation)
  if(new Set(pins.map(citeKey)).size!==pins.length)throw new Error('重复引用')
  return {config:parseConfig(r.config),condition:label(r.condition,240),bench:parseBench(r.bench),pins,sources:[...new Set(array(r.sources,80,identifier))],
    scan,study:parseStudy(r.study),batchText:label(r.batchText,500000,'批量负载'),origins:{a:label(origins.a,400),b:label(origins.b,400)}}
}
export function asReading(c:Config):RequiredReading{
  const s=simulate(c)
  return {ac:s.a.summary.cycles,bc:s.b.summary.cycles,af:c.a.freq,bf:c.b.freq}
}
export function saveExperiment(draft:Draft,name:string,memo:string):Saved{
  const d=parseDraft(draft)
  if(!d.condition.trim()||!name.trim())throw new Error('请填写实验名和工况')
  return {id:uid(),date:Date.now(),version:VERSION,model:MODEL,name:label(name.trim(),120),memo:label(memo.trim(),5000),draft:d,
    original:asReading(d.config),issues:simulate(d.config).issues}
}
function parseSaved(obj:unknown):Saved{
  const p=record(obj),draft=parseDraft(p.draft),original=parseReading(p.original)
  if(!original.ac||!original.af||!original.bc||!original.bf)throw new Error('历史拍数或频率不完整')
  const {ac,af,bc,bf}=original
  const issues=array(p.issues,24,v=>label(v,500)),model=label(p.model,80)
  if(model===MODEL&&(!sameTiming(asReading(draft.config),original)||!eq(simulate(draft.config).issues,issues)))
    throw new Error('快照与模型复算不一致，请检查原文件')
  return {id:identifier(p.id),date:numeric(p.date,0,8e15,'实验时间'),name:label(p.name,120),memo:label(p.memo,5000),
    version:label(p.version,80),model,draft,original:{ac,bc,af,bf},issues}
}
export function parseWorkspace(raw:unknown):Workspace{
  const r=record(raw)
  if(r.schema!==FILE_VERSION&&r.schema!==SINGLE)throw new Error('不是受支持的工作区或实验包')
  const draft=parseDraft(r.draft),saved=array(r.saved,1500,parseSaved),evidence=array(r.evidence,1000,parseEvidence)
  const seen=array(r.seen,40000,v=>label(v,110))
  const ids=new Set(evidence.map(e=>e.id))
  if(ids.size!==evidence.length||new Set(saved.map(p=>p.id)).size!==saved.length)throw new Error('文件内有重复记录编号')
  if([draft,...saved.map(s=>s.draft)].some(d=>d.sources.some(id=>!ids.has(id))))throw new Error('实验引用了缺失的来源')
  return {schema:FILE_VERSION,draft,saved,evidence,seen}
}
export function fileFor(d:Draft,evidence:Evidence[],saved?:Saved){
  return {schema:SINGLE,draft:d,saved:saved?[saved]:[],evidence:evidence.filter(e=>d.sources.includes(e.id)),seen:[]}
}
// Reserve space in a 64 MiB portable file for the editable draft, seen IDs and JSON envelope.
const sizes=new WeakMap<object,number>()
export function ensurePortable(w:Workspace){
  let total=0
  for(const row of [...w.saved,...w.evidence]){
    let size=sizes.get(row)
    if(size===undefined){
      size=new TextEncoder().encode(JSON.stringify(row)).byteLength+1
      sizes.set(row,size)
    }
    total+=size
    if(total>50*1024**2)throw new Error('历史实验和来源超过 50 MiB，可能无法完整恢复备份。请先导出工作区，移出不再需要的实验或大型来源。')
  }
  return total
}
export function mergeWorkspace(current:Workspace,incoming:Workspace,restore:boolean):Workspace{
  function join<T extends {id:string}>(a:T[],b:T[]){
    const ids=new Map(a.map(r=>[r.id,r]))
    for(const row of b){
      const existing=ids.get(row.id)
      if(existing&&!eq(existing,row))throw new Error('同一编号有不同内容，已取消合并以保护本地记录')
      ids.set(row.id,row)
    }
    return [...ids.values()]
  }
  const result={...current,saved:join(current.saved,incoming.saved).sort((a,b)=>b.date-a.date),
    evidence:join(current.evidence,incoming.evidence).sort((a,b)=>b.date-a.date),
    draft:restore?incoming.draft:current.draft,seen:[...new Set([...current.seen,...incoming.seen])]}
  return parseWorkspace(result)
}
export function withConfig(d:Draft,c:Config):Draft{
  const origins={...d.origins}
  for(const k of SLOTS)if(c[k].freq!==d.config[k].freq)origins[k]=''
  return {...d,origins,config:c}
}
export function sameTiming(a:Reading,b:Reading){return a.ac===b.ac&&a.af===b.af&&a.bc===b.bc&&a.bf===b.bf}
