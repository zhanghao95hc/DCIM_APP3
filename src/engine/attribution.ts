import type {Plan} from './timing.ts'
import {inspect} from './timing.ts'

export function cycleAt(t:number,plan:Plan){
  const raw=t*plan.p.freq/1000
  const tol=Math.max(1e-8,Math.abs(raw)*Number.EPSILON*4)
  return Math.min(plan.summary.cycles,Math.max(0,Math.floor(raw+tol)))
}
export function attribution(p:Plan,cycle:number){
  const {tile:b,event,writing,next,vec,phase}=inspect(p,cycle)
  const z=b.ready,r=p.summary
  const info=(owner:string,request:string,until:number,reason:string,delayed=false)=>({
    event,owner,request,until,remaining:Math.max(0,until-cycle),reason,delayed
  })
  const name='块 '+(b.id+1)
  const slot=writing?'权重写口 → 槽 '+writing.bank+' · 块 '+(writing.id+1):'写口空闲'
  const readDone=z+b.read,feedDone=z+b.index+b.feed
  if(event==='任务结束')return info('空闲','无',r.cycles,'全部结果已完成')
  if(event==='额外等待')return info('外部约束','任务结束',r.cycles,'只知道总净等待，模型将它放在末尾，真实位置需波形确认。',true)
  if(event==='保护恢复')return info('保护路径','释放输出',r.activeCycles+r.time.repair,'任务级恢复代价。',true)
  if(event==='等待权重'){
    const w=writing||next||b
    return info(slot,'块 '+(w.id+1)+' 进入计算',w.writeEnd,cycle<r.load?'冷启动，等待第一块权重就绪。':'计算部分已排空，下一块权重仍在写入。',true)
  }
  if(event==='PSUM 写口冲突'){
    return info(slot,name+' 写回 '+b.wBytes+' B 部分和',z+b.postStart,'共享写口的权重突发不可抢占，必须等到它完成。',true)
  }
  if(event==='读取 PSUM')return info('PSUM 读口 · '+b.rBytes+' B',name+' 首向量',readDone,
    readDone>=feedDone?'部分和读取决定发出时刻。':'还需等待输入路径，不应将两段时间相加。',true)
  if(event==='扫描零索引')return info('压紧控制器',name+' 非零向量列表',z+b.index,'每拍检查 16 个向量标志。',true)
  if(event==='输入预取')return info('输入口 · '+p.p.input+' B/拍',name+' 首向量',z+b.issue,'启动前需要输入向量和部分和都准备好。',true)
  if(event==='等待输入')return info('输入口 · '+p.p.input+' B/拍',name+' 发出向量 '+(vec+2),cycle+b.step-phase,
    '单向量传输时间大于 II，当前停顿为供数间隔超过计算间隔的部分。',true)
  if(event==='写回 PSUM')return info('部分和写口',name+' 完成 '+b.wBytes+' B 写回',z+b.end,
    p.p.psPort==='shared'?'写口由部分和占用，释放后可交给权重。':'独立端口，允许同时预取权重。')
  if(event==='输出结果')return info('输出口',name+' 输出 '+b.yBytes+' B',z+b.end,'完整 K 归约结束，按有效列和累加位宽写回。')
  if(event==='流水排空')return info('归约与保护流水',name+' 最后一项结果',z+b.done,'最后向量已发出，等待尾部流水完成。')
  return info(name+' · 槽 '+b.bank+' 计算','向量 '+(vec+1)+' / '+b.issued,cycle+Math.min(p.p.ii-phase,b.done-(cycle-z)),slot)
}
export function bankState(plan:Plan,cycle:number,bank:number){
  const info=inspect(plan,cycle)
  if(info.writing?.bank===bank){
    const t=info.writing
    return {state:'writing',tile:t.id,filled:(cycle-t.writeStart)/plan.summary.load}
  }
  for(const b of [info.tile,info.next]){
    if(!b||b.bank!==bank)continue
    if(cycle>=b.writeEnd&&cycle<b.ready+b.done)
      return {state:cycle<b.ready+b.issue?'ready':'using',tile:b.id,filled:1}
  }
  return {state:'empty',tile:-1,filled:0}
}
