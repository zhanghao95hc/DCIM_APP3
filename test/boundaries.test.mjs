import {test} from 'node:test'
import assert from 'node:assert/strict'
import {preset,parseConfig} from '../src/engine/config.ts'
import {simulate} from '../src/engine/timing.ts'
import {findBenchmarks,scanPair} from '../src/engine/boundaries.ts'
import {defaultScan} from '../src/engine/analysis.ts'
import {emptyWorkspace,parseWorkspace} from '../src/engine/workspace.ts'
import {startTrial,previewForm,parseForm} from '../src/engine/protocol.ts'
test('all recommended pairs reverse, are legal, and can be saved for matching later',()=>{
  let total=0
  for(let index=0;index<8;index++){
    const w=emptyWorkspace(),c=preset(index)
    w.draft.config=c
    const original=structuredClone(c),winner=simulate(c).delta.winner
    for(const item of findBenchmarks(c)){
      total++
      const [first,second]=item.samples
      for(const q of item.samples){
        const s=simulate(parseConfig(q.config))
        assert.deepEqual(s.issues,[])
        assert.equal(s.delta.winner,q.sim.delta.winner)
        assert.ok(q.sim.delta.winner)
      }
      assert.equal(first.sim.delta.winner,winner)
      assert.notEqual(second.sim.delta.winner,winner)
      const result=startTrial(w,'边界','revision 1',false,item)
      const restored=parseWorkspace(JSON.parse(JSON.stringify(result.w)))
      assert.equal(restored.saved.length,2)
      assert.ok(previewForm(restored,parseForm(result.text)).every(q=>!q.error))
    }
    assert.deepEqual(c,original)
  }
  assert.ok(total>=60)
})
test('integer-kHz and wait budgets explicitly skip ties; nearest local pair crosses M4 and M5',()=>{
  const defaults=findBenchmarks(preset(0))
  assert.equal(defaults[0].title,'M')
  assert.deepEqual(defaults[0].values,[5,4])
  assert.deepEqual(defaults.find(p=>p.title==='B 频率').values,[405.488,405.487])
  assert.deepEqual(defaults.find(p=>p.title==='B 额外等待').values,[5,6])
  const exact=findBenchmarks(preset(1))
  assert.deepEqual(exact.find(p=>p.title==='B 频率').values,[343.751,343.749])
  assert.deepEqual(exact.find(p=>p.title==='B 额外等待').values,[479,481])
  const c=preset(1);c.b.freq=343.75
  assert.deepEqual(findBenchmarks(c),[])
  c.b.freq=500;c.a.memory=1
  assert.deepEqual(findBenchmarks(c),[])
})
test('saving scan boundaries preserves endpoints and checks the implementation columns',()=>{
  const w=emptyWorkspace()
  const pair=scanPair(w.draft.config,defaultScan,4,5)
  const result=startTrial(w,'端点','测量组',false,pair)
  assert.deepEqual(result.experiments.map(s=>s.draft.config.shape.m),[4,5])
  assert.throws(()=>scanPair(w.draft.config,defaultScan,5,6))
  const form=parseForm(result.text.replace('MHz=500','MHz=490'))
  const rows=previewForm(result.w,form)
  assert.match(rows[0].error,/原方案/)
  assert.ok(!rows[1].error)
})
test('frequency probes match strict thresholds by direct integer arithmetic under uneven clocks',()=>{
  for(let i=0;i<16;i++){
    const c=preset(i%8)
    c.a.freq=283.117+i*4
    c.b.freq=411.889-i*7
    const before=simulate(c)
    for(const v of findBenchmarks(c).filter(p=>p.title.endsWith('频率'))){
      const a=v.title.startsWith('A')?'a':'b',b=a==='a'?'b':'a'
      const low=Math.round(Math.min(...v.values)*1000),high=Math.round(Math.max(...v.values)*1000)
      const delta=f=>f*before[b].summary.cycles-Math.round(c[b].freq*1000)*before[a].summary.cycles
      assert.ok(delta(low)<0&&delta(low+1)>=0)
      assert.ok(delta(high)>0&&delta(high-1)<=0)
    }
  }
})
