import test from 'node:test'
import assert from 'node:assert/strict'
import {initial,preset,parseConfig} from '../src/engine/config.ts'
import {makePlan,simulate} from '../src/engine/timing.ts'
import {sweep,atScan,defaultScan,challenge,propose} from '../src/engine/analysis.ts'
import {enumerateSpace,classify,defaultSpace,noLimits,inverse,batch,DEMO_BATCH,parseBatch} from '../src/engine/explore.ts'
import {parseDelimited} from '../src/io/csv.ts'

test('M=4 到 M=5 反转，临界试算不改原配置',()=>{
  const c=initial(),s=sweep(c,defaultScan)
  assert.deepEqual(s.changes,[{before:3,after:4}])
  assert.deepEqual(s.points.map(p=>p.win),[...Array(4).fill('a'),...Array(8).fill('b')])
  const t=challenge(c,simulate(c))
  assert.equal(simulate(t.edge).delta.winner,'b')
  assert.equal(simulate(t.flip).delta.winner,'a')
  assert.equal(c.b.extra,0)
  assert.equal(propose(simulate(c)).axis,'m')
  assert.equal(simulate(atScan(c,defaultScan,5)).a.summary.cycles,s.points[4].a)
  c.a.memory=200
  assert.equal(sweep(c,defaultScan).changes.length,0)
  assert.throws(()=>sweep(c,{...defaultScan,hi:40000}))
})
test('Pareto 与全体两两支配检查一致，超预算点不参加评选',()=>{
  const designs=enumerateSpace(initial(),'b',defaultSpace,{...noLimits,ns:2600})
  assert.equal(designs.length,768)
  for(const all of [true,false]){
    for(const p of classify(designs,'ns','nj',all)){
      const dominated=designs.some(q=>q.id!==p.id&&!q.reasons.length&&q.ns<=p.ns&&q.nj<=p.nj&&(!all||q.area<=p.area)&&
        (q.ns<p.ns||q.nj<p.nj||(all&&q.area<p.area)))
      assert.equal(p.front,!p.reasons.length&&!dominated)
      parseConfig({...initial(),b:p.chip})
    }
  }
})
test('反推 II、带宽的边界以及预算回代',()=>{
 for(let i=0;i<8;i++){
  const c=preset(i)
  for(const side of ['a','b']){
   const p=makePlan(c.shape,c[side]),r=p.summary
   const inv=inverse(p,{ns:r.ns,nj:r.totalPJ/1000,area:r.mm2,tops:r.tops})
   assert.equal(inv.margin,0)
   assert.ok(Math.abs(inv.maxMac-p.p.costs.mac)<1e-9)
   assert.ok(Math.abs(inv.minMHz-p.p.freq)<1e-8)
   assert.ok(inv.maxII>=p.p.ii)
   assert.ok(inv.minWrite<=p.p.write)
   const evaluate=write=>makePlan(c.shape,{...c[side],write}).summary.cycles
   assert.ok(evaluate(inv.minWrite)<=r.cycles)
   if(inv.minWrite>1)assert.ok(evaluate(inv.minWrite-1)>r.cycles)
   assert.deepEqual(inv.reasons,[])
  }
 }
})
test('批次包含非整分块，乘次数，校验 CSV 引号与错误',()=>{
  const list=parseBatch(DEMO_BATCH),result=batch(initial(),list)
  assert.equal(result.rows.length,7)
  assert.equal(result.rows[0].an,528*32)
  assert.equal(result.rows[1].an,1312)
  assert.equal(result.totals.an,result.rows.reduce((s,r)=>s+r.an,0))
  assert.equal(parseBatch('name,m,k,n\n"case, 1",1,2,3')[0].name,'case, 1')
  assert.throws(()=>parseBatch('m,k,n\n-1,0,3'))
  assert.throws(()=>parseBatch('m,k,n,bits\n1,2,3,32'))
  assert.throws(()=>parseDelimited('a,b\n"bad'))
  assert.deepEqual(parseDelimited('a\tb\tc\r\n"xx""y"\t2\t3'),[['a','b','c'],['xx"y','2','3']])
})
