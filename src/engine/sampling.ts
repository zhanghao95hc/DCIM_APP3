import type {Bench} from './bench.ts'
import {integerSweep,verifyMapping} from './integer.ts'
import {floatingSweep} from './float.ts'
import {simulate} from './timing.ts'
import type {Config} from './config.ts'
export type SampleSpec=
  |{mode:'int';seed:number;count:number;len:number;spec:Bench['int']}
  |{mode:'float';seed:number;count:number;len:number;spec:Bench['fp']}
  |{mode:'mapping';seed:number;config:Config}
export function sample(r:SampleSpec){
  if(r.mode==='int')return {mode:r.mode,...integerSweep(r.spec,r.seed,r.count,r.len)}
  if(r.mode==='float')return {mode:r.mode,...floatingSweep(r.spec,r.seed,r.count,r.len)}
  const sim=simulate(r.config)
  return {mode:r.mode,a:verifyMapping(sim.a,r.seed),b:verifyMapping(sim.b,r.seed)}
}
export type SampleResult=ReturnType<typeof sample>
