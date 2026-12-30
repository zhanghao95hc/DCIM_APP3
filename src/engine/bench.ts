import {parseCapture,type Capture} from '../io/rtl.ts'
import {originalInt} from './integer.ts'
import type {IntegerSpec} from './integer.ts'
import {originalFloat} from './float.ts'
import type {FloatSpec} from './float.ts'
import {originalFault} from './fault.ts'
import type {Fault} from './fault.ts'
import {BITS,choice,numeric,label,record} from './config.ts'

export type Bench={
  a:string; b:string; fx:string; fw:string
  capture?:Capture;int:IntegerSpec;fp:FloatSpec;fault:Fault;seed:number;count:number;len:number
}
export const initialBench:Bench={
  a:'-3, 5, -8, 7',b:'6, -2, -1, 5',fx:'256, -256, 1, 1, 1, 1',fw:'8, 8, 1, 1, 1, 1',
  int:{...originalInt},fp:{...originalFloat},fault:{...originalFault},seed:2026,count:256,len:32
}
export function parseBench(raw:unknown):Bench {
  const o=record(raw),i=record(o.int),f=record(o.fp),fault=record(o.fault)
  if(typeof i.signedA!=='boolean'||typeof i.signedB!=='boolean')throw new Error('符号规则无效')
  return {
    ...(o.capture!=null?{capture:parseCapture(o.capture)}:{}),
    a:label(o.a,80000),b:label(o.b,80000),fx:label(o.fx,80000),fw:label(o.fw,80000),
    seed:numeric(o.seed,0,4294967295,'随机种子'),count:numeric(o.count,1,4096,'样本数'),len:numeric(o.len,1,256,'归约长'),
    int:{bits:choice(i.bits,BITS,'位宽'),slice:choice(i.slice,[1,2,4,8,16] as const,'位片'),
      signedA:i.signedA,signedB:i.signedB,acc:numeric(i.acc,0,64,'累加位宽'),shift:numeric(i.shift,0,32,'右移'),
      order:choice(i.order,['msb','lsb'] as const,'顺序'),round:choice(i.round,['even','zero','floor'] as const,'舍入'),
      overflow:choice(i.overflow,['wrap','saturate'] as const,'溢出')},
    fp:{format:choice(f.format,['FP16','BF16','E4M3FN','E5M2'] as const,'浮点格式'),
      align:choice(f.align,['pre','post','block'] as const,'对齐'),keep:numeric(f.keep,1,32,'保留位'),
      group:numeric(f.group,1,4096,'组长'),outlier:numeric(f.outlier,0,256,'异常值'),
      round:choice(f.round,['even','trunc'] as const,'舍入')},
    fault:{target:choice(fault.target,['weight','psum','address','common'] as const,'故障类型'),
      index:numeric(fault.index,0,4095,'故障索引'),bit:numeric(fault.bit,0,63,'故障位'),second:numeric(fault.second,-1,63,'附加故障'),
      mod:choice(fault.mod,[3,5,7,11,13,15,31] as const,'残数模数')}
  }
}
