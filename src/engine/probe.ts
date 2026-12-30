import {bitString,integerDot,pair} from './integer.ts'
import {floatingDot} from './float.ts'
import type {Bench} from './bench.ts'
import {inject,faultSurvey} from './fault.ts'
export function probe(b:Bench,tab:'int'|'float'|'fault'){
  if(tab==='float'){
    const {a:x,b:w}=pair(b.fx,b.fw)
    return {tab,x,w,spec:b.fp,...floatingDot(x,w,b.fp)}
  }
  const {a:x,b:w}=pair(b.a,b.b)
  if(tab==='fault')return {tab,x,w,bits:b.int.bits,spec:b.fault,...inject(x,w,b.int.bits,b.fault),survey:faultSurvey(x,w,b.int.bits,b.fault.mod)}
  const trace=integerDot(x,w,b.int)
  return {tab,x,w,spec:b.int,...trace,lanes:x.map((a,i)=>({i,x:a,w:w[i],product:a*w[i],
    xb:bitString(a,b.int.bits),wb:bitString(w[i],b.int.bits)}))}
}
export type Probe=ReturnType<typeof probe>
export type ProbeOf<T extends Probe['tab']>=Extract<Probe,{tab:T}>
