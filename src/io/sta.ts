import {fmt} from '../util.ts'
import type {Slot} from '../engine/config.ts'
import {note,singleReading} from './evidence.ts'

export type StaPath={from:string;to:string;group:string;period:number|null;slack:number|null;direct:number|null;line:number;inferred:boolean}
const scale={s:1e9,ms:1e6,us:1e3,ns:1,ps:.001,fs:.000001}
const digits=String.raw`[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?`
function convert(n:string,unit:string|undefined,base:keyof typeof scale){
  const k=(unit?.toLowerCase()||base) as keyof typeof scale
  return Number(n)*scale[k]
}
export function staReport(text:string,base:'ps'|'ns'='ns'):StaPath[]{
  if(text.length>8e6)throw new Error('时序文本过大，请截取相关报告')
  const result:StaPath[]=[]
  let from='',to='',group='',hold=false,period:number|null=null,global:number|null=null
  let clock:{name:string;t:number}|undefined
  const lines=text.replace(/^\uFEFF/,'').split(/\r?\n/)
  const timing=new RegExp(String.raw`^\s*(?:clock\s+)?period(?:\s*\((ns|ps|fs|us)\))?\s*[:=]?\s*(${digits})\s*(ns|ps|fs|us)?\s*$`,'i')
  const slack=new RegExp(String.raw`^\s*(?:slack(?:\s*\((?:met|violated)\))?|wns)\s*[:=]?\s*(${digits})\s*(ns|ps|fs|us)?\s*$`,'i')
  const hz=new RegExp(String.raw`^\s*(?:fmax|maximum\s+frequency|max\s+frequency)\s*[:=]?\s*(${digits})\s*(MHz|GHz|kHz|Hz)\s*$`,'i')
  const rise=new RegExp(String.raw`^\s*clock\s+(\S+)\s+\(rise edge\)\s+(${digits})(?:\s+(${digits}))?`,'i')
  let inferred=false
  for(let i=0;i<lines.length;i++){
    const line=lines[i]
    const name=/^\s*(Startpoint|Endpoint|Path Group|Path Type)\s*:\s*(.+)/i.exec(line)
    if(name){
      const v=name[2].trim().slice(0,220)
      switch(name[1].toLowerCase()){
        case 'startpoint':from=v;to='';group='';hold=false;period=global;clock=undefined;inferred=false;break
        case 'endpoint':to=v;break
        case 'path group':group=v;break
        case 'path type':hold=/\b(min|hold)\b/i.test(v);break
      }
      continue
    }
    const p=timing.exec(line)
    if(p){period=convert(p[2],p[3]||p[1],base);if(!from)global=period;inferred=false;continue}
    const edge=rise.exec(line)
    if(edge&&!period){
      const t=convert(edge[3]||edge[2],undefined,base)
      if(clock&&clock.name===edge[1]&&t>clock.t){period=t-clock.t;inferred=true}
      else if(!clock)clock={name:edge[1],t}
    }
    const s=slack.exec(line),direct=hz.exec(line)
    if(!direct&&!s||hold&&!direct)continue
    if(result.length>=2048)throw new Error('超过 2,048 条时序记录，请按时钟或路径分组导入')
    const factors:Record<string,number>={hz:1e-6,khz:1e-3,mhz:1,ghz:1000}
    result.push({from,to,group,period:direct?null:period,slack:s?convert(s[1],s[2],base):null,
      direct:direct?Number(direct[1])*factors[direct[2].toLowerCase()]:null,line:i+1,inferred:!direct&&inferred})
    clock=undefined
  }
  if(!result.length)throw new Error('未识别到最大路径 slack、WNS 或带单位的 Fmax。请参考时序模板，保持路径不能用来反推频率。')
  return result
}
export function timingNote(path:StaPath,side:Slot,periodOverride?:number,unit='ns'){
  const p=periodOverride??path.period,slack=path.slack
  const min=p!=null&&slack!=null?p-slack:null
  if(path.direct===null&&(!p||!min||min<=0))throw new Error('请给出有效单周期约束，且周期应大于 slack')
  const f=path.direct??1000/min!
  const mhz=Math.round(f*1000)/1000
  if(!Number.isFinite(f)||mhz<.001||mhz>100000)throw new Error('时序频率超出支持范围，请核对时间单位和约束')
  const name=side.toUpperCase()
  const n=note('sta',name+(path.direct===null?' · 单路径频率估计':' · 报告最大频率'),'第 '+path.line+' 行')
  n.values=singleReading(side,null,mhz)
  n.summary=`${name} 试算频率 ${fmt(mhz,3)} MHz`
  if(path.direct===null)n.details.push(['无单位字段按',unit],['约束周期 ns',fmt(p,9)],['Slack ns',fmt(slack,9)],['周期 − Slack · ns',fmt(min,9)],
    ['周期来源',periodOverride!=null?'手动填写':path.inferred?'同名时钟两个上升沿之差':'报告字段'])
  n.details.push(['起点',path.from||'—'],['终点',path.to||'—'],['路径组',path.group||'—'],['未舍入 MHz',fmt(f,9)])
  n.warning=path.direct==null?'按单周期建立时间估计，未包含其他路径与角落。请核对时钟域、不确定度、多周期和例外约束。此值不能作为整宏签核频率。':'报告中的频率仅适用于原报告约束和工况。请核对是否覆盖完整设计。'
  return n
}
