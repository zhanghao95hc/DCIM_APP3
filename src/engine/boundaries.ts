import type {Config,Slot} from './config.ts'
import {simulate,type Simulation} from './timing.ts'
import {axes,commonAxis,atScan,defaultScan,type Axis,type Scan,propose} from './analysis.ts'
import {other,fmt} from '../util.ts'

export type Trial={config:Config;sim:Simulation;label:string;center:boolean}
export type Boundary={title:string;reason:string;samples:[Trial,Trial];values:[number,number];unit:string}
type StudyAxis=Exclude<Axis,'zero'|'memory'|'osWindow'>|'w'
function makeTrial(base:Config,axis:StudyAxis,side:Slot,x:number,unit:string,title:string):Trial|null{
  try{
    const cfg=axis==='w'?{...base,shape:{...base.shape,w:x}}:atScan(base,{...defaultScan,axis,side},x)
    const s=simulate(cfg)
    if(s.issues.length)return null
    const label=title+' '+(x===0&&['ps','input','output'].includes(axis)?'理想':String(x)+unit)
    return {label,config:cfg,sim:s,center:cfg===base}
  }catch{return null}
}
export function scanPair(c:Config,scan:Scan,before:number,after:number):Boundary{
  const title=(commonAxis(scan.axis)?'':scan.side.toUpperCase()+' ')+axes[scan.axis].split(' · ')[0]
  const trials=[before,after].map(x=>{
    const config=atScan(c,scan,x)
    return {config,sim:simulate(config),label:title+' '+x,center:false}
  })
  const [a,b]=trials
  if(a.sim.issues.length||b.sim.issues.length||!a.sim.delta.winner||!b.sim.delta.winner||a.sim.delta.winner===b.sim.delta.winner)
    throw new Error('所选两点没有可行的反转')
  return {title,reason:'保留扫描中获胜方相反的两个采样点。步长和中间持平点可能影响实际分界。',samples:[a,b],values:[before,after],unit:''}
}
export function findBenchmarks(c:Config){
  const sim=simulate(c),g=sim.a.summary.g,d=sim.delta,w=d.winner
  if(sim.issues.length||!w)return []
  const loser=other(w)
  const list:(Boundary&{match:boolean})[]=[]
  const proposal=propose(sim)
  function record(axis:StudyAxis,side:Slot,title:string,reason:string,unit:string,from:number,to:number){
    const a=makeTrial(c,axis,side,from,unit,title),b=makeTrial(c,axis,side,to,unit,title)
    if(!a||!b||a.sim.delta.winner!==w||b.sim.delta.winner!==loser)return
    // If the current value is retained, preserve the named multiplier implementation.
    if(axis==='ii'&&from===c[side].ii){a.config=c;a.sim=sim}
    list.push({title,reason,samples:[a,b],values:[from,to],unit,match:proposal.axis===axis&&(axis==='m'||axis==='n'||proposal.side===side)})
  }
  // Strict comparisons matter here. A tie at an integer clock or a whole wait cycle
  // lies between the two tests, it does not constitute a reversal.
  const wait=c[w].extra+d.loss
  if(Number.isSafeInteger(wait)&&wait<=1e9){
    record('extra',w,w.toUpperCase()+' 额外等待','按净新增拍数反推。两点使用的都是总额外等待，保持另一侧时钟与拍数不变。',' 拍',wait-1-Number(d.tieAtLimit),wait)
  }
  for(const k of [w,loser] as const){
    const opposite=other(k)
    const threshold=BigInt(sim[k].summary.cycles)*BigInt(Math.round(c[opposite].freq*1000))
    const denominator=BigInt(sim[opposite].summary.cycles)
    const below=Number((threshold-1n)/denominator),above=Number(threshold/denominator+1n)
    if(below<1||above>1e8)continue
    record('freq',k,k.toUpperCase()+' 频率','固定拍数，按 1 kHz 精度取持平线两侧。时序报告的精度不足时，按频率区间判断。',' MHz',
      (k===w?above:below)/1000,(k===w?below:above)/1000)
  }
  // Search both directions in equal integer steps, stopping at the first infeasible
  // point in each direction. Do not assume monotonicity across tile boundaries.
  function around(axis:StudyAxis,side:Slot,title:string,unit:string,current:number,radius:number,max:number){
    if(!current&&['ps','input','output'].includes(axis)){
      let from=0
      for(const x of [64,32,16,8,4,2,1]){
        const test=makeTrial(c,axis,side,x,unit,title)
        if(!test)return
        if(test.sim.delta.winner===loser){
          record(axis,side,title,'从理想供给开始，依次试 64、32、16、8、4、2、1 B/拍。只比较这些离散带宽。',unit,from,x)
          return
        }
        if(test.sim.delta.winner===w)from=x
      }
      return
    }
    if(current<1||current>max)return
    const ways=[{sign:-1,prior:current,live:true},{sign:1,prior:current,live:true}]
    for(let offset=1;offset<=radius;offset++)for(const dir of ways){
      if(!dir.live)continue
      const x=current+dir.sign*offset
      if(x<1||x>max){dir.live=false;continue}
      const candidate=makeTrial(c,axis,side,x,unit,title)
      if(!candidate){dir.live=false;continue}
      const result=candidate.sim.delta.winner
      if(result===loser){
        record(axis,side,title,`从 ${fmt(current)} 向两侧逐个检查，最多各 ${radius} 步。取最近一次严格反转两侧的可行点。`,unit,dir.prior,x)
        return
      }
      if(result===w)dir.prior=x
    }
  }
  if(g.conv)around('w',w,'输入宽度 W','',c.shape.w,64,4096)
  else for(const axis of ['m','k','n'] as const)around(axis,w,axis.toUpperCase(),'',g[axis],64,65536)
  for(const k of [w,loser] as const){
    const title=k.toUpperCase()+' ',p=c[k]
    around('ii',k,title+'II',' 拍',p.ii,12,256)
    around('write',k,title+'写口',' B/拍',p.write,64,4096)
    for(const [axis,name] of [['ps','PSUM'],['input','输入'],['output','输出']] as const){
      if(axis==='ps'&&(p.flow==='OS'||sim[k].summary.kt===1)||p[axis]===0&&k===loser)continue
      around(axis,k,title+name,' B/拍',p[axis],32,4096)
    }
  }
  return list.sort((a,b)=>Number(b.match)-Number(a.match))
}
