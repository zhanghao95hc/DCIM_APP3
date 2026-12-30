import type {Bits} from './config.ts'
import {narrow,checkVector} from './integer.ts'

// Shortened binary Hamming (71,64) plus an overall even parity bit. Positions
// 1..71 are the codeword, 72 is overall parity. Bits in data words are LSB first.
const isParity=(position:number)=>(position&(position-1))===0
export const DATA_POSITIONS=Array.from({length:71},(_,i)=>i+1).filter(x=>!isParity(x))
export function encode64(data:bigint){
  const word=new Uint8Array(73)
  let parity=0
  for(let bit=0;bit<64;bit++){
    const p=DATA_POSITIONS[bit]
    word[p]=Number((data>>BigInt(bit))&1n)
    if(word[p])parity^=p
  }
  for(let p=1;p<=64;p*=2)word[p]=parity&p?1:0
  for(let p=1;p<=71;p++)word[72]^=word[p]
  return word
}
export function decode64(incoming:Uint8Array){
  const word=incoming.slice()
  let syndrome=0,odd=0
  for(let p=1;p<=72;p++){
    odd^=word[p]
    if(p<72&&word[p])syndrome^=p
  }
  const corrected=odd&&syndrome<=71?(syndrome||72):0
  const uncorrectable=!!(syndrome&&!corrected)
  if(corrected)word[corrected]^=1
  let data=0n
  for(let i=0;i<64;i++)if(word[DATA_POSITIONS[i]])data|=1n<<BigInt(i)
  return {data,syndrome,odd,corrected,uncorrectable}
}
export type Fault={target:'weight'|'psum'|'address'|'common';index:number;bit:number;second:number;mod:number}
export const originalFault:Fault={target:'weight',index:0,bit:3,second:-1,mod:3}
const flip=(n:number,bits:number,i:number,j:number)=>{
  const v=BigInt(n)^(1n<<BigInt(i))^(j<0?0n:1n<<BigInt(j))
  return Number(BigInt.asIntN(bits,v))
}
const mod=(x:number,m:number)=>(x%m+m)%m
export function inject(a:number[],b:number[],bits:Bits,fault:Fault){
  checkVector(a,bits,true,'X');checkVector(b,bits,true,'W')
  const {target,bit,second}=fault,index=target==='psum'?0:fault.index
  const width=target==='psum'?Math.max(32,2*bits+Math.floor(Math.log2(a.length))):bits
  if(!a.length||a.length>4096||a.length!==b.length||index>=a.length||index<0)throw new Error('故障索引超出向量长度')
  if(target!=='address'&&(bit<0||bit>=width||second>=width||bit===second))throw new Error('故障位超出位宽或两位重复')
  if(target==='address'&&a.length<2)throw new Error('地址替换至少需要两个权重')
  const ref=a.reduce((sum,x,i)=>sum+x*b[i],0)
  const before=b[index],after=target==='address'?b[(index+1)%b.length]:target==='psum'?before:flip(before,bits,bit,second)
  const faulty=target==='psum'?flip(ref,width,bit,second):ref+a[index]*(after-before)
  const per=64/bits,base=Math.floor(index/per)*per
  let word=0n
  for(let i=0;i<per;i++)word|=BigInt.asUintN(bits,BigInt(b[base+i]??0))<<BigInt(i*bits)
  const encoded=encode64(word)
  const flipped:number[]=[]
  if(target==='weight'){
    for(const offset of [bit,second])if(offset>=0){
      const pos=DATA_POSITIONS[(index-base)*bits+offset]
      encoded[pos]^=1;flipped.push(pos)
    }
  }
  const code=decode64(encoded)
  const value=Number(BigInt.asIntN(bits,code.data>>BigInt((index-base)*bits)))
  const secured=code.uncorrectable?null:target==='weight'?ref+a[index]*(value-before):faulty
  // A common-mode corruption feeds both the arithmetic and its reference.
  const expected=mod(target==='common'?faulty:ref,fault.mod),observed=mod(faulty,fault.mod)
  const hamming=BigInt.asUintN(width,BigInt(ref)^BigInt(faulty)).toString(2).split('1').length-1
  return {width,before,after,ref,faulty,secured,flipped,syndrome:code.syndrome,corrected:code.corrected,
    uncorrectable:code.uncorrectable,expected,observed,detected:expected!==observed,hamming,
    delta:narrow(faulty,width,true,'wrap')-ref}
}
export function faultSurvey(a:number[],b:number[],bits:Bits,divisor:number){
  let total=0,effective=0,found=0,changed=0,blindExample:Fault|undefined
  const rows=[]
  const ref=a.reduce((t,v,i)=>t+v*b[i],0)
  for(let bit=0;bit<bits;bit++){
    let affected=0,detected=0
    for(let i=0;i<b.length;i++){
      total++
      const delta=a[i]*(flip(b[i],bits,bit,-1)-b[i])
      if(!delta)continue
      affected++;effective++
      if(mod(ref,divisor)!==mod(ref+delta,divisor)){found++;detected++}
      else blindExample??={target:'weight',index:i,bit,second:-1,mod:divisor}
      changed+=BigInt.asUintN(Math.max(32,2*bits+Math.floor(Math.log2(a.length))),BigInt(ref)^BigInt(ref+delta)).toString(2).split('1').length-1
    }
    rows.push({bit,affected,detected})
  }
  return {total,effective,found,changed,blindExample,rows}
}
