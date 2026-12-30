import {choice,label,numeric,record,parseConfig} from '../engine/config.ts'
import type {Config,Slot} from '../engine/config.ts'
import {fmt,uid} from '../util.ts'
import {compareClocks} from '../engine/timing.ts'
import {records,numberIn} from './csv.ts'

export type Reading={ac:number|null;af:number|null;bc:number|null;bf:number|null}
export const blank:Reading={ac:null,af:null,bc:null,bf:null}
export type Source={file:string;sha:string;size:number}
export type Trace={title:string;unit:string;labels:string[];rows:number[][]}
export type Note={
  kind:'cell'|'pair'|'vcd'|'sta'
  title:string;locator:string;summary:string;warning:string
  details:[string,string][];headers:string[];rows:string[][];trace?:Trace;values:Reading
}
export type Binding={config:Config;condition:string;across:boolean;experiment?:string}
export type Evidence=Source&Note&{id:string;date:number;memo:string;binding:Binding|null}
export const kinds={cell:'BitCell Lab',pair:'配对计数',vcd:'VCD 波形',sta:'时序报告'}
export function note(kind:Note['kind'],title:string,locator:string):Note{
  return {kind,title,locator,summary:'',warning:'',details:[],headers:[],rows:[],values:{...blank}}
}
export function parseMHz(value:unknown){
  if(value==null||value==='')return null
  const n=typeof value==='string'?numberIn(value,.001,100000,'频率'):numeric(value,.001,100000,'频率',true)
  if(Math.abs(n*1000-Math.round(n*1000))>1e-6)throw new Error('频率以 MHz 计，最多 3 位小数')
  return n
}
export function parseReading(obj:unknown):Reading{
  const r=record(obj)
  return {ac:r.ac===null?null:numeric(r.ac,1,Number.MAX_SAFE_INTEGER,'A 拍数'),bc:r.bc===null?null:numeric(r.bc,1,Number.MAX_SAFE_INTEGER,'B 拍数'),
    af:parseMHz(r.af),bf:parseMHz(r.bf)}
}
export const MODEL_PREFIX='[DCIM_MODEL] '
export const isPrediction=(n:Pick<Note,'kind'|'title'>)=>n.kind==='pair'&&n.title.startsWith(MODEL_PREFIX)
export function pairCSV(text:string){
  return records(text,10000).map((r,i)=>{
    const expected=['case','a_cycles','a_mhz','b_cycles','b_mhz']
    if(expected.some(key=>!(key in r))||!r.case)throw new Error('配对记录需要 case, a_cycles, a_mhz, b_cycles, b_mhz 五列以及有效案例名')
    try{
      const n=note('pair',label(r.case,150),'数据行 '+(i+1))
      const ac=numberIn(r.a_cycles,1,Number.MAX_SAFE_INTEGER,'A 拍数',true),bc=numberIn(r.b_cycles,1,Number.MAX_SAFE_INTEGER,'B 拍数',true)
      n.values={ac,bc,af:parseMHz(r.a_mhz),bf:parseMHz(r.b_mhz)}
      n.summary=readingText(n.values)
      n.details=Object.entries(r).filter(([k,v])=>!expected.includes(k)&&v).slice(0,20).map(([k,v])=>[label(k,60),label(v,600)])
      n.warning=isPrediction(n)?'模型导出值，仅作预测参考。实测复核请使用“安排验证”生成的测量表。':'请确认任务、精度、工况、起止事件和外存范围一致。空频率不参与胜负判断。'
      return n
    }catch(e){throw new Error('数据行 '+(i+1)+'　'+(e instanceof Error?e.message:'字段格式错误'))}
  })
}
export function readingText(r:Reading){
  const {ac,bc,af,bf}=r
  if(!ac||!bc)return '未提供配对总拍数'
  if(!af&&!bf)return '缺少两侧频率，无法判断'
  if(!af||!bf)return (af?'B':'A')+' 持平频率 '+fmt(af?af*bc/ac:bf!*ac/bc,6)+' MHz'
  const d=compareClocks(ac,af,bc,bf)
  return d.winner?d.winner.toUpperCase()+' 领先 '+fmt(d.gap,6)+' ns':'两侧持平'
}
export function singleReading(side:Slot,cycles:number|null,mhz:number|null):Reading{
  return side==='a'?{...blank,ac:cycles,af:mhz}:{...blank,bc:cycles,bf:mhz}
}
export function newEvidence(src:Source,n:Note,memo:string,binding:Binding|null):Evidence{
  return parseEvidence({...src,...n,memo,binding,date:Date.now(),id:uid()})
}
export function array<T>(items:unknown,limit:number,parse:(v:unknown)=>T){
  if(!Array.isArray(items)||items.length>limit)throw new Error('列表无效或超过 '+limit+' 项')
  return items.map(parse)
}
export const identifier=(id:unknown)=>{
  const k=label(id,50)
  if(!/^[A-Za-z0-9-]{6,50}$/.test(k))throw new Error('记录编号格式无效')
  return k
}
function parseTrace(obj:unknown):Trace{
  const w=record(obj),labels=array(w.labels,8,v=>label(v,100))
  const rows=array(w.rows,1200,r=>array(r,9,v=>numeric(v,-1e30,1e30,'采样数值',true)))
  if(rows.length<2||!labels.length||rows.some((r,i)=>r.length!==labels.length+1||(i&&r[0]<rows[i-1][0])))throw new Error('波形数据缺失或横轴无序')
  return {title:label(w.title,260),unit:label(w.unit,30),labels,rows}
}
export function parseEvidence(obj:unknown):Evidence{
  const r=record(obj),b=r.binding===null?null:record(r.binding)
  const kind=choice(r.kind,['cell','pair','sta','vcd'] as const,'来源类型')
  let binding:Binding|null=null
  if(b){
    if(typeof b.across!=='boolean')throw new Error('工况范围无效')
    binding={config:parseConfig(b.config),condition:label(b.condition,240),across:b.across&&kind==='sta'}
    if(b.experiment!=null)binding.experiment=identifier(b.experiment)
    if(!binding.condition.trim())throw new Error('缺少复核工况')
  }
  const sha=label(r.sha,64)
  if(!/^[0-9a-f]{64}$/.test(sha))throw new Error('来源指纹格式无效')
  const details=array(r.details,48,v=>{
    const pair=array(v,2,w=>label(w,1200))
    if(pair.length!==2)throw new Error('条目明细不完整')
    return pair as [string,string]
  })
  const headers=array(r.headers,20,v=>label(v,120))
  const rows=array(r.rows,512,cols=>array(cols,20,v=>label(v,500)))
  if(rows.some(cols=>cols.length!==headers.length))throw new Error('测量表格列数不一致')
  const values=parseReading(r.values)
  if(binding&&isPrediction({kind,title:label(r.title,240)}))throw new Error('模型导出值不参与实测复核')
  if(kind==='pair'&&(!values.ac||!values.bc))throw new Error('配对总拍数不完整')
  if(kind==='sta'&&(values.ac||values.bc||Boolean(values.af)===Boolean(values.bf)))throw new Error('时序记录应指定单侧频率')
  if(kind==='vcd'&&(Boolean(values.ac)===Boolean(values.bc)||values.af&&!values.ac||values.bf&&!values.bc))throw new Error('波形记录应指定单侧计数')
  if(kind==='cell'&&Object.values(values).some(Boolean))throw new Error('晶体管实验不能绑定宏时序')
  return {id:identifier(r.id),date:numeric(r.date,0,8e15,'记录时间'),kind,file:label(r.file,512),sha,size:numeric(r.size,0,1e9,'原文件大小'),
    title:label(r.title,240),summary:label(r.summary,2000),locator:label(r.locator,1000),warning:label(r.warning,1800),
    memo:label(r.memo,4000),binding,values,details,headers,rows,trace:r.trace==null?undefined:parseTrace(r.trace)}
}
