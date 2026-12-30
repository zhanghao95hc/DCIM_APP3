import type {Bits} from './config.ts'
import type {Plan} from './timing.ts'

export function vector(text:string,max=4096){
  const words=text.trim().split(/[\s,;，；]+/).filter(Boolean)
  if(!words.length||words.length>max)throw new Error('请输入 1–'+max+' 个数，用空格或逗号分隔')
  return words.map((word,i)=>{
    const n=Number(word)
    if(!Number.isFinite(n)||!/^[-+]?(?:\d+\.?\d*|\.\d+)(?:[Ee][+-]?\d+)?$/.test(word))throw new Error('第 '+(i+1)+' 项不是有限数值')
    return n
  })
}
export function pair(x:string,w:string,max=4096){
  const a=vector(x,max),b=vector(w,max)
  if(a.length!==b.length)throw new Error(`向量长度不同，输入有 ${a.length} 项，权重有 ${b.length} 项`)
  return {a,b}
}
export type IntegerSpec={
  bits:Bits; signedA:boolean;signedB:boolean;slice:1|2|4|8|16
  acc:number;overflow:'wrap'|'saturate';order:'msb'|'lsb';shift:number;round:'even'|'floor'|'zero'
}
export const originalInt:IntegerSpec={bits:4,signedA:true,signedB:true,slice:1,acc:0,overflow:'wrap',order:'msb',shift:0,round:'even'}
export function extent(bits:number,signed:boolean):[number,number]{
  return signed?[-(2**(bits-1)),2**(bits-1)-1]:[0,2**bits-1]
}
export function checkVector(arr:number[],bits:number,signed:boolean,name:string){
  const [lo,hi]=extent(bits,signed)
  const bad=arr.findIndex(n=>!Number.isInteger(n)||n<lo||n>hi)
  if(bad!==-1)throw new Error(`${name} 第 ${bad+1} 项超出范围，请填写 ${lo} 至 ${hi} 的整数`)
}
export function requiredBits(s:IntegerSpec,k:number){
  const ax=extent(s.bits,s.signedA),bx=extent(s.bits,s.signedB)
  const corners=ax.flatMap(x=>bx.map(y=>k*x*y))
  const low=Math.min(...corners),high=Math.max(...corners),signed=s.signedA||s.signedB
  let need=1
  while(low<extent(need,signed)[0]||high>extent(need,signed)[1])need++
  return {need,low,high,signed}
}
export function narrow(n:number,bits:number,signed:boolean,policy:IntegerSpec['overflow']){
  const [lo,hi]=extent(bits,signed)
  if(n>=lo&&n<=hi)return n
  if(policy==='saturate')return Math.max(lo,Math.min(hi,n))
  const modulus=2**bits
  const unsigned=((n%modulus)+modulus)%modulus
  return unsigned>hi?unsigned-modulus:unsigned
}
export function roundEven(value:number){
  const low=Math.floor(value)
  const f=value-low
  return f>.5||(f===.5&&Math.abs(low%2)===1)?low+1:low
}
export function shiftTo(n:number,bits:number,rule:IntegerSpec['round']){
  const scaled=n/(2**bits)
  return rule==='even'?roundEven(scaled):rule==='zero'?Math.trunc(scaled):Math.floor(scaled)
}
export function bitString(n:number,width:number){
  return BigInt.asUintN(width,BigInt(n)).toString(2).padStart(width,'0')
}
export function integerDot(a:number[],b:number[],s:IntegerSpec){
  if(!a.length||a.length>4096||a.length!==b.length)throw new Error('点积需要 1–4096 对整数')
  checkVector(a,s.bits,s.signedA,'X');checkVector(b,s.bits,s.signedB,'W')
  const {need,low,high,signed}=requiredBits(s,a.length)
  const width=s.acc||need
  const planes:{offset:number;size:number;negative:boolean;sum:number;before:number;raw:number;after:number;lost:boolean}[]=[]
  const slice=Math.min(s.slice,s.bits)
  const exact=a.reduce((total,x,i)=>total+x*b[i],0)
  let acc=0
  const groups=Math.ceil(s.bits/slice)
  for(let t=0;t<groups;t++){
    const offset=(s.order==='msb'?groups-1-t:t)*slice
    const size=Math.min(s.bits-offset,slice)
    const negative=s.signedA&&offset+size===s.bits
    const mask=2**size-1
    let sum=0
    for(let i=0;i<a.length;i++){
      let digit=(a[i]>>>offset)&mask
      if(negative&&digit>=2**(size-1))digit-=2**size
      sum+=digit*b[i]
    }
    const before=acc
    const raw=s.order==='msb'?before*2**size+sum:before+sum*2**offset
    acc=narrow(raw,width,signed,s.overflow)
    planes.push({offset,size,negative,sum,before,raw,after:acc,lost:raw!==acc})
  }
  const out=shiftTo(acc,s.shift,s.round),ideal=shiftTo(exact,s.shift,s.round)
  return {planes,exact,acc,need,width,low,high,signed,out,ideal,overflow:planes.some(p=>p.lost),deviation:out-ideal}
}
export function random(seed:number){
  let x=seed>>>0
  return ()=>{x=(Math.imul(x,1664525)+1013904223)>>>0;return x/2**32}
}
export function integerSweep(s:IntegerSpec,seed:number,count:number,k:number){
  const [al,ah]=extent(s.bits,s.signedA),[bl,bh]=extent(s.bits,s.signedB)
  let tested=0,wrong=0,overflows=0,worst=0
  let failure:{a:number[];b:number[];error:number}|undefined
  const test=(a:number[],b:number[])=>{
    const r=integerDot(a,b,s)
    tested++;if(r.overflow)overflows++
    if(r.deviation){
      wrong++
      if(Math.abs(r.deviation)>worst){worst=Math.abs(r.deviation);failure={a,b,error:r.deviation}}
    }
  }
  if(s.bits===4)for(let i=al;i<=ah;i++)for(let j=bl;j<=bh;j++)test([i],[j])
  for(const v of [al,0,ah])for(const w of [bl,0,bh])test(Array(k).fill(v),Array(k).fill(w))
  const rng=random(seed)
  for(let n=0;n<count;n++){
    const a=Array.from({length:k},()=>al+Math.floor(rng()*(ah-al+1)))
    const b=Array.from({length:k},()=>bl+Math.floor(rng()*(bh-bl+1)))
    test(a,b)
  }
  return {tested,wrong,overflows,worst,failure}
}
// A reproducible coordinate-based stimulus avoids allocating a dense tensor for
// every large-shape probe. The direct reference never uses the tile layout.
function operand(seed:number,group:number,i:number,j:number,bits:Bits){
  let h=(seed+Math.imul(group,16777619)+Math.imul(i,1000003)+Math.imul(j,0x45d9f3b))|0
  h=Math.imul(h^(h>>>16),0x45d9f3b)
  h=Math.imul(h^(h>>>16),0x45d9f3b)
  return ((h^(h>>>16))&((1<<bits)-1))-(1<<(bits-1))
}
export function verifyMapping(plan:Plan,seed:number){
  const {summary:r,p,s}=plan,{g}=r
  const outputs=g.m*g.n*g.groups
  const full=g.macs<=1e6&&outputs<=50000
  const zeros=Math.floor(g.m*s.zero/100)
  const keys=new Set<number>()
  if(!full){
    const rng=random(seed)
    const count=Math.min(outputs,Math.max(4,Math.min(96,Math.floor(1e6/g.k))))
    for(const i of [0,outputs-1,Math.max(0,zeros*g.n-1),Math.min(outputs-1,zeros*g.n)])keys.add(i)
    while(keys.size<count)keys.add(Math.floor(rng()*outputs))
  }
  let matches=0,mismatches=0
  const samples:{group:number;m:number;n:number;reference:number;actual:number}[]=[]
  function one(index:number){
    const group=Math.floor(index/(g.n*g.m)),m=Math.floor(index/g.n)%g.m,n=index%g.n
    let reference=0
    for(let k=0;k<g.k;k++){
      const x=m<zeros?0:operand(seed,group,m,k,s.bits)
      reference+=x*operand(seed^0x719f,group,k,n,s.bits)
    }
    const start=((group*r.nt+Math.floor(n/p.cols))*r.mt+Math.floor(m/r.window))*r.kt
    let actual=0
    for(let j=0;j<r.kt;j++){
      const tile=plan.tileAt(start+j)
      if(m<tile.startM||m>=tile.startM+tile.vectors||n<tile.ni*p.cols||n>=tile.ni*p.cols+tile.cols)throw new Error('映射未覆盖选中输出')
      if(p.skip==='compact'&&m<tile.startM+tile.zeros)continue
      let partial=0
      for(let i=0;i<tile.rows;i++){
        const k=tile.ki*p.rows+i
        const x=m<tile.startM+tile.zeros?0:operand(seed,tile.group,m,k,s.bits)
        const w=operand(seed^0x719f,tile.group,k,n,s.bits)
        // Independently form the signed sum by bit planes.
        for(let shift=0;shift<s.bits;shift++)if((x>>shift)&1)partial+=w*(shift===s.bits-1?-(2**shift):2**shift)
      }
      actual=narrow(actual+partial,g.acc,true,'wrap')
    }
    if(actual===reference)matches++;else mismatches++
    const sample={group,m,n,reference,actual}
    if(samples.length<12)samples.push(sample)
    else if(actual!==reference&&samples[0].actual===samples[0].reference)samples[0]=sample
  }
  if(full){for(let i=0;i<outputs;i++)one(i)}else keys.forEach(one)
  return {full:full||keys.size===outputs,matches,mismatches,outputs,samples}
}
