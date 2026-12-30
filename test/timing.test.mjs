import test from 'node:test'
import assert from 'node:assert/strict'
import {initial,geometry,parseConfig,preset,setPrecision,PRESETS,SLOTS} from '../src/engine/config.ts'
import {simulate,makePlan,inspect,compareClocks} from '../src/engine/timing.ts'

test('CIM 教学基准与反例',()=>{
  const s=simulate(initial())
  assert.equal(s.a.summary.cycles,656)
  assert.equal(s.b.summary.cycles,532)
  assert.equal(s.delta.budget,5)
  assert.equal(s.delta.loss,6)
  assert.equal(s.delta.winner,'b')
  assert.equal(simulate(preset(1)).a.summary.cycles,1536)
  assert.equal(simulate(preset(1)).b.summary.cycles,1056)
  for(const bits of [4,8,16])for(let m=1;m<=32;m++)for(const width of [1,3,8,16,64]){
    const s=setPrecision(initial(),bits)
    s.a.write=width; s.shape.m=m
    const load=Math.ceil(16*16*bits/8/width),core=m*bits
    assert.equal(simulate(s).a.summary.cycles,load+core+15*Math.max(load,core))
  }
})
test('频率比较保留小数且区分先持平和直接反转',()=>{
  assert.equal(compareClocks(41025,410.25,50000,500).winner,null)
  assert.equal(compareClocks(12,10.123,14,10.123).tieAtLimit,true)
  for(let m=1;m<=12;m++)for(let f=300;f<=600;f++){
    const {winner:w,budget,loss}=compareClocks(m*123,500,532,f)
    if(w===null)continue
    const test=t=>compareClocks(m*123+(w==='a'?t:0),500,532+(w==='b'?t:0),f).winner
    assert.ok(test(budget)===null||test(budget)===w)
    assert.equal(test(loss),w==='b'?'a':'b')
  }
})
test('配置回读、越界保护、容量、位宽',()=>{
  for(let i=0;i<PRESETS.length;i++)assert.deepEqual(parseConfig(preset(i)),preset(i))
  const c=initial()
  c.b.ii=3
  assert.throws(()=>parseConfig(c))
  c.b.mac='custom';c.shape.acc=16;c.b.memory=512
  assert.equal(simulate(c).issues.length,3)
  assert.equal(geometry({...c.shape,k:1}).minimum,16)
  assert.equal(geometry({...c.shape,k:3}).minimum,17)
  assert.equal(geometry({...c.shape,k:4}).minimum,18)
  assert.throws(()=>parseConfig({...c,b:{...c.b,extra:-1}}))
  assert.throws(()=>parseConfig({...c,b:{...c.b,freq:0}}))
  assert.throws(()=>parseConfig({...c,b:{...c.b,freq:1.23456789}}))
  assert.throws(()=>geometry({...c.shape,k:65536,n:65536,m:65536}))
})
test('冲突和隐藏的两种端口行为',()=>{
  const c=preset(3)
  let pair=simulate(c)
  assert.ok(pair.a.summary.time.conflict>0)
  assert.equal(pair.b.summary.time.conflict,0)
  assert.equal(pair.delta.winner,'b')
  c.shape.h=c.shape.w=14
  pair=simulate(c)
  assert.equal(pair.delta.winner,null)
  assert.equal(pair.a.summary.time.conflict,0)
})
// Independent eager scheduler to test ordered segments and tails. It traverses
// every tile, without using the run-length tree or the engine offsets.
function checkAll(c,label){
 const {shape:s}=c
 const g=geometry(s)
 for(const side of SLOTS){
  const p=c[side],plan=makePlan(s,p),r=plan.summary
  let finish=0,weight=0,id=0,io=0,x=0,ps=0,issuedTotal=0,reads=0
  const segment=p.flow==='OS'?p.osWindow:g.m
  const load=Math.ceil((p.rows*p.cols*s.bits/8+(p.protection==='secded'?Math.ceil(p.rows*p.cols*s.bits/64):0))/p.write)
  for(let gp=0;gp<g.groups;gp++)for(let n=0;n<g.n;n+=p.cols)for(let m=0;m<g.m;m+=segment)for(let k=0;k<g.k;k+=p.rows){
    const tile=plan.tileAt(id)
    const v=Math.min(segment,g.m-m),last=k+p.rows>=g.k,cols=Math.min(p.cols,g.n-n),rows=Math.min(p.rows,g.k-k)
    const declared=Math.floor(g.m*s.zero/100)
    const omitted=Array.from({length:v},(_,i)=>i+m).filter(row=>row<declared).length
    const issued=v-(p.skip==='compact'?omitted:0)
    const active=v*Math.ceil(cols*g.acc/8)
    const read=k&&p.ps&&p.flow==='WS'?Math.ceil(active/p.ps):0
    const write=!last&&p.ps&&p.flow==='WS'?Math.ceil(active/p.ps):0
    const out=last&&p.output?Math.ceil(active/p.output):0
    const ready=Math.max(finish,weight+load)
    const extra=p.skip==='compact'?Math.ceil(v/16):0
    const supply=p.input&&issued?Math.ceil(Math.ceil(rows*s.bits/8)/p.input):0
    const begin=ready+Math.max(read,extra+supply)
    const latency=Math.max(p.latency,p.ii)+p.stages+(p.protection==='none'?0:1)
    let complete=begin
    for(let it=0;it<issued;it++)complete=begin+it*Math.max(p.ii,supply)+latency
    const busy=p.psPort==='shared'&&write
    assert.equal(tile.writeStart,weight,label)
    assert.equal(tile.writeEnd,weight+load)
    assert.equal(tile.group,gp);assert.equal(tile.ki*p.rows,k)
    assert.equal(tile.startM,m);assert.equal(tile.ni*p.cols,n)
    assert.equal(tile.ready,ready)
    assert.equal(tile.ready+tile.issue,begin)
    assert.equal(tile.ready+tile.done,complete)
    weight=p.dual?begin:complete+(busy?write:0)
    finish=(busy&&p.dual?Math.max(complete,weight+load):complete)+write+out
    assert.equal(tile.finish,finish)
    if(ready<finish)assert.equal(plan.idAt(ready),id)
    if(ready<finish)assert.equal(plan.idAt(finish-1),id)
    io+=last?active:0;x+=issued*Math.ceil(rows*s.bits/8);ps+=last?0:active;reads+=k?active:0
    issuedTotal+=issued;id++
  }
  assert.equal(r.activeCycles,finish,label)
  assert.equal(finish+p.extra+(p.protection==='none'?0:p.repair),r.cycles)
  assert.equal(io,r.io.output);assert.equal(x,r.io.activations);assert.equal(ps,r.io.psumWrite)
  assert.equal(reads,r.io.psumRead)
  assert.equal(id,r.count);assert.equal(issuedTotal,r.issued)
  assert.equal(Object.values(r.time).reduce((a,b)=>a+b),r.cycles)
  assert.equal(inspect(plan,r.cycles).event,'任务结束')
 }
}
test('按块枚举与压缩排程逐项一致，包含尾块、OS、多组、供数与调度',()=>{
  PRESETS.forEach((_,i)=>checkAll(preset(i),'preset '+i))
  let seed=20261230
  const rand=(max)=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return Math.floor(seed/2**32*max)}
  for(let i=0;i<260;i++){
    const c=setPrecision(initial(),[4,8,16][rand(3)])
    Object.assign(c.shape,{m:rand(16)+1,k:rand(48)+1,n:rand(40)+1,groups:rand(3)+1,zero:rand(101)})
    Object.assign(c.a,{rows:2**(rand(4)+2),cols:2**(rand(4)+2),dual:!!rand(2),flow:rand(2)?'OS':'WS',
      input:rand(8),output:rand(16),ps:rand(24),write:rand(24)+1,latency:rand(16),stages:rand(4),
      psPort:rand(2)?'shared':'independent',osWindow:rand(6)+1,skip:['compact','none','gate'][rand(3)],
      protection:['secded','residue','none'][rand(3)],extra:rand(5),repair:rand(3)})
    c.b={...c.a,dual:!c.a.dual}
    checkAll(c,'case '+i)
  }
})
test('单向量 OS 与 WS 保持相同的完整零向量集合',()=>{
  const c=initial()
  c.shape.m=11;c.shape.zero=50;c.a.skip=c.b.skip='compact';c.b.flow='OS';c.b.osWindow=1
  const pair=simulate(c)
  assert.equal(pair.a.summary.switched,6*128*32)
  assert.equal(pair.b.summary.switched,6*128*32)
  assert.equal(pair.a.summary.issued,pair.b.summary.issued)
  assert.equal(pair.b.tileAt(0).issued,0)
  assert.equal(pair.b.tileAt(5*8).issued,1)
})
test('巨型规整负载支持按索引定位末端',()=>{
  const c=initial()
  Object.assign(c.shape,{m:4,k:32768,n:32768,groups:4})
  const {b}=simulate(c)
  assert.equal(b.summary.count,16777216)
  assert.equal(b.tileAt(b.summary.count-1).finish,b.summary.activeCycles)
  assert.equal(b.idAt(b.summary.cycles-1),b.summary.count-1)
})
