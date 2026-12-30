import {parseConfig,GEOMETRY,choice,BITS,numeric,setPrecision} from './config.ts'
import type {Config,Slot,Chip,Bits} from './config.ts'
import {makePlan,simulate} from './timing.ts'
import type {Plan} from './timing.ts'
import {records,numberIn} from '../io/csv.ts'
export const goals={ns:'耗时 ns',nj:'能量 nJ',area:'面积 mm²'}
export type Goal=keyof typeof goals
export type Limits={ns:number;nj:number;area:number;tops:number}
export const noLimits:Limits={ns:0,nj:0,area:0,tops:0}
export type Space={rows:string;cols:string;ii:string;write:string;flow:'both'|'fixed';dual:'both'|'fixed'}
export const defaultSpace:Space={rows:'8,16,32,64',cols:'8,16,32,64',ii:'2,4,8',write:'4,8,16,32',flow:'both',dual:'both'}
export type Design={id:number;chip:Chip;ns:number;nj:number;area:number;byte:number;cycles:number;tops:number;reasons:string[];front:boolean}
export function limitation(plan:Plan,limits:Limits){
  const r=plan.summary,reasons=[...r.violations]
  if(limits.ns&&r.ns>limits.ns*(1+1e-12))reasons.push('超时')
  if(limits.nj&&r.totalPJ/1000>limits.nj*(1+1e-12))reasons.push('能量超标')
  if(limits.area&&r.mm2>limits.area*(1+1e-12))reasons.push('面积超标')
  if(limits.tops&&r.tops<limits.tops*(1-1e-12))reasons.push('吞吐不足')
  return reasons
}
function readList(text:string,max:number,geom=false){
  const set=new Set(text.split(/[，,、\s]+/).filter(Boolean).map(x=>numberIn(x,1,max,'扫描值 '+x,true)))
  if(!set.size)throw new Error('候选列表不能为空')
  if(geom)for(const v of set)choice(v,GEOMETRY,'阵列大小，支持 '+GEOMETRY.join('、'))
  return Array.from(set)
}
export function enumerateSpace(config:Config,side:Slot,space:Space,limits:Limits):Design[]{
  const p=config[side]
  const ws=readList(space.write,4096),rs=readList(space.rows,256,true),cs=readList(space.cols,256,true),is=readList(space.ii,256)
  const flows=space.flow==='both'?['WS','OS'] as const:[p.flow]
  const bufs=space.dual==='both'?[true,false]:[p.dual]
  if(rs.length*cs.length*is.length*ws.length*flows.length*bufs.length>4096)
    throw new Error('超过 4,096 种组合。请减少离散值或固定数据流与缓冲方式')
  const points:Design[]=[]
  for(const rows of rs)for(const cols of cs)for(const ii of is)for(const write of ws)for(const flow of flows)for(const dual of bufs){
    const chip={...p,rows,cols,write,flow,dual,ii,mac:'custom' as const}
    const plan=makePlan(config.shape,chip),r=plan.summary
    points.push({id:points.length,chip,ns:r.ns,nj:r.totalPJ/1000,area:r.mm2,byte:r.memory,cycles:r.cycles,tops:r.tops,
      reasons:limitation(plan,limits),front:false})
  }
  return points
}
export function classify(points:Design[],x:Goal,y:Goal,all:boolean):Design[]{
  const dims:Goal[]=all?['ns','nj','area']:[x,y]
  const order=(a:Design,b:Design)=>{
    for(const k of dims)if(a[k]!==b[k])return a[k]-b[k]
    return a.id-b.id
  }
  // Lexicographic traversal guarantees a later design cannot dominate a previous
  // design. Equal measurements remain eligible with both configurations retained.
  const frontier:Design[]=[]
  const sorted=points.map(p=>({...p,front:false})).sort(order)
  for(const design of sorted){
    if(design.reasons.length)continue
    const dominated=frontier.some(other=>dims.every(k=>other[k]<=design[k])&&dims.some(k=>other[k]<design[k]))
    if(!dominated){design.front=true;frontier.push(design)}
  }
  return sorted
}
export function inverse(plan:Plan,limits:Limits){
  const {p,s,summary:r}=plan
  const timeLimit=Math.min(limits.ns||Infinity,limits.tops?2*r.g.macs/(limits.tops*1000):Infinity)
  const finite=Number.isFinite(timeLimit)
  const maxCycles=finite?Math.floor(timeLimit*p.freq/1000+1e-9):null
  const minMHz=finite?r.cycles*1000/timeLimit:null
  const margin=maxCycles===null?null:maxCycles-r.cycles
  const fixedPJ=r.totalPJ-r.energy.mac
  const availablePJ=limits.nj>0?limits.nj*1000-fixedPJ:null
  const maxMac=availablePJ!==null&&r.macWork>0?availablePJ/r.macWork:null
  const areaLeft=limits.area?limits.area-r.mm2:null
  const byteLeft=p.memory?p.memory-r.memory:null
  const maxLeak=limits.nj?(limits.nj*1000-r.totalPJ+r.energy.leak)/r.ns:null
  let maxII:number|null=null,minWrite:number|null=null
  const fits=(edit:Partial<Chip>)=>makePlan(s,{...p,...edit}).summary.cycles<=(maxCycles??Infinity)
  if(finite){
    for(let ii=1;ii<=256;ii++)if(fits({ii,mac:'custom'}))maxII=ii
    if(fits({write:4096})){
      let lo=1,hi=4096
      while(lo<hi){const mid=Math.floor((lo+hi)/2);if(fits({write:mid}))hi=mid;else lo=mid+1}
      minWrite=lo
    }
  }
  return {minMHz,maxCycles,margin,maxMac,availablePJ,areaLeft,byteLeft,maxLeak,maxII,minWrite,finite,
    reasons:limitation(plan,limits),timeLimit}
}
export const DEMO_BATCH=[
  'name,m,k,n,bits,groups,repeat',
  '短向量,1,128,32,8,1,32',
  '临界层,5,128,32,8,1,1',
  '非整分块,31,130,33,8,1,8',
  '3×3 卷积映射,196,288,64,8,1,1',
  '逐通道映射,196,9,1,8,32,1',
  'QKᵀ,32,64,128,8,4,1',
  'AV,32,128,64,8,4,1'
].join('\n')
export type WorkItem={name:string;m:number;k:number;n:number;bits:Bits;groups:number;repeat:number}
export function parseBatch(text:string):WorkItem[]{
  return records(text,500).map((r,i)=>{
    const start='第 '+(i+2)+' 行 '
    const read=(k:string,max=65536,def='')=>numberIn(r[k]||def,1,max,start+k,true)
    const name=r.name||r.case||'负载 '+(i+1)
    if(name.length>120)throw new Error(start+'名称过长')
    return {name,m:read('m'),k:read('k'),n:read('n'),bits:choice(read('bits',16,'8'),BITS,start+'位宽'),groups:read('groups',65536,'1'),repeat:read('repeat',1e6,'1')}
  })
}
export function workConfig(c:Config,w:WorkItem){
  const cfg=setPrecision(c,w.bits)
  Object.assign(cfg.shape,{kind:'GEMM',m:w.m,k:w.k,n:w.n,groups:w.groups})
  return parseConfig(cfg)
}
export function batch(c:Config,items:WorkItem[]){
  const totals={an:0,bn:0,ap:0,bp:0,invalid:0,awins:0,bwins:0}
  const rows=items.map(w=>{
    const config=workConfig(c,w)
    const {a,b,delta,issues}=simulate(config)
    const an=a.summary.ns*w.repeat,bn=b.summary.ns*w.repeat
    const ap=a.summary.totalPJ*w.repeat,bp=b.summary.totalPJ*w.repeat
    numeric(an,0,1e30,'批次耗时',true)
    totals.an+=an;totals.bn+=bn;totals.ap+=ap;totals.bp+=bp
    if(issues.length)totals.invalid++
    else if(delta.winner==='a')totals.awins++
    else if(delta.winner==='b')totals.bwins++
    return {w,config,an,bn,ap,bp,issues,delta}
  })
  return {totals,rows}
}
