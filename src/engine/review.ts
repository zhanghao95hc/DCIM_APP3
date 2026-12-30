import {geometry,SLOTS} from './config.ts'
import type {Chip,Config,Slot} from './config.ts'
import type {Note,Evidence,Reading,Binding} from '../io/evidence.ts'
import {readingText} from '../io/evidence.ts'
import {sameTiming,asReading,withConfig} from './workspace.ts'
import type {Draft,Saved,Workspace,RequiredReading} from './workspace.ts'
import {simulate,compareClocks} from './timing.ts'
import {fmt,eq,timeLabel} from '../util.ts'

function design(p:Chip){
  return [p.rows,p.cols,p.flow,p.write,p.ii,p.dual,p.cell,p.mac,p.tree,p.latency,p.stages,p.psPort,p.ps,p.input,p.output,p.osWindow,p.skip,p.protection]
}
function activeShape(c:Config,across:boolean){
  const s=c.shape,g=geometry(s)
  return across?[s.bits,g.acc]:[s.kind,g.m,g.k,g.n,g.groups,s.bits,g.acc,s.zero,...(g.conv?[s.h,s.w,s.cin,s.cout,s.kernel,s.stride,s.pad]:[])]
}
function relevant(n:Pick<Note,'kind'|'values'>):readonly Slot[]{
  if(n.kind==='pair'||n.kind==='cell')return SLOTS
  return n.values.af||n.values.ac?['a']:['b']
}
export function matches(d:Draft,e:Pick<Evidence,'kind'|'binding'|'values'>){
  const b=e.binding
  if(!b||b.condition.trim()!==d.condition.trim()||e.kind==='cell')return false
  const broad=b.across&&e.kind==='sta'
  try{
    if(!eq(activeShape(b.config,broad),activeShape(d.config,broad)))return false
  }catch{return false}
  for(const slot of relevant(e)){
    if(!eq(design(b.config[slot]),design(d.config[slot])))return false
  }
  return true
}
export function bindingFor(d:Draft,condition:string,across=false):Binding{
  return {config:structuredClone(d.config),condition:condition.trim(),across}
}
export function winner(r:Reading){
  const {ac,af,bc,bf}=r
  if(!ac||!af||!bc||!bf)return 'unknown'
  return compareClocks(ac,af,bc,bf).winner||'tie'
}
export function decision(original:RequiredReading,issues:string[],n:Note){
  const r=n.values
  let next:Reading
  // Never silently stitch two unrelated measurements or infer a missing CSV clock.
  if(n.kind==='pair')next=r
  else next={ac:r.ac??original.ac,bc:r.bc??original.bc,af:r.af??original.af,bf:r.bf??original.bf}
  const before=issues.length?'约束未满足':readingText(original)
  const after=issues.length?'约束未满足':readingText(next)
  const flipped=winner(original)!==winner(next)&&!issues.length&&winner(next)!=='unknown'
  const unchanged=sameTiming(original,next)
  const state=issues.length?'约束未满足':winner(next)==='unknown'?'证据不足':flipped?'结论改变':unchanged?'原值吻合':'方向保持'
  const held=([['ac','A 拍数'],['af','A 频率'],['bc','B 拍数'],['bf','B 频率']] as const).filter(([k])=>n.kind!=='pair'&&r[k]==null).map(([,name])=>name)
  return {before,after,state,flipped,unchanged,next,held}
}
export type Review=ReturnType<typeof reviews>[number]
export function reviews(w:Workspace){
  const seen=new Set(w.seen)
  const results=[]
  for(const e of w.evidence){
    if(!e.binding||e.kind==='cell')continue
    for(const s of w.saved){
      if(e.binding.experiment&&s.id!==e.binding.experiment)continue
      if(s.date>e.date||s.draft.sources.includes(e.id)||!matches(s.draft,e))continue
      const id=s.id+':'+e.id
      results.push({s,e,id,seen:seen.has(id),...decision(s.original,s.issues,e)})
    }
  }
  return results.sort((a,b)=>Number(a.seen)-Number(b.seen)||Number(b.flipped)-Number(a.flipped)||b.e.date-a.e.date)
}
export function fitReading(d:Draft,e:Evidence){
  if(!matches(d,e))throw new Error('记录未关联当前工况或对应实现')
  const {config:c}=d,original=asReading(c)
  const sim=simulate(c)
  const result=decision(original,sim.issues,e)
  if(sim.issues.length)throw new Error('请先修正设计约束')
  if(winner(result.next)==='unknown')throw new Error('缺少计数或配对时钟，不能应用')
  const changed=structuredClone(c)
  const origins={...d.origins},changes:string[]=[]
  for(const k of SLOTS){
    const cycles=k==='a'?e.values.ac:e.values.bc,freq=k==='a'?e.values.af:e.values.bf
    const p=changed[k],title=k.toUpperCase()
    if(cycles!=null){
      const diff=cycles-sim[k].summary.cycles
      if(p.extra+diff<0||p.extra+diff>1e9)throw new Error(title+' 的计数无法用非负额外等待表示，保留证据对照，请检查模型起止或流水参数')
      if(diff!==0)changes.push(title+' 额外等待 '+fmt(p.extra)+' → '+fmt(p.extra+diff)+' 拍')
      p.extra+=diff
    }
    if(freq!=null){
      if(freq!==p.freq)changes.push(title+' 时钟 '+fmt(p.freq,3)+' → '+fmt(freq,3)+' MHz')
      p.freq=freq;origins[k]=e.file+' · '+e.sha.slice(0,10)+' · '+e.kind
    }
  }
  const updated=asReading(changed)
  if(!sameTiming(updated,result.next))throw new Error('未能用模型复现该记录')
  const sources=[...new Set([...d.sources,e.id])]
  if(sources.length>80)throw new Error('单一实验来源上限为 80 条')
  return {changes,draft:{...withConfig(d,changed),sources,origins}}
}
export function snapshotDelta(s:Saved,current:Draft){
  const source=s.draft
  const rows:string[][]=[]
  const view=(x:unknown)=>typeof x==='boolean'?x?'开启':'关闭':String(x??'—')
  const add=(k:string,x:unknown,y:unknown)=>{if(!eq(x,y))rows.push([k,view(x),view(y)])}
  const names:Record<string,string>={
    bits:'精度',acc:'累加位宽',kind:'算子',zero:'全零向量 %',groups:'组数',name:'名称',flow:'数据流',freq:'频率 MHz',write:'写口 B/拍',ii:'II',
    rows:'阵列行',cols:'阵列列',dual:'双缓冲',extra:'额外等待',cell:'存储单元',mac:'乘法器',tree:'加法树',latency:'首向量延迟',
    stages:'流水排空',psPort:'PSUM 端口',ps:'PSUM 带宽',input:'输入带宽',output:'输出带宽',osWindow:'驻留窗口',skip:'全零处理',
    protection:'保护',repair:'保护恢复',memory:'存储预算'
  }
  add('工况',source.condition,current.condition)
  for(const part of ['shape','a','b'] as const){
    const a=source.config[part],b=current.config[part],prefix=part==='shape'?'':part.toUpperCase()+' · '
    for(const [k,v] of Object.entries(a)){
      if(k==='costs'&&'costs' in b){for(const [cost,value] of Object.entries(v))add(prefix+'系数 '+cost,value,b.costs[cost as keyof typeof b.costs])}
      else add(prefix+(names[k]||k.toUpperCase()),v,b[k as keyof typeof b])
    }
  }
  for(const k of ['scan','study','bench','batchText','pins','sources'] as const){
    const titles={scan:'扫描区间',study:'候选与约束',bench:'数值实验',batchText:'批量负载',pins:'文献',sources:'数据来源'}
    if(!eq(source[k],current[k]))rows.push([titles[k],'已保存','有修改'])
  }
  return rows
}
// Independent clock and wait intervals. Monotonicity reduces box extrema to two corners.
export function stress(r:RequiredReading,percent:number,wait:number){
  const f=percent/100
  const extremes=(cycles:number,mhz:number)=>({min:cycles*1000/(mhz*(1+f)),max:(cycles+wait)*1000/(mhz*(1-f))})
  const a=extremes(r.ac,r.af),b=extremes(r.bc,r.bf)
  const tol=Math.max(a.max,b.max)*1e-14
  const text=a.max<b.min-tol?'A 始终领先':b.max<a.min-tol?'B 始终领先':
    Math.abs(a.max-b.min)<=tol||Math.abs(b.max-a.min)<=tol?'边界可以持平':'区间内可能反转'
  return {a,b,text,aText:timeLabel(a.min)+' – '+timeLabel(a.max),bText:timeLabel(b.min)+' – '+timeLabel(b.max)}
}
