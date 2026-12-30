import {useState} from 'react'
import {ChevronRight,RotateCw,SlidersHorizontal,X} from 'lucide-react'
import {BITS,CELLS,FLOWS,GEOMETRY,KINDS,PRESETS,SLOTS,cyclesPerVector,geometry,preset,setPrecision} from './engine/config.ts'
import type {Chip,Config,Costs,Shape,Slot} from './engine/config.ts'
import {ABTable,Dialog,Field,IconButton,NumberBox,Segments,Select,Toggle} from './ui.tsx'
import {eq} from './util.ts'

export const costFields:[keyof Costs,string,string][]=[
  ['bitArea','存储面积','µm²/bit'],['laneArea','单位乘法逻辑','µm²'],['treeArea','归约逻辑','µm²'],['fixedArea','外围基准','µm²'],
  ['mac','INT8 MAC','pJ/MAC'],['weight','写权重','pJ/B'],['activation','输入','pJ/B'],['psum','部分和访问','pJ/B'],
  ['writeback','输出','pJ/B'],['link','互连','pJ/B'],['clock','时钟与控制','pJ/拍'],['idle','静态功率','mW']
]
const names=(s:Slot,t:string)=>s.toUpperCase()+' '+t
export type Change=(c:Config)=>void
export function Coefficients({c,change}:{c:Config;change:Change}){
  return <><p className="hint">初值均为演示假设。用同一工艺、位宽和测量边界下的参数替换，能量与面积才有工程参考意义。</p>
    <ABTable rows={costFields.map(([key,t,u])=>[t+' · '+u,s=><NumberBox label={names(s,t)} value={c[s].costs[key]}
      max={1e8} decimals={8} step={0.01} onChange={v=>change({...c,[s]:{...c[s],costs:{...c[s].costs,[key]:v}}})}/>])} className="cost-fields"/>
    <div className="actions"><button onClick={()=>change({...c,b:{...c.b,costs:{...c.a.costs}}})}>将 A 的系数复制到 B</button>
      <button onClick={()=>{const defaults=preset(0);change({...c,a:{...c.a,costs:defaults.a.costs},b:{...c.b,costs:defaults.b.costs}})}}>恢复演示系数</button></div></>
}
export function Inspector({c,change,close,mobile=false}:{c:Config;change:Change;close:()=>void;mobile?:boolean}){
  const s=c.shape
  const [modal,setModal]=useState<'array'|'costs'|null>(null)
  const index=PRESETS.findIndex((_,i)=>eq(c,preset(i)))
  const updateShape=(patch:Partial<Shape>)=>change({...c,shape:{...s,...patch}})
  const patch=(slot:Slot,delta:Partial<Chip>)=>change({...c,[slot]:{...c[slot],...delta}})
  const conv=s.kind==='Conv2D'||s.kind==='Depthwise'
  let dims
  try{dims=geometry(s)}catch{/* the main view explains the invalid shape */}
  const dim=(title:string,key:keyof Shape,max=65536,min=1)=><Field title={title} key={key}>
    <NumberBox label={title} value={Number(s[key])} min={min} max={max} onChange={v=>updateShape({[key]:v})}/></Field>
  const cell=(slot:Slot,key:keyof Chip,t:string,min=0,max=4096,decimals=0,disabled=false,hint?:string)=>
    <NumberBox label={names(slot,t)} value={Number(c[slot][key])} min={min} max={max} decimals={decimals} disabled={disabled} hint={hint}
      onChange={v=>patch(slot,key==='ii'?{ii:v,mac:'custom'}:{[key]:v})}/>
  return <aside className="inspector" aria-label="实验参数">
    <div className="side-top"><h2><SlidersHorizontal size={21}/>实验参数</h2>
      <div className="actions"><button className="ghost" onClick={()=>change(preset(0))} title="恢复第一个预设"><RotateCw size={17}/>重置</button>
        {mobile&&<IconButton label="收起参数" onClick={close}><X/></IconButton>}</div>
    </div>
    <div className="formrow narrow"><span>预设</span><Select<number> label="预设" value={index}
      items={[...(index<0?[[-1,'自定义'] as const]:[]),...PRESETS.map((x,i)=>[i,x] as const)]}
      onChange={i=>{if(i>=0)change(preset(i))}}/></div>
    <hr/>
    <div className="formrow"><strong>工作负载</strong><Select label="工作负载" value={s.kind} items={KINDS} onChange={kind=>updateShape({kind})}/></div>
    {conv?<><div className="dims">{dim('H','h',4096)}{dim('W','w',4096)}{dim('输入通道','cin',4096)}
      {s.kind==='Conv2D'&&dim('输出通道','cout',4096)}{dim('卷积核','kernel',31)}{dim('步长','stride',32)}{dim('补零','pad',31,0)}</div>
      <small className="hint">映射 {dims?`${dims.m} × ${dims.k} × ${dims.n} · ${dims.groups} 组`:'无效'}</small></>:
      <div className="dims">{dim('M','m')}{dim('K','k')}{dim('N','n')}</div>}
    <div className="formrow bits"><span>数据位宽</span><Segments label="数据位宽" value={s.bits}
      items={BITS.map(n=>[n,'INT'+n] as const)} onChange={bits=>change(setPrecision(c,bits))}/></div>
    <hr/>
    <div className="matrix-editor">
      <ABTable rows={[
        ['阵列',v=><button className="cell-button" aria-label={names(v,'阵列')} title="编辑几何与方案名" onClick={()=>setModal('array')}>{c[v].rows}×{c[v].cols}</button>],
        ['数据流',v=><Select label={names(v,'数据流')} value={c[v].flow} items={FLOWS} onChange={flow=>patch(v,{flow})}/>,'WS 权重驻留，OS 输出驻留'],
        ['写入 B/拍',v=>cell(v,'write','写入带宽',1)],
        ['启动间隔 II',v=>cell(v,'ii','启动间隔',1,256,0,false,'手动填写将切换为自定义乘法器')],
        ['频率 MHz',v=>cell(v,'freq','频率',0.001,100000,3)],
        ['双缓冲',v=><Toggle label={names(v,'双缓冲')} checked={c[v].dual} onChange={dual=>patch(v,{dual})}/>],
        ['额外等待',v=>cell(v,'extra','额外等待',0,1e9),'整个任务净新增的等待拍数']
      ]}/>
    </div>
    <hr/>
    <details className="advanced">
      <summary><ChevronRight size={20}/>高级配置</summary>
      <div className="actions stretched"><button onClick={()=>setModal('array')}>方案名与阵列</button><button onClick={()=>setModal('costs')}>校准系数</button></div>
      <div className="cols2">
        {dim(conv?'批数':'独立组数','groups')}
        {dim('全零向量 %','zero',100,0)}
      </div>
      <div className="formrow"><span>累加位宽</span>
        <Select<Shape['acc']> label="累加位宽" value={s.acc} items={[[0,'自动 · '+(dims?.minimum?Math.max(32,Math.ceil(dims.minimum/8)*8):'—')+' b'],16,24,32,40,48,64]} onChange={acc=>updateShape({acc})}/>
      </div>
      <ABTable rows={[
        ['位单元',v=><Select label={names(v,'位单元')} value={c[v].cell} items={CELLS} onChange={val=>patch(v,{cell:val})}/>],
        ['乘法器',v=><Select<Chip['mac']> label={names(v,'乘法器')} value={c[v].mac}
          items={[['serial','1b 串行'],['slice2','2b 位片'],['slice4','4b 位片'],['parallel','全并行'],['custom','自定义']]}
          onChange={mac=>patch(v,{mac,ii:cyclesPerVector(mac,s.bits,c[v].ii)})}/>],
        ['加法树',v=><Select<Chip['tree']> label={names(v,'加法树')} value={c[v].tree} items={[[ 'binary','二叉树'],['compressor','压缩树']]} onChange={tree=>patch(v,{tree})}/>],
        ['首结果拍',v=>cell(v,'latency','首结果延迟',0,4096,0,false,'0 跟随 II，最低为 II')],
        ['附加流水',v=>cell(v,'stages','附加流水',0,64)],
        ['零处理',v=><Select<Chip['skip']> label={names(v,'零处理')} value={c[v].skip} items={[[ 'none','稠密'],['gate','门控'],['compact','压紧']]} onChange={skip=>patch(v,{skip})}/>],
        ['保护',v=><Select<Chip['protection']> label={names(v,'保护')} value={c[v].protection} items={[[ 'none','无'],['secded','SECDED'],['residue','残数']]} onChange={protection=>patch(v,{protection})}/>],
        ['修复拍',v=>cell(v,'repair','修复拍',0,1e9,0,c[v].protection==='none')]
      ]}/>
      <p className="hint">首结果取填写值和 II 的较大者，另加流水和保护延迟。压紧仅跳过整组全零向量。</p>
      <ABTable rows={[
        ['PSUM 端口',v=><Select<Chip['psPort']> label={names(v,'PSUM 端口')} disabled={c[v].flow==='OS'} value={c[v].psPort} items={[[ 'independent','独立'],['shared','与写共享']]} onChange={psPort=>patch(v,{psPort})}/>],
        ['PSUM B/拍',v=>cell(v,'ps','PSUM 带宽',0,4096,0,c[v].flow==='OS')],
        ['输入 B/拍',v=>cell(v,'input','输入带宽')],
        ['输出 B/拍',v=>cell(v,'output','输出带宽')],
        ['OS 窗口',v=>cell(v,'osWindow','OS 窗口',1,65536,0,c[v].flow!=='OS'),'同时保留的输出向量数'],
        ['存储预算 B',v=>cell(v,'memory','存储预算',0,1e9)]
      ]}/>
      <p className="hint">带宽填 0 表示理想供给，存储预算填 0 表示不限。OS 采用本地累加，窗口越小，重载次数可能越多。</p>
      <div className="actions stretched">{SLOTS.map(v=><button key={v} onClick={()=>patch(v==='a'?'b':'a',{...c[v],name:c[v].name.slice(0,19)+' 副本'})}>复制 {v==='a'?'A 到 B':'B 到 A'}</button>)}</div>
    </details>
    {modal==='array'&&<Dialog title="方案名与阵列" close={()=>setModal(null)} footer={<button className="primary" onClick={()=>setModal(null)}>完成</button>}>
      <ABTable className="array-fields" rows={[
        ['名称',v=><input aria-label={names(v,'方案名')} maxLength={24} value={c[v].name} onChange={e=>patch(v,{name:e.target.value})}/>],
        ['归约行 rK',v=><Select<number> label={names(v,'归约行')} value={c[v].rows} items={GEOMETRY} onChange={rows=>patch(v,{rows})}/>],
        ['输出列 rN',v=><Select<number> label={names(v,'输出列')} value={c[v].cols} items={GEOMETRY} onChange={cols=>patch(v,{cols})}/>]
      ]}/>
      <p className="hint">每块固定写满一个物理权重槽。K、N 不能整除时末块补零，有效 MAC 按原任务计数。</p>
    </Dialog>}
    {modal==='costs'&&<Dialog title="面积与能量校准" close={()=>setModal(null)} footer={<button className="primary" onClick={()=>setModal(null)}>完成</button>}>
      <Coefficients c={c} change={change}/>
    </Dialog>}
  </aside>
}
