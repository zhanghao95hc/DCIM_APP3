import test from 'node:test'
import assert from 'node:assert/strict'
import {preset,setPrecision} from '../src/engine/config.ts'
import {simulate} from '../src/engine/timing.ts'
import {integerDot,originalInt,integerSweep,verifyMapping,shiftTo} from '../src/engine/integer.ts'
import {encode64,decode64,inject,originalFault,faultSurvey} from '../src/engine/fault.ts'
import {originalFloat,cast,floatingDot,floatingSweep} from '../src/engine/float.ts'

test('有符号点积与原库逐拍累加值一致，负数最近偶数舍入正确',()=>{
 const a=[-3,5,-8,7],b=[6,-2,-1,3]
 const r=integerDot(a,b,originalInt)
 assert.equal(r.ideal,1)
 assert.equal(r.need,10)
 assert.deepEqual(r.planes.map(p=>p.after),[-5,-3,-3,1])
 assert.equal(shiftTo(-5,1,'even'),-2)
 assert.equal(shiftTo(-7,1,'even'),-4)
 assert.equal(shiftTo(-5,1,'floor'),-3)
 const wrap=integerDot([-8,-8],[-8,-8],{...originalInt,acc:8})
 assert.equal(wrap.overflow,true)
 assert.equal(wrap.out,-128)
 const sat=integerDot([-8,-8],[-8,-8],{...originalInt,acc:8,overflow:'saturate'})
 assert.equal(sat.out,127)
})
test('INT4 全部标量对、混合符号、不同位片与顺序',()=>{
 for(const bits of [4,8,16])for(const signedA of [true,false])for(const signedB of [true,false])
  for(const order of ['msb','lsb'])for(const slice of [1,2,4,8,16]){
     const r=integerSweep({...originalInt,bits,slice,order,signedA,signedB},46058,64,33)
     assert.equal(r.wrong,0)
     assert.equal(r.tested,bits===4?329:73)
  }
})
test('全矩阵与采样映射的重组和直接标量运算一致',()=>{
 for(const bits of [4,8,16])for(const i of [0,2,3,4,6]){
   const c=setPrecision(preset(i),bits)
   if(i===2)Object.assign(c.shape,{m:9,k:137,n:35,zero:33})
   for(const plan of [simulate(c).a,simulate(c).b]){
     const v=verifyMapping(plan,42)
     assert.equal(v.mismatches,0)
     if(v.full)assert.equal(v.matches,v.outputs)
   }
 }
 const large=preset(0);large.shape.k=8192
 assert.equal(verifyMapping(simulate(large).b,7).full,false)
})
test('FP16 有限饱和、次正规数、偶数舍入与外部 FP16 转换交叉核验',()=>{
 assert.equal(cast(500000,'FP16'),65504)
 assert.equal(cast(2**-24,'FP16'),2**-24)
 assert.equal(cast(2**-25,'FP16'),0)
 assert.equal(cast(1+2**-11,'FP16'),1)
 assert.equal(cast(1+3*2**-11,'FP16'),1+2**-9)
 assert.equal(cast(600,'E4M3FN'),448)
 assert.equal(cast(2**-9,'E4M3FN'),2**-9)
 assert.equal(cast(2**-133,'BF16'),2**-133)
 assert.equal(cast(2**-16,'E5M2'),2**-16)
 if(typeof Float16Array!=='undefined'){
   const sample=new Float16Array(1)
   for(let i=-30000;i<=30000;i++){const v=i*2**(Math.abs(i)%28-27);sample[0]=v;assert.equal(cast(v,'FP16'),sample[0])}
 }
})
test('浮点对齐损失、取消与旁路',()=>{
 const a=[256,-256,1,1,1,1],b=[8,8,1,1,1,1]
 const r=floatingDot(a,b,originalFloat)
 assert.equal(r.ref,4);assert.equal(r.actual,0)
 const bypass=floatingDot(a,b,{...originalFloat,outlier:6})
 assert.equal(bypass.actual,4);assert.equal(bypass.bypass,2)
 const grouped=floatingDot(a,b,{...originalFloat,align:'block',group:2})
 assert.equal(grouped.actual,4)
 assert.equal(floatingDot([1,-1],[1,1],originalFloat).relative,null)
 assert.deepEqual(floatingSweep(originalFloat,7,50,12),floatingSweep(originalFloat,7,50,12))
})
test('SECDED 枚举 72 个单位错误与全部 2556 个双位错误',()=>{
 for(const word of [0n,0x7a5a34b1cde28923n,2n**64n-1n]){
   const encoded=encode64(word)
   assert.equal(decode64(encoded).data,word)
   for(let i=1;i<=72;i++){
     const temp=encoded.slice();temp[i]^=1
     let single=decode64(temp)
     assert.equal(single.data,word)
     assert.equal(single.corrected,i)
     for(let j=i+1;j<=72;j++){
       temp[j]^=1
       assert.equal(decode64(temp).uncorrectable,true)
       temp[j]^=1
     }
   }
 }
})
test('残数盲点与共同模式错误可见',()=>{
 const a=[-3,5,-8,7],b=[6,-2,-1,3]
 const r=inject(a,b,4,originalFault)
 assert.equal(r.secured,1);assert.notEqual(r.faulty,1);assert.equal(r.detected,false)
 assert.equal(inject(a,b,4,{...originalFault,second:0}).secured,null)
 assert.equal(inject(a,b,4,{...originalFault,target:'common',index:1}).detected,false)
 const results=faultSurvey(a,b,4,3);assert.equal(results.total,16);assert.equal(results.found,12)
})
