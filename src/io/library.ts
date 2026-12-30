import publicRecords from './catalog.json' with {type:'json'}
import {label,numeric,record} from '../engine/config.ts'
import {fmt} from '../util.ts'

export type Paper={
  id:string;title:string;year:number;doi:string;classification:string;venue:string
  authors:string[];institutions:string[];metrics:string[];architectures:string[];analyses:string[];caveats:string[]
  related_publication_ids:string[];reading_level:string;files:{version:string;pages:number;sha:string;present:boolean;verified:boolean}[]
}
export type OperatingPoint={
  mode:string;vdd_v:number|null;frequency_hz:number|null;temperature_c:number|null
  metrics:Record<string,number>;measure_scope:string;evidence_kind:string;data_conditions:string;source_locator:string
}
export type Family={
  id:string;design_family:string;source_locators:string[];process:string;cell:string
  capacity_bits:number|null;capacity_scope:string;formats:{input:string;weight:string;output:string}
  operator:string;cycles_or_ii:{latency_cycles:number|null;ii_cycles:number|null;condition:string;ii_evidence:string}
  area_boundary:Record<string,unknown>;sparsity:string;measure_scope:string;limitations:string[]
  versions:{id:string;role:string;difference:string}[];work:OperatingPoint[]
}
export type Catalog={schema:1;papers:Paper[];records:Family[];matrix:string;ledger:string}
export type Citation={
  id:string;row:number;title:string;venue:string;year:number;mode:string;hash:string;locator:string;detail:string;mhz:number|null
}
export function parseCitation(raw:unknown):Citation{
  const r=record(raw)
  const id=label(r.id,12),hash=label(r.hash,64)
  if(!/^\d{5,12}$/.test(id)||!/^[0-9a-f]{64}$/.test(hash))throw new Error('文献编号或版本无效')
  return {id,row:numeric(r.row,-1,4096,'工作点编号'),title:label(r.title,2000),venue:label(r.venue,100),year:numeric(r.year,1900,2200,'年份'),
    mode:label(r.mode,500),hash,locator:label(r.locator,3000),detail:label(r.detail,6000),mhz:r.mhz===null?null:numeric(r.mhz,0,1e6,'参考频率',true)}
}
export function evidenceType(t:string){
  return ({silicon_measured:'芯片实测',transistor_level_simulated:'晶体管仿真',implementation_baseline_evaluation:'实现基准评估'} as Record<string,string>)[t]||t
}
export const metricNames:Record<string,string>={
  energy_efficiency_TOPS_W:'TOPS/W',throughput_TOPS:'TOPS',compute_density_TOPS_mm2:'TOPS/mm²',throughput_GOPS:'GOPS',
  energy_efficiency_TFLOPS_W:'TFLOPS/W',compute_density_TFLOPS_mm2:'TFLOPS/mm²',compute_power_mW:'mW',
  clock_period_ns:'ns 周期',throughput_TFLOPS:'TFLOPS',access_time_ns:'ns 访问'
}
export function metrics(q:OperatingPoint){
  return Object.entries(q.metrics).map(([k,v])=>v+' '+(metricNames[k]||k)).join(' · ')
}
export const vdd=(q:OperatingPoint)=>q.vdd_v==null?'电压未给出':q.vdd_v+' V'
export const temp=(q:OperatingPoint)=>q.temperature_c==null?'温度未给出':q.temperature_c+' °C'
export const freq=(q:OperatingPoint)=>q.frequency_hz==null?'频率未绑定':fmt(q.frequency_hz/1e6,6)+' MHz'
export function citation(db:Catalog,p:Paper,f?:Family,row=-1):Citation {
  const q=f?.work[row]
  if(row>=0&&(!q||p.id!==f?.id))throw new Error('工作点与版本无法对应')
  return {id:p.id,row,title:p.title,venue:p.venue,year:p.year,mode:q?q.mode:'整篇',hash:q?db.matrix:db.ledger,
    locator:q?q.source_locator:p.doi?'DOI '+p.doi:p.reading_level,mhz:q?.frequency_hz?q.frequency_hz/1e6:null,
    detail:q?[f!.process,vdd(q),temp(q),freq(q),metrics(q),evidenceType(q.evidence_kind),q.measure_scope,q.data_conditions].join(' · '):p.metrics[0]||p.analyses[0]||p.reading_level}
}
export const citeKey=(v:Pick<Citation,'id'|'row'|'hash'>)=>v.id+'#'+v.row+'@'+v.hash
export const publisher=(id:string)=>id==='0000000'?'':'https://ieeexplore.ieee.org/document/'+id+'/'
export function checkPoints(a:{family:Family;q:OperatingPoint},b:{family:Family;q:OperatingPoint}){
  const u=a.q,v=b.q
  const out:string[]=[]
  if(u.mode!==v.mode)out.push('精度或模式')
  if(a.family.process!==b.family.process)out.push('工艺')
  if(a.family.operator!==b.family.operator)out.push('算子与计数')
  if(u.vdd_v==null||v.vdd_v==null||u.vdd_v!==v.vdd_v)out.push('电压')
  if(u.temperature_c==null||v.temperature_c==null||u.temperature_c!==v.temperature_c)out.push('温度')
  if(u.frequency_hz==null||v.frequency_hz==null||u.frequency_hz!==v.frequency_hz)out.push('频率')
  if(u.measure_scope!==v.measure_scope||a.family.measure_scope!==b.family.measure_scope)out.push('测量范围')
  if(u.evidence_kind!==v.evidence_kind)out.push('证据类型')
  if(u.data_conditions!==v.data_conditions||a.family.sparsity!==b.family.sparsity)out.push('活动与稀疏')
  if(!Object.keys(u.metrics).some(k=>k in v.metrics))out.push('指标单位')
  return out
}

async function fingerprint(value:unknown){
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value)))
  return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('')
}
function metadata(p:Pick<Paper,'id'|'title'|'doi'|'venue'|'year'|'authors'>):Paper{
  return {...p,classification:'公开书目',institutions:[],metrics:[],architectures:[],analyses:[],caveats:[],
    related_publication_ids:[],reading_level:'仅含出版元数据，工作点需核对原文',files:[]}
}
export async function publicCatalog():Promise<Catalog>{
  return {schema:1,papers:publicRecords.map(metadata),records:[],matrix:await fingerprint([]),ledger:await fingerprint(publicRecords)}
}
// A reserved identifier prevents teaching data from becoming a publication link.
export async function teachingCatalog():Promise<Catalog>{
  const id='0000000',note='合成教学数据，未经实测'
  const papers=[{...metadata({id,title:'两组假设工况下的 INT8 宏 · 合成示例',year:2026,doi:'',venue:'教学示例',authors:[]}),
    classification:note,reading_level:note}]
  const records:Family[]=[{id,design_family:'demo',source_locators:[note],process:'假设工艺',cell:'教学 SRAM',capacity_bits:null,
    capacity_scope:'未设定',formats:{input:'INT8',weight:'INT8',output:'INT32'},operator:'有符号 MAC',
    cycles_or_ii:{latency_cycles:3,ii_cycles:1,condition:note,ii_evidence:note},area_boundary:{},sparsity:'稠密',measure_scope:'仅宏',
    limitations:[note],versions:[{id,role:'例题',difference:''}],work:[400,410,null].map((mhz,i)=>({
      mode:'INT8',vdd_v:i===0?0.75:0.8,temperature_c:25,frequency_hz:mhz===null?null:mhz*1e6,
      metrics:{throughput_GOPS:mhz===null?10:mhz*0.032},measure_scope:'仅宏',evidence_kind:'合成示例',data_conditions:'稠密向量',
      source_locator:note+' · 工况 '+(i+1)
    }))}]
  return {schema:1,papers,records,matrix:await fingerprint(records),ledger:await fingerprint(papers)}
}
const list=(value:unknown,limit=4096):unknown[]=>{
  if(!Array.isArray(value)||value.length>limit)throw new Error('索引列表缺失或超出限制')
  return value
}
const lines=(value:unknown)=>list(value??[]).map(v=>label(v,12000))
function identifier(value:unknown){
  const id=label(value,12)
  if(!/^\d{5,12}$/.test(id))throw new Error('索引中的文献编号有误')
  return id
}
function digest(value:unknown){
  const h=label(value,64)
  if(!/^[a-f0-9]{64}$/.test(h))throw new Error('索引版本指纹缺失')
  return h
}
const text=(v:unknown)=>label(v??'',3000)
const optional=(v:unknown,lo=0,hi=1e14)=>v==null?null:numeric(v,lo,hi,'工作点数值',true)
export function parseCatalog(raw:unknown):Catalog{
  const db=record(raw)
  if(db.schema!==1)throw new Error('请选择 1.0 版文献索引 JSON')
  const seen=new Set<string>()
  const papers=list(db.papers).map(row=>{
    const p=record(row),id=identifier(p.id)
    if(seen.has(id))throw new Error('同一出版版本出现多次')
    seen.add(id)
    return {id,title:label(p.title,2000),year:numeric(p.year,1900,2200,'年份'),venue:label(p.venue,100),doi:text(p.doi),
      classification:text(p.classification),authors:lines(p.authors),institutions:lines(p.institutions),metrics:lines(p.metrics),
      architectures:lines(p.architectures),analyses:lines(p.analyses),caveats:lines(p.caveats),
      related_publication_ids:lines(p.related_publication_ids),reading_level:text(p.reading_level)||'本机导入的索引',
      // Ignore file manifests, paths and old availability flags. No disk discovery.
      files:[]}
  })
  if(!papers.length)throw new Error('索引没有出版记录')
  const primary=new Set<string>()
  const records=list(db.records).map(row=>{
    const f=record(row),id=identifier(f.id),formats=record(f.formats),cycles=record(f.cycles_or_ii)
    const versions=list(f.versions,100).map(item=>{
      const v=record(item),ref=identifier(v.id)
      if(!seen.has(ref))throw new Error('索引缺少关联版本')
      return {id:ref,role:text(v.role),difference:text(v.difference)}
    })
    if(!versions.some(v=>v.id===id)||primary.has(id))throw new Error('主版本丢失或重复')
    primary.add(id)
    const work=list(f.work).map(item=>{
      const q=record(item)
      const measures=Object.entries(record(q.metrics)).map(([k,v])=>[label(k,120),numeric(v,-1e20,1e20,'指标',true)])
      return {mode:label(q.mode,500),vdd_v:optional(q.vdd_v),frequency_hz:optional(q.frequency_hz,0.001,1e12),
        temperature_c:optional(q.temperature_c,-273.15),metrics:Object.fromEntries(measures),
        measure_scope:text(q.measure_scope),evidence_kind:text(q.evidence_kind),data_conditions:text(q.data_conditions),
        source_locator:text(q.source_locator)}
    })
    return {id,versions,work,design_family:text(f.design_family),cell:text(f.cell),process:text(f.process),
      source_locators:lines(f.source_locators),capacity_bits:optional(f.capacity_bits),capacity_scope:text(f.capacity_scope),
      formats:{input:text(formats.input),weight:text(formats.weight),output:text(formats.output)},operator:text(f.operator),
      cycles_or_ii:{condition:text(cycles.condition),ii_evidence:text(cycles.ii_evidence),ii_cycles:optional(cycles.ii_cycles),latency_cycles:optional(cycles.latency_cycles)},
      area_boundary:record(f.area_boundary??{}),sparsity:text(f.sparsity),measure_scope:text(f.measure_scope),limitations:lines(f.limitations)}
  })
  const result:Catalog={schema:1,ledger:digest(db.ledger),matrix:digest(db.matrix),papers,records}
  const byId=new Map(papers.map(p=>[p.id,p]))
  for(const p of papers)parseCitation(citation(result,p))
  for(const f of records)f.work.forEach((_,i)=>parseCitation(citation(result,byId.get(f.id)!,f,i)))
  return result
}
