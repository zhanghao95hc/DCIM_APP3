import {label,record,numeric} from '../engine/config.ts'
import {checkVector} from '../engine/integer.ts'
import type {IntegerSpec} from '../engine/integer.ts'
import type {ProbeOf} from '../engine/probe.ts'
import {records,numberIn} from './csv.ts'
import type {Source} from './evidence.ts'
import {csvText,digest} from '../util.ts'

type Run=ProbeOf<'int'>
export type VectorPair={x:number[];w:number[]}
export type Capture=Source&{
  anchor:string;stimulus:string;tagged:boolean;rows:{step:number;cycle:number|null;word:string}[]
}
export function readVectors(text:string):VectorPair{
  const data=records(text,4096)
  const x:number[]=[],w:number[]=[]
  for(const [i,r] of data.entries()){
    if('lane' in r&&numberIn(r.lane,0,4095,'lane',true)!==i)throw new Error('lane 必须从 0 起依次排列')
    x.push(numberIn(r.x,-32768,65535,'X 第 '+(i+1)+' 项',true))
    w.push(numberIn(r.w,-32768,65535,'W 第 '+(i+1)+' 项',true))
  }
  return {x,w}
}
export function vectorsAt({x,w}:VectorPair,s:IntegerSpec){
  checkVector(x,s.bits,s.signedA,'X')
  checkVector(w,s.bits,s.signedB,'W')
  return {a:x.join(', '),b:w.join(', ')}
}
// A fixed field order keeps the stimulus identifier independent of JSON key ordering.
function canonical(r:Run){
  const s=r.spec
  return JSON.stringify(['dcim-int/1',r.x,r.w,s.bits,s.signedA,s.signedB,Math.min(s.bits,s.slice),r.width,s.overflow,s.order,s.shift,s.round])
}
export const tagFor=(r:Run)=>digest(new TextEncoder().encode(canonical(r)).buffer)
function asHex(value:number,width:number){
  return BigInt.asUintN(width,BigInt(value)).toString(16).toUpperCase().padStart(Math.ceil(width/4),'0')
}
export async function rtlKit(r:Run){
  const {spec:s,x,w,planes:steps}=r
  const stimulus=await tagFor(r)
  const mem=(v:number[],n:number)=>v.map(k=>asHex(k,n)).join('\n')+'\n'
  return {
    'input_x.memh':mem(x,s.bits),
    'weight_w.memh':mem(w,s.bits),
    'expected_acc.memh':mem(steps.map(p=>p.after),r.width),
    'vectors.csv':csvText([['lane','x','w'],...x.map((v,i)=>[i,v,w[i]])]),
    'observed.csv':csvText([['step','cycle','rtl_acc','stimulus_sha256'],...steps.map((_,i)=>[i+1,'','',stimulus])]),
    'golden.csv':csvText([['step','msb','lsb','signed_slice','dot','acc_before','sum','acc_expected','acc_hex','overflow'],
      ...steps.map((p,i)=>[i+1,p.offset+p.size-1,p.offset,Number(p.negative),p.sum,p.before,p.raw,p.after,'0x'+asHex(p.after,r.width),Number(p.lost)])]),
    'stimulus.json':JSON.stringify({schema:'dcim-int/1',stimulus_sha256:stimulus,spec:s,width:r.width,signed:r.signed,
      lanes:x.length,steps:steps.length,full_dot:r.exact,accumulator:r.acc,output:r.out},null,2)+'\n',
    'README.txt':[
      '临界点 · DCIM Lab　整数点积 RTL 对拍','',
      '输入与权重各 '+x.length+' 项，每项 '+s.bits+' bit。X '+(s.signedA?'有符号':'无符号')+'，W '+(s.signedB?'有符号':'无符号')+'。',
      '每一行是一个存储字，可用 $readmemh 读入，地址从 0 开始。负数以实际位宽补码表示，高位补 0 到整半字节。',
      'input_x.memh / weight_w.memh 按 lane 排列。vectors.csv 可在整数位片页相同位宽和符号设置下重新导入。',
      'expected_acc.memh 和 golden.csv 给出每次有效累加后、输出右移前的 '+r.width+' bit 寄存器。第 1 步在地址 0。',
      '本例只展开 X。'+(s.order==='msb'?'从高位开始，旧值先左移再与当前位片点积相加。':'从低位开始，当前位片点积左移到实际偏移再累加。')+
        '每次写入按'+(s.overflow==='wrap'?'回绕':'饱和')+'处理。详细设置和最终输出见 stimulus.json。',
      '把 RTL 的有效写回依次填入 observed.csv 的 rtl_acc 列，cycle 可记录按时间递增的实际时钟序号。保留 step 与刺激指纹。',
      '十进制值按累加器符号解释。0x / 0b 为完整寄存器编码。X 或 Z 记为未知。留空表示未采集。不要回填停顿或气泡。',
      '拖回临界点，或用“导入”选择 observed.csv。当前向量和参数需与导出时一致。分析按有效写回顺序，独立于宏的总拍数与 II。',
      '本包没有执行 RTL 仿真，也不将模型期望值作为测量。'
    ].join('\r\n')
  }
}
function parseWord(value:string,width:number,signed:boolean){
  const s=value.toLowerCase()
  if(!s)return null
  if(s.length>130)throw new Error('累加值过长')
  if(/^[xz]+$/.test(s))return 'unknown'
  const decimal=/^[+-]?\d+$/.test(s)
  const raw=/^0x[0-9a-fxz](?:_?[0-9a-fxz])*$|^0b[01xz](?:_?[01xz])*$/.test(s)
  if(!raw&&!decimal)throw new Error('rtl_acc 请填十进制、0x 十六进制、0b 二进制或 X / Z')
  if(raw&&/[xz]/.test(s.slice(2)))return 'unknown'
  const v=BigInt(s.replaceAll('_',''))
  if(raw){
    if(BigInt.asUintN(width,v)!==v)throw new Error('寄存器编码超过 '+width+' 位')
    return signed?BigInt.asIntN(width,v):v
  }
  if((signed?BigInt.asIntN(width,v):BigInt.asUintN(width,v))!==v)throw new Error('十进制读数超出 '+width+' 位'+(signed?'有符号':'无符号')+'范围')
  return v
}
function sha(raw:unknown){
  const value=label(raw,64,'SHA-256')
  if(!/^[a-f0-9]{64}$/.test(value))throw new Error('轨迹文件指纹无效')
  return value
}
export function parseCapture(raw:unknown):Capture{
  const obj=record(raw)
  if(!Array.isArray(obj.rows)||!obj.rows.length||obj.rows.length>16||typeof obj.tagged!=='boolean')throw new Error('轨迹长度或标识无效')
  let last=-1
  const seen=new Set<number>()
  const rows=obj.rows.map(n=>{
    const q=record(n)
    const step=numeric(q.step,1,16,'写回拍序')
    const cycle=q.cycle===null?null:numeric(q.cycle,0,Number.MAX_SAFE_INTEGER,'时钟拍')
    const word=label(q.word,130,'寄存器读数')
    if(seen.has(step))throw new Error('重复的有效写回拍序 '+step)
    seen.add(step)
    return {step,cycle,word}
  }).sort((a,b)=>a.step-b.step)
  for(const {cycle} of rows){
    if(cycle===null)continue
    if(cycle<=last)throw new Error('cycle 应按有效写回顺序严格递增')
    last=cycle
  }
  if(!rows.some(v=>v.word))throw new Error('请在 rtl_acc 列填入至少一个 RTL 写回值')
  return {file:label(obj.file,512),size:numeric(obj.size,0,1e6,'轨迹大小'),sha:sha(obj.sha),anchor:label(obj.anchor,75000,'向量参数'),
    stimulus:sha(obj.stimulus),tagged:obj.tagged,rows}
}
export async function readCapture(text:string,source:Source,r:Run){
  const stimulus=await tagFor(r)
  let tagged=true
  const rows=records(text,16).map(row=>{
    if(row.stimulus_sha256&&row.stimulus_sha256.toLowerCase()!==stimulus)
      throw new Error('刺激指纹不一致。请恢复导出时的 X、W、位宽、位片和累加设置。')
    if(!row.stimulus_sha256)tagged=false
    const step=numberIn(row.step,1,r.planes.length,'有效写回拍序 step',true)
    const cycle=row.cycle?numberIn(row.cycle,0,Number.MAX_SAFE_INTEGER,'实际时钟 cycle',true):null
    parseWord(row.rtl_acc,r.width,r.signed)
    return {step,cycle,word:row.rtl_acc}
  })
  return parseCapture({...source,stimulus,tagged,anchor:canonical(r),rows})
}
export function compareCapture(r:Run,c:Capture){
  if(c.anchor!==canonical(r))return null
  if(c.rows.some(row=>row.step>r.planes.length))throw new Error('轨迹超出有效写回范围')
  const rows=r.planes.map((p,i)=>{
    const match=c.rows.find(q=>q.step===i+1)
    const observed=match?.word||''
    const raw=parseWord(observed,r.width,r.signed)
    const state=raw===null?'未采集':raw==='unknown'?'未知':raw===BigInt(p.after)?'一致':'偏差'
    const delta=typeof raw==='bigint'?BigInt.asUintN(r.width,raw^BigInt(p.after)):0n
    const bits=Array.from({length:r.width},(_,bit)=>bit).filter(bit=>!!(delta&(1n<<BigInt(bit))))
    return {step:i+1,cycle:match?.cycle??null,slice:'['+(p.offset+p.size-1)+':'+p.offset+']',expected:p.after,observed,
      actual:typeof raw==='bigint'?String(raw):'',state,bits}
  })
  const bad=rows.filter(r=>r.state==='偏差'),first=bad[0]
  const missing=rows.filter(r=>r.state==='未采集').length,unknown=rows.filter(r=>r.state==='未知').length
  const equal=rows.length-missing-unknown-bad.length
  const verdict=first?'首处已知偏差在第 '+first.step+' 次写回':missing||unknown?'样本不完整，暂不能判定通过':'所有有效写回一致'
  return {rows,equal,missing,unknown,wrong:bad.length,first,verdict}
}
export function csvWord(source:string,width=64){
  if(!/^[+-]?\d+$/.test(source))return source
  if(Number.isSafeInteger(Number(source)))return Number(source)
  return '0x'+BigInt.asUintN(width,BigInt(source)).toString(16).toUpperCase()
}
export function comparisonCSV(report:NonNullable<ReturnType<typeof compareCapture>>){
  return csvText([['step','cycle','x_slice','expected','observed','state','different_bits_lsb0'],
    ...report.rows.map(row=>[row.step,row.cycle,row.slice,row.expected,csvWord(row.observed),row.state,row.bits.join(' ')])])
}
