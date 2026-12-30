// All frequencies in MHz, times in ns, energies in pJ and areas in µm² unless labelled.
export const VERSION = '1.0.0'
export const MODEL = 'dcim-slot-1'
export type Bits = 4 | 8 | 16
export const BITS = [4, 8, 16] as const
export type Slot = 'a' | 'b'
export const SLOTS = ['a', 'b'] as const
export const GEOMETRY = [4, 8, 16, 32, 64, 128, 256] as const
export const KINDS = ['GEMM','Conv2D','Depthwise','QKᵀ','AV'] as const
export type Shape = {
  kind: typeof KINDS[number]
  m: number; k: number; n: number; groups: number
  bits: Bits; acc: 0 | 16 | 24 | 32 | 40 | 48 | 64
  h: number; w: number; cin: number; cout: number; kernel: number; stride: number; pad: number
  zero: number
}
export const FLOWS = ['WS','OS'] as const
export const CELLS = ['6T','8T','Latch'] as const
export const MACS = ['serial','slice2','slice4','parallel','custom'] as const
export const TREES = ['binary','compressor'] as const
export const PORTS = ['independent','shared'] as const
export const PROTECT = ['none','secded','residue'] as const
export const SKIPS = ['none','gate','compact'] as const
export type Chip = {
  name: string; rows: number; cols: number; flow: typeof FLOWS[number]; write: number
  ii: number; freq: number; dual: boolean; extra: number
  cell: typeof CELLS[number]; mac: typeof MACS[number]; tree: typeof TREES[number]
  latency: number; stages: number; psPort: typeof PORTS[number]
  ps: number; input: number; output: number; osWindow: number
  skip: typeof SKIPS[number]; protection: typeof PROTECT[number]; repair: number; memory: number
  costs: Costs
}
export type Costs = {
  bitArea: number; laneArea: number; treeArea: number; fixedArea: number
  mac: number; weight: number; activation: number; psum: number; writeback: number
  link: number; idle: number; clock: number
}
export type Config = {shape: Shape; a: Chip; b: Chip}
export const DEFAULT_COSTS: Costs = {
  bitArea: 0.12, laneArea: 1.8, treeArea: 0.52, fixedArea: 1200,
  mac: 0.10, weight: 1.5, activation: 0.5, psum: 0.55, writeback: 0.55, link: 0.2, idle: 0.1, clock: 3
}
export const baseShape: Shape = {kind:'GEMM',m:5,k:128,n:32,groups:1,bits:8,acc:0,
  h:14,w:14,cin:32,cout:64,kernel:3,stride:1,pad:1,zero:0}
const common: Chip = {
  name:'加宽写口',rows:16,cols:16,flow:'WS',write:16,ii:8,freq:500,dual:true,extra:0,
  cell:'6T',mac:'serial', tree:'binary',latency:0,stages:0,psPort:'independent',
  ps:0,input:0,output:0,osWindow:1,skip:'none',protection:'none',repair:0,memory:0,
  costs:{...DEFAULT_COSTS}
}
export function initial(): Config {
  return {shape:{...baseShape}, a:structuredClone(common),
    b:{...structuredClone(common),name:'缩短 II',mac:'slice2',ii:4,write:8,freq:410}}
}
export const PRESETS = [
  'INT8 · 写口与计算', '原库 · 单槽与双缓冲', 'PSUM · 驻留策略', '卷积 · 端口冲突',
  'Depthwise · 尾块', 'QKᵀ · 分块注意力','AV · 稀疏调度','INT16 · 结果保护'
]
export function preset(i: number): Config {
  const c = initial(), {shape:s,a,b} = c
  if (i===0) return c
  Object.assign(b,structuredClone(a))
  a.write=b.write=8
  switch (i) {
    case 1: s.m=8; a.name='单槽'; a.dual=false; b.name='双缓冲'; break
    case 2:
      Object.assign(s,{m:12,k:256,n:64})
      Object.assign(a,{name:'权重驻留',ps:8,output:16})
      Object.assign(b,{name:'输出驻留',ps:8,flow:'OS',osWindow:4,output:16})
      break
    case 3:
      Object.assign(s,{kind:'Conv2D',h:2,w:2})
      Object.assign(a,{name:'共享端口',ps:8,input:8,output:16,psPort:'shared',mac:'slice2',ii:4})
      Object.assign(b,{name:'独立端口',ps:8,input:8,output:16,cell:'8T',mac:'slice2',ii:4})
      break
    case 4:
      s.kind='Depthwise'
      a.name='宽阵列'
      Object.assign(b,{name:'窄阵列',rows:8,cols:4,mac:'slice2',ii:4})
      break
    case 5:
      Object.assign(s,{kind:'QKᵀ',m:31,k:64,n:129,groups:4})
      Object.assign(a,{name:'窄列',cols:16,ps:32})
      Object.assign(b,{name:'宽列',cols:64,ps:32})
      break
    case 6:
      Object.assign(s,{kind:'AV',m:64,k:128,n:64,groups:4,zero:50})
      Object.assign(a,{name:'零门控',skip:'gate'})
      Object.assign(b,{name:'零压紧',skip:'compact'})
      break
    case 7:
      Object.assign(s,{bits:16,m:8,k:128})
      Object.assign(a,{name:'无保护',ii:16})
      Object.assign(b,{name:'SECDED',ii:16,protection:'secded'})
      break
    default: return initial()
  }
  return c
}
export function setPrecision(c:Config,bits:Bits): Config {
  const next=structuredClone(c)
  next.shape.bits=bits
  for(const side of SLOTS) next[side].ii=cyclesPerVector(next[side].mac,bits,next[side].ii)
  return next
}
export function cyclesPerVector(mac:Chip['mac'],bits:Bits,custom:number){
  return mac==='custom'?custom: Math.ceil(bits/({serial:1,slice2:2,slice4:4,parallel:bits}[mac]))
}
export function geometry(s:Shape) {
  let {m,k,n,groups}=s
  const conv=s.kind==='Conv2D'||s.kind==='Depthwise'
  let oh=0,ow=0
  if(conv){
    oh=Math.floor((s.h+2*s.pad-s.kernel)/s.stride)+1
    ow=Math.floor((s.w+2*s.pad-s.kernel)/s.stride)+1
    if(oh<=0||ow<=0) throw new Error('卷积核超出补零后的输入尺寸')
    m=oh*ow
    k=s.kernel*s.kernel*(s.kind==='Conv2D'?s.cin:1)
    n=s.kind==='Conv2D'?s.cout:1
    if(s.kind==='Depthwise') groups*=s.cin
  }
  const macs=m*k*n*groups
  if(!Number.isSafeInteger(macs)||macs>1e12) throw new Error('任务超过 10¹² MAC，请分层或减少独立组数')
  const minimum=2*s.bits+Math.floor(Math.log2(k))
  const acc=s.acc||Math.max(32,Math.ceil(minimum/8)*8)
  return {m,k,n,groups,macs,conv,oh,ow,minimum,acc}
}
export type Geometry = ReturnType<typeof geometry>
export function numeric(value:unknown,lo:number,hi:number,key:string,frac=false):number {
  if(typeof value!=='number'||!Number.isFinite(value)||(!frac&&!Number.isInteger(value))||value<lo||value>hi)
    throw new Error(`${key} 应为 ${lo}–${hi} 之间的${frac?'数值':'整数'}`)
  return value
}
export function choice<T extends string|number>(v:unknown,values:readonly T[],key:string):T {
  if(!values.includes(v as T)) throw new Error(`${key} 的选项无效`)
  return v as T
}
export function record(v:unknown): Record<string,unknown>{
  if(!v||typeof v!=='object'||Array.isArray(v))throw new Error('数据结构不完整')
  return v as Record<string,unknown>
}
export function label(v:unknown,max=200,key='名称'):string{
  if(typeof v!=='string'||v.length>max||v.includes('\0'))throw new Error(`${key} 必须为最多 ${max} 个字符的文本`)
  return v
}
// Whitelist every imported field. No arbitrary keys from an input file enter application state.
export function parseConfig(v:unknown):Config {
  const obj=record(v),s=record(obj.shape)
  const dim=(key:string,max=65536,min=1)=>numeric(s[key],min,max,key)
  const shape:Shape={
    kind:choice(s.kind,KINDS,'工作负载'),bits:choice(s.bits,BITS,'数据位宽'),acc:choice(s.acc,[0,16,24,32,40,48,64] as const,'累加位宽'),
    m:dim('m'),k:dim('k'),n:dim('n'),groups:dim('groups'),zero:dim('zero',100,0),
    h:dim('h',4096),w:dim('w',4096),cin:dim('cin',4096),cout:dim('cout',4096),
    kernel:dim('kernel',31),stride:dim('stride',32),pad:dim('pad',31,0)
  }
  const chip=(side:Slot):Chip=>{
    const p=record(obj[side])
    const n=(key:string,max=4096,min=0)=>numeric(p[key],min,max,key)
    const values=record(p.costs),costs={...DEFAULT_COSTS}
    for(const key of Object.keys(costs) as (keyof Costs)[])costs[key]=numeric(values[key],0,1e8,key,true)
    if(typeof p.dual!=='boolean')throw new Error('双缓冲设置无效')
    const mac=choice(p.mac,MACS,'乘法器'),ii=n('ii',256,1)
    if(cyclesPerVector(mac,shape.bits,ii)!==ii)throw new Error('II 与乘法器设置不一致，请改用自定义模式')
    const freq=numeric(p.freq,0.001,100000,'频率',true)
    if(Math.abs(freq*1000-Math.round(freq*1000))>1e-6) throw new Error('频率最多支持三位小数 MHz')
    return {
      name:label(p.name,24),rows:choice(p.rows,GEOMETRY,'行数'),cols:choice(p.cols,GEOMETRY,'列数'),
      flow:choice(p.flow,FLOWS,'数据流'),write:n('write',4096,1),ii,freq,dual:p.dual,extra:n('extra',1e9),
      cell:choice(p.cell,CELLS,'位单元'),mac,tree:choice(p.tree,TREES,'加法树'),latency:n('latency'),stages:n('stages',64),
      psPort:choice(p.psPort,PORTS,'端口'),ps:n('ps'),input:n('input'),output:n('output'),osWindow:n('osWindow',65536,1),
      skip:choice(p.skip,SKIPS,'零处理'),protection:choice(p.protection,PROTECT,'保护'),repair:n('repair',1e9),
      memory:n('memory',1e9),costs
    }
  }
  return {shape,a:chip('a'),b:chip('b')}
}
