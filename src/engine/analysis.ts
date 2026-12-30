import {fmt,other,timeLabel} from '../util.ts'
import {geometry} from './config.ts'
import type {Config,Slot} from './config.ts'
import {simulate} from './timing.ts'
import type {Plan,Simulation,Verdict} from './timing.ts'

export type Scenario='original'|'edge'|'flip'
export function challenge(c:Config,sim:Simulation) {
  const {delta:d,issues}=sim
  const edge=d.winner||'a',flip=d.winner||'b'
  const amount=d.winner?d.budget:1,loss=d.winner?d.loss:1
  const disabled=issues.length>0
  function add(side:Slot,n:number){
    if(disabled||!Number.isSafeInteger(n)||n<1||c[side].extra+n>1e9)return null
    return {...c,[side]:{...c[side],extra:c[side].extra+n}}
  }
  return {edge:add(edge,amount),flip:add(flip,loss),edgeLabel:edge.toUpperCase()+' +'+fmt(amount)+' 拍',
    flipLabel:flip.toUpperCase()+' +'+fmt(loss)+' 拍',original:c}
}
export function targetText(d:Verdict) {
  const key=d.winner||'b'
  return key.toUpperCase()+' 持平频率 '+fmt(key==='b'?d.bMHz:d.aMHz,3)+' MHz'
}
export const latencyKeys={
  loadWait:'权重未覆盖',prefill:'输入 / PSUM 预取',body:'向量启动间隔',pipe:'末向量与排空',
  starved:'供数停顿',conflict:'PSUM 写口冲突',psumWrite:'部分和写回',drain:'输出传输',extra:'额外等待',repair:'保护恢复'
}
export const ioKeys={
  weights:'物理权重写入',activations:'有效输入',psumRead:'PSUM 读',psumWrite:'PSUM 写',output:'结果输出',metadata:'稀疏索引'
}
export const energyKeys={mac:'有效 MAC',weights:'权重装载',activations:'输入与索引',psum:'PSUM',output:'输出',link:'互连',clock:'时钟与控制',leak:'静态'}
export const areaKeys={cell:'存储',multiplier:'乘法器',tree:'归约树',register:'寄存器',periphery:'外围与保护'}
export function headline(sim:Simulation) {
  if(sim.issues.length)return '条件未满足'
  return sim.delta.winner?sim.delta.winner.toUpperCase()+' 领先 '+timeLabel(sim.delta.gap):'两方案持平'
}
export function propose(sim:Simulation){
  const d=sim.delta,w=d.winner||'b',p=sim[w].p,r=sim[w].summary,W=w.toUpperCase()
  if(sim.issues.length)return {text:'先修正累加精度或存储预算，再比较同一任务的可行方案。',axis:'m' as const,side:w}
  if(!d.winner)return {text:'两方案耗时相同。优先复核两个频率能否在同一工况实现，再对比能量和面积。',axis:'freq' as const,side:w}
  if(r.time.conflict)return {text:`${W} 的 PSUM 写回被权重突发阻塞 ${fmt(r.time.conflict)} 拍。验证两端口仲裁，比较独立写口的增益。`,axis:'ps' as const,side:w}
  if(r.occupancy<0.65)return {text:`${W} 的有效阵列利用率仅 ${fmt(r.occupancy*100,1)}%。检查 K 与 N 的尾块浪费，再决定是否扩大阵列。`,axis:'n' as const,side:w}
  if(d.percent<=3&&p.flow==='WS'&&!p.ps&&r.kt>1)return {text:`优先核对 ${W} 的 PSUM 端口。模型假设部分和读写不阻塞，净增 ${fmt(d.loss)} 拍就会失去优势。`,axis:'m' as const,side:w}
  if(r.time.loadWait>r.cycles*.3)return {text:`${W} 仍有 ${fmt(r.time.loadWait)} 拍权重装载未被覆盖。扫描每块复用数，验证短任务的冷启动成本。`,axis:'m' as const,side:w}
  if(r.time.starved||r.time.drain>r.cycles*.2)return {text:`核对 ${W} 的输入和写回带宽。供数和输出合计占用 ${fmt(r.time.starved+r.time.drain)} 拍，检查上下游的连续回压。`,axis:'m' as const,side:w}
  if(p.flow==='OS'&&r.mt>1)return {text:`${W} 在 M 方向分 ${fmt(r.mt)} 个驻留窗口。扩大窗口可以减少重载，同时会增加累加状态容量。`,axis:'osWindow' as const,side:w}
  return {text:`先在相同工况核对 ${W} 能否超过 ${fmt(w==='a'?d.aMHz:d.bMHz,3)} MHz，再采集两侧的整任务拍数。`,axis:'freq' as const,side:w}
}
export type Pair={a:number;b:number}
export const axes={
  m:'M · 复用数',k:'K · 归约长',n:'N · 输出列',freq:'频率 MHz',ii:'启动间隔 II',write:'写口 B/拍',
  ps:'PSUM B/拍',input:'输入 B/拍',output:'输出 B/拍',extra:'额外等待',osWindow:'OS 窗口',zero:'全零向量 %',
  memory:'存储预算 B'
}
export type Axis=keyof typeof axes
export const commonAxis=(a:Axis)=>a==='m'||a==='k'||a==='n'||a==='zero'
export type Scan={axis:Axis;side:Slot;lo:number;hi:number;step:number}
export const defaultScan: Scan={axis:'m',side:'b',lo:1,hi:12,step:1}
export function generateScan(axis:Axis,c:Config,side:Slot):Scan{
  const max=axisBounds(axis)[1]
  const value=commonAxis(axis)?geometryValue(axis,c):c[side][axis as Exclude<Axis,'m'|'k'|'n'|'zero'>]
  if(axis==='memory'&&!value){
    const needed=simulate(c)[side].summary.memory
    return {axis,side,lo:Math.max(1,Math.floor(needed*.5)),hi:Math.min(max,Math.max(20,Math.ceil(needed*1.5))),step:Math.max(1,Math.ceil(needed/32))}
  }
  if(axis==='m'&&value<10)return {...defaultScan,side}
  if(axis==='zero')return {axis,side,lo:0,hi:100,step:5}
  if(axis==='ps'&&!value)return {axis,side,lo:1,hi:64,step:1}
  if(axis==='extra')return {axis,side,lo:0,hi:Math.min(max,Math.max(16,value*2)),step:Math.max(1,Math.ceil(value/20))}
  return {axis,side,lo:Math.min(max-1,Math.max(1,Math.floor(value/2))),hi:Math.min(max,Math.max(12,Math.ceil(value*1.6))),step:Math.max(1,Math.ceil(value/24))}
}
function geometryValue(axis:Axis,c:Config){
  if(axis==='zero')return c.shape.zero
  const g=geometry(c.shape)
  return g[axis as 'm'|'k'|'n']
}
export function axisBounds(axis:Axis):[number,number]{
  switch(axis){
    case 'zero':return [0,100]
    case 'freq':return [1,100000]
    case 'ii':return [1,256]
    case 'write':case 'ps':case 'input':case 'output':return [1,4096]
    case 'extra':return [0,1e9]
    case 'memory':return [1,1e9]
    default:return [1,65536]
  }
}
export function atScan(c:Config,{axis,side}:Scan,x:number):Config{
  if(axis==='zero')return {...c,shape:{...c.shape,zero:x}}
  if(axis==='m'||axis==='k'||axis==='n'){
    const g=geometry(c.shape),{m,n,k,groups}=g
    if(g.conv&&Math.max(m,n,k,groups)>65536)
      throw new Error('映射后维度超过 65,536，请缩小卷积任务后再扫描矩阵维度')
    return {...c,shape:{...c.shape,...(g.conv?{kind:'GEMM',m,n,k,groups}:{}),[axis]:x}}
  }
  return {...c,[side]:{...c[side],[axis]:x,...(axis==='ii'?{mac:'custom'}:{})}}
}
export type Point={
  x:number; a:number;b:number; at:number;bt:number; gap:number;win:Slot|null; issues:string[]; verdict:string
}
export function point(x:number,s:Simulation):Point{
  const {a,b,issues,delta:d}=s
  return {x,a:a.summary.cycles,b:b.summary.cycles,at:d.ta,bt:d.tb,gap:d.gap,
    win:issues.length?null:d.winner,issues,verdict:issues.length?'不满足':d.winner?d.winner.toUpperCase():'持平'}
}
export function sweep(c:Config,scan:Scan){
  const {axis,side,lo,hi,step}=scan,[min,max]=axisBounds(axis)
  if(lo<min||hi>max||lo>hi||step<1||![lo,hi,step].every(Number.isSafeInteger))throw new Error(`范围需为 ${min}–${max} 内的递增整数区间，步长至少为 1`)
  if(Math.floor((hi-lo)/step)+1>2000)throw new Error('单次最多 2,000 个取样点，请增大步长')
  if(axis==='ps'&&c[side].flow==='OS')throw new Error('OS 使用本地累加，不占用外部 PSUM 端口。请选择 WS 或扫描 OS 窗口')
  if(axis==='osWindow'&&c[side].flow!=='OS')throw new Error('仅 OS 使用驻留窗口。请改为 OS 或选择其他扫描变量')
  const points:Point[]=[],changes:{before:number;after:number}[]=[]
  let previous=-1
  for(let x=lo;x<=hi;x+=step){
    const p=point(x,simulate(atScan(c,scan,x)))
    points.push(p)
    if(p.issues.length){previous=-1;continue}
    if(!p.win)continue
    if(previous>=0&&points[previous].win!==p.win)changes.push({before:previous,after:points.length-1})
    previous=points.length-1
  }
  return {points,changes}
}
export const baseRecommendation=(c:Config,sim:Simulation)=>{
  const {axis,side}=propose(sim)
  return generateScan(axis,c,side)
}
export function explainBalance(plan:Plan) {
  const r=plan.summary,t=plan.tileAt(0)
  const overlap=t.nextLoad+r.load<=t.end&&plan.p.dual
  return !plan.p.dual?'单槽，计算后换权重':r.count===1?'单块，无下次装载':
    overlap?'首块可覆盖下次权重装载':'首块无法完全覆盖下次装载'
}
export function reverseLabel(d:Verdict){
  return d.winner?`${d.winner.toUpperCase()} 再等 ${fmt(d.loss)} 拍，${other(d.winner).toUpperCase()} 反超`:'任一方案多等 1 拍即落后'
}
