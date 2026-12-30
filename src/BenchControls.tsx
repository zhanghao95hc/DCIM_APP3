import {RotateCw,SlidersHorizontal,X} from 'lucide-react'
import type {Bench} from './engine/bench.ts'
import {initialBench} from './engine/bench.ts'
import {BITS} from './engine/config.ts'
import {Field,IconButton,NumberBox,Segments,Select,Toggle} from './ui.tsx'
import type {Simulation} from './engine/timing.ts'
import {vector} from './engine/integer.ts'

export const numTabs=[['int','整数位片'],['mapping','映射核对'],['float','浮点对齐'],['fault','故障注入']] as const
export type NumericTab=typeof numTabs[number][0]
export type NumericProps={
  value:Bench;set:(v:Bench)=>void;tab:NumericTab;setTab:(t:NumericTab)=>void;sim:Simulation;openLab:()=>void
}
export function BenchControls({value:b,set,tab,sim,openLab,close,mobile}:NumericProps&{close:()=>void;mobile:boolean}){
  const integer=tab==='int',fp=tab==='float',fault=tab==='fault'
  const i=b.int,f=b.fp,h=b.fault
  const intChange=(p:Partial<typeof i>)=>set({...b,int:{...i,...p}})
  const floatChange=(p:Partial<typeof f>)=>set({...b,fp:{...f,...p}})
  const faultChange=(p:Partial<typeof h>)=>set({...b,fault:{...h,...p}})
  const reset=()=>{
    if(fp)set({...b,fp:initialBench.fp,fx:initialBench.fx,fw:initialBench.fw})
    else if(tab==='mapping')set({...b,seed:initialBench.seed})
    else set({...b,a:initialBench.a,b:initialBench.b,int:initialBench.int,fault:initialBench.fault})
  }
  let len=0
  try{len=vector(b.a).length}catch{/* displayed with result */}
  const width=h.target==='psum'?Math.max(32,2*i.bits+Math.floor(Math.log2(len||1))):i.bits
  return <aside className="inspector bench" aria-label="数值参数">
    <div className="side-top"><h2><SlidersHorizontal size={21}/>数值参数</h2><div className="actions">
      <button className="ghost" onClick={reset}><RotateCw size={17}/>重置</button>
      {mobile&&<IconButton label="收起参数" onClick={close}><X/></IconButton>}</div></div>
    {tab==='mapping'?<div className="block">
      <b>宏实验室 · 当前任务</b>
      <p>{sim.a.s.kind} · INT{sim.a.s.bits}</p>
      <p>M {sim.a.summary.g.m}　K {sim.a.summary.g.k}　N {sim.a.summary.g.n}</p>
      <p className="hint">使用实验室的实际阵列、位宽、分块顺序和零向量位置。全量或抽检输出与标量参考对照。</p>
      <button onClick={openLab}>修改宏参数</button>
    </div>:<>
      {(integer||fault)&&<div className="formrow"><span>位宽</span>
        <Segments label="点积位宽" items={BITS.map(n=>[n,'INT'+n] as const)} value={i.bits}
          onChange={bits=>set({...b,int:{...i,bits,slice:Math.min(i.slice,bits) as typeof i.slice},fault:{...h,bit:Math.min(h.bit,bits-1),second:-1}})}/></div>}
      {fp&&<Field title="输入与权重格式"><Select<typeof f.format> label="浮点格式" items={['FP16','BF16','E4M3FN','E5M2']} value={f.format} onChange={format=>floatChange({format})}/></Field>}
      <Field title="输入向量 X"><textarea aria-label="输入向量 X" spellCheck={false} rows={3} maxLength={80000} className="mono" value={fp?b.fx:b.a}
        onChange={e=>set({...b,[fp?'fx':'a']:e.target.value})}/></Field>
      <Field title="权重向量 W"><textarea aria-label="权重向量 W" spellCheck={false} rows={3} maxLength={80000} className="mono" value={fp?b.fw:b.b}
        onChange={e=>set({...b,[fp?'fw':'b']:e.target.value})}/></Field>
      <div className="hint">空格或逗号分隔，最多 4,096 对。{fault?'故障实验固定按有符号整数解释。':''}</div>
    </>}
    {integer&&<>
      <div className="actions"><Toggle label="X 有符号" checked={i.signedA} onChange={signedA=>intChange({signedA})}>X 有符号</Toggle>
        <Toggle label="W 有符号" checked={i.signedB} onChange={signedB=>intChange({signedB})}>W 有符号</Toggle></div>
      <div className="cols2">
        <Field title="每拍位数"><Select<typeof i.slice> label="每拍位数" items={([1,2,4,8,16] as const).filter(n=>n<=i.bits)} value={i.slice} onChange={slice=>intChange({slice})}/></Field>
        <Field title="输入顺序"><Select<typeof i.order> label="输入顺序" items={[[ 'msb','高位先'],['lsb','低位先']]} value={i.order} onChange={order=>intChange({order})}/></Field>
        <Field title="累加位宽 · 0 自动"><NumberBox label="点积累加位宽" value={i.acc} max={64} onChange={acc=>intChange({acc})}/></Field>
        <Field title="溢出处理"><Select<typeof i.overflow> label="溢出处理" items={[[ 'wrap','回绕'],['saturate','饱和']]} value={i.overflow} onChange={overflow=>intChange({overflow})}/></Field>
        <Field title="输出右移"><NumberBox label="右移位数" value={i.shift} max={32} onChange={shift=>intChange({shift})}/></Field>
        <Field title="右移舍入"><Select<typeof i.round> label="右移舍入" value={i.round} items={[[ 'even','最近偶数'],['zero','向零截断'],['floor','向下取整']]} onChange={round=>intChange({round})}/></Field>
      </div></>}
    {fp&&<>
      <Field title="对齐路径"><Select<typeof f.align> label="对齐路径" value={f.align} items={[[ 'pre','先对齐操作数'],['post','先乘再对齐'],['block','分组乘后对齐']]} onChange={align=>floatChange({align})}/></Field>
      <div className="cols2">
        <Field title="有效位含首位"><NumberBox label="对齐有效位" value={f.keep} min={1} max={32} onChange={keep=>floatChange({keep})}/></Field>
        <Field title="分组长度"><NumberBox label="分组长度" value={f.group} disabled={f.align!=='block'} min={1} max={4096} onChange={group=>floatChange({group})}/></Field>
        <Field title="旁路阈值 · 0 关闭"><NumberBox label="异常旁路阈值" value={f.outlier} max={256} onChange={outlier=>floatChange({outlier})}/></Field>
        <Field title="对齐舍入"><Select<typeof f.round> label="对齐舍入" value={f.round} items={[[ 'even','最近偶数'],['trunc','向零截断']]} onChange={round=>floatChange({round})}/></Field>
      </div>
    </>}
    {fault&&<>
      <Field title="注入位置"><Select<typeof h.target> label="注入位置" value={h.target} items={[[ 'weight','存储数据位'],['psum','最终部分和'],['address','读到相邻权重'],['common','数据与校验共同错误']]} onChange={target=>faultChange({target,bit:Math.min(i.bits-1,h.bit),second:-1})}/></Field>
      <div className="cols2">
        <Field title="权重下标 · 从 0"><NumberBox label="权重下标" value={h.index} disabled={h.target==='psum'} max={Math.max(0,len-1)} onChange={index=>faultChange({index})}/></Field>
        <Field title="翻转位 · 从 0"><NumberBox label="翻转位" value={h.bit} disabled={h.target==='address'} max={width-1} onChange={bit=>faultChange({bit})}/></Field>
        <Field title="第二位 · -1 关闭"><NumberBox label="第二翻转位" value={h.second} disabled={h.target==='address'} min={-1} max={width-1} onChange={second=>faultChange({second})}/></Field>
        <Field title="残数模数"><Select<typeof h.mod> label="残数模数" items={[3,5,7,11,13,15,31]} value={h.mod} onChange={mod=>faultChange({mod})}/></Field>
      </div>
    </>}
    {!fault&&<>
      <hr/>
      <Field title="随机种子"><NumberBox label="随机种子" value={b.seed} max={4294967295} onChange={seed=>set({...b,seed})}/></Field>
      {tab!=='mapping'&&<div className="cols2">
        <Field title="抽样向量数"><NumberBox label="抽样向量数" value={b.count} min={1} max={4096} onChange={count=>set({...b,count})}/></Field>
        <Field title="抽样向量长度"><NumberBox label="抽样向量长度" value={b.len} min={1} max={256} onChange={len=>set({...b,len})}/></Field>
      </div>}
    </>}
  </aside>
}
