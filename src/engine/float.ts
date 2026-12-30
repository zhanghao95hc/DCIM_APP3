import {roundEven,random} from './integer.ts'

export const FORMATS={
  FP16:{eMin:-14,mantissa:10,limit:65504},
  BF16:{eMin:-126,mantissa:7,limit:(2-2**-7)*2**127},
  E4M3FN:{eMin:-6,mantissa:3,limit:448},
  E5M2:{eMin:-14,mantissa:2,limit:57344}
}
export type FloatSpec={
  format:keyof typeof FORMATS;align:'pre'|'post'|'block'
  keep:number;group:number;outlier:number;round:'even'|'trunc'
}
export const originalFloat:FloatSpec={format:'FP16',align:'post',keep:8,group:4,outlier:0,round:'even'}
const expo=(x:number)=>x===0?-Infinity:Math.floor(Math.log2(Math.abs(x)))
function quantize(x:number,step:number,even:boolean){
  const integer=x/step
  return step*(even?roundEven(integer):Math.trunc(integer))
}
export function cast(x:number,format:FloatSpec['format']){
  if(!Number.isFinite(x)||Math.abs(x)>1e40)throw new Error('仅支持绝对值不超过 10⁴⁰ 的有限数')
  const spec=FORMATS[format]
  const clipped=Math.min(Math.abs(x),spec.limit)
  const step=2**(Math.max(spec.eMin,expo(clipped))-spec.mantissa)
  return Math.sign(x)*quantize(clipped,step,true)
}
function sum(arr:number[]){
  let total=0,error=0
  for(const v of arr){
    const t=total+v
    error+=Math.abs(total)>=Math.abs(v)?(total-t)+v:(v-t)+total
    total=t
  }
  return total+error
}
export function floatingDot(a:number[],b:number[],s:FloatSpec){
  if(!a.length||a.length!==b.length||a.length>4096)throw new Error('需要 1–4096 对数')
  const rows=a.map((v,i)=>{
    const x=cast(v,s.format),w=cast(b[i],s.format)
    return {i,x,w,product:x*w,source:v*b[i],actual:0,exp:expo(x*w),shared:0,bypass:false,error:0}
  })
  let bypass=0,clipped=0,underflow=0
  for(const [i,row] of rows.entries()){
    if(Math.abs(a[i])>FORMATS[s.format].limit)clipped++
    if(Math.abs(b[i])>FORMATS[s.format].limit)clipped++
    if(a[i]&&row.x===0)underflow++
    if(b[i]&&row.w===0)underflow++
  }
  const stride=s.align==='block'?s.group:rows.length
  if(stride<1)throw new Error('组大小必须为正')
  for(let i=0;i<rows.length;i+=stride){
    const part=rows.slice(i,i+stride)
    const exps=part.filter(p=>p.product!==0).map(p=>p.exp).sort((a,b)=>a-b)
    const median=exps[Math.floor((exps.length-1)/2)]??0
    let top=-Infinity,ex=-Infinity,ew=-Infinity
    for(const p of part){
      p.bypass=s.outlier>0&&p.exp-median>=s.outlier
      if(p.bypass){bypass++;continue}
      top=Math.max(top,p.exp);ex=Math.max(ex,expo(p.x));ew=Math.max(ew,expo(p.w))
    }
    const unit=(highest:number)=>2**((Number.isFinite(highest)?highest:0)-s.keep+1)
    const even=s.round==='even'
    for(const p of part){
      p.shared=s.align==='pre'?ex+ew:top
      p.actual=p.bypass?p.product:s.align==='pre'?
        quantize(p.x,unit(ex),even)*quantize(p.w,unit(ew),even):quantize(p.product,unit(top),even)
      p.error=p.actual-p.product
    }
  }
  const source=sum(rows.map(p=>p.source)),ref=sum(rows.map(p=>p.product)),actual=sum(rows.map(p=>p.actual))
  const delta=actual-ref,abs=Math.abs(delta)
  const spec=FORMATS[s.format]
  const ulp=2**(Math.max(expo(ref),spec.eMin)-spec.mantissa)
  return {source,ref,actual,delta,abs,relative:ref?abs/Math.abs(ref):null,
    ulp:Math.abs(ref)>spec.limit?null:abs/ulp,castLoss:ref-source,bypass,clipped,underflow,rows}
}
export function floatingSweep(s:FloatSpec,seed:number,count:number,k:number){
  const rng=random(seed)
  let error2=0,signal2=0,worst=0,different=0,bypass=0
  let witness:{a:number[];b:number[];ref:number;actual:number}|null=null
  for(let t=0;t<count;t++){
    const sample=()=>(rng()*2-1)*2**(Math.floor(rng()*15)-7)
    const a=Array.from({length:k},sample),b=Array.from({length:k},sample)
    if(t%4===0&&k>=3){a[0]=256;b[0]=8;a[1]=-256;b[1]=8}
    const r=floatingDot(a,b,s)
    error2+=r.delta*r.delta;signal2+=r.ref*r.ref;bypass+=r.bypass
    if(r.abs>0)different++
    if(r.abs>worst||!witness){worst=r.abs;witness={a,b,ref:r.ref,actual:r.actual}}
  }
  return {count,error2,signal2,nrmse:signal2?Math.sqrt(error2/signal2):null,worst,witness,bypass,different}
}
