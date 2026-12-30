import {test} from 'node:test'
import assert from 'node:assert/strict'
import {probe} from '../src/engine/probe.ts'
import {emptyWorkspace,parseWorkspace,saveExperiment} from '../src/engine/workspace.ts'
import {initialBench} from '../src/engine/bench.ts'
import {readVectors,readCapture,parseCapture,compareCapture,vectorsAt,tagFor,rtlKit,csvWord} from '../src/io/rtl.ts'
import {readFile} from '../src/io/open.ts'
import {isPrediction,newEvidence,pairCSV} from '../src/io/evidence.ts'
import {bindingFor} from '../src/engine/review.ts'
import {buildReview} from '../src/io/report.ts'
const src={file:'rtl.csv',size:402,sha:'a'.repeat(64)}
const r=probe(initialBench,'int')
const template=async (v=r)=>rtlKit(v)
function fill(text,words){
  let index=0
  return text.replace(/,,,/g,()=>','+(10+3*index)+','+words[index++]+',')
}
test('Verilog input files, signed data, observed and golden results are kept separate',async()=>{
  const files=await template()
  assert.equal(files['input_x.memh'],'D\n5\n8\n7\n')
  assert.equal(files['weight_w.memh'],'6\nE\nF\n5\n')
  assert.equal(files['expected_acc.memh'],'3FB\n3FF\n003\n00F\n')
  const stim=JSON.parse(files['stimulus.json'])
  assert.equal(stim.steps,4);assert.equal(stim.width,10);assert.equal(stim.output,15)
  const pairs=await readFile(new File([files['vectors.csv']],'vectors.csv'))
  assert.equal(pairs.type,'vectors')
  assert.deepEqual(vectorsAt(pairs.items,r.spec),{a:initialBench.a,b:initialBench.b})
  await assert.rejects(()=>readCapture(files['observed.csv'],src,r),/至少一个/)
  const result=await readFile(new File([fill(files['observed.csv'],['0x3fb','-1','0b00_11','15'])],'captured.csv'))
  assert.equal(result.type,'capture')
  const capture=await readCapture(result.text,src,r)
  assert.equal(capture.tagged,true);assert.equal(compareCapture(r,capture).equal,4)
  assert.equal(capture.stimulus,stim.stimulus_sha256)
  assert.throws(()=>readVectors('lane,x,w\n1,1,5'),/lane/)
  assert.throws(()=>vectorsAt(readVectors('x,w\n8,2'),r.spec),/范围/)
})
test('a transient bit error is found even when the final result happens to match',async()=>{
  const w=emptyWorkspace()
  const words=['0x3fb','0x3FB','3','15']
  const text=fill((await template())['observed.csv'],words)
  const c=await readCapture(text,src,r)
  const diff=compareCapture(r,c)
  assert.equal(diff.wrong,1)
  assert.deepEqual(diff.first.bits,[2])
  assert.equal(diff.first.step,2);assert.equal(diff.first.cycle,13)
  assert.equal(diff.rows.at(-1).state,'一致')
  w.draft.bench.capture=c
  w.saved.push(saveExperiment(w.draft,'RTL test',''))
  const restored=parseWorkspace(JSON.parse(JSON.stringify(w)))
  assert.deepEqual(compareCapture(r,restored.saved[0].draft.bench.capture),diff)
  const report=buildReview({draft:restored.draft,title:'RTL',memo:'',at:0,evidence:[]})
  assert.match(report.markdown,/首处已知偏差在第 2 次写回/)
  const x=probe({...initialBench,b:'5,-2,-1,5'},'int')
  assert.equal(compareCapture(x,c),null)
  await assert.rejects(()=>readCapture(text,src,x),/指纹/)
  const y=probe({...initialBench,int:{...initialBench.int,order:'lsb'}},'int')
  assert.notEqual(await tagFor(y),c.stimulus)
  await assert.rejects(()=>readCapture(text,src,y),/指纹/)
})
test('X/Z, partial capture, cycle ordering, duplicate writes and overrange codes',async()=>{
  const parse=t=>readCapture('step,cycle,rtl_acc\n'+t,src,r)
  const c=await parse('2,,0b0x11\n1,101,z\n3,108,3')
  assert.equal(c.tagged,false)
  const result=compareCapture(r,c)
  assert.equal(result.unknown,2)
  assert.equal(result.missing,1)
  assert.equal(result.equal,1)
  assert.match(result.verdict,/不完整/)
  for(const invalid of ['2,10,1\n1,11,2','1,0,3\n1,5,4','5,0,1','1,,0x400','3,,-513','2,,512','2,,0b1102','2,,junk','1,1.5,1']){
    await assert.rejects(()=>parse(invalid))
  }
  assert.throws(()=>parseCapture({...c,rows:[]}))
})
test('64-bit actual register words are compared without JS double rounding',async()=>{
  const v=probe({...initialBench,int:{...initialBench.int,acc:64}},'int')
  const c=await readCapture('step,rtl_acc\n1,0xFFFFFFFFFFFFFFFB\n2,0x7FFFFFFFFFFFFFFF\n3,-9223372036854775805',src,v)
  const q=compareCapture(v,c)
  assert.equal(q.rows[0].state,'一致')
  assert.equal(q.rows[1].actual,'9223372036854775807')
  assert.deepEqual(q.rows[1].bits,[63])
  assert.deepEqual(q.rows[2].bits,[63])
  assert.equal(csvWord('-9223372036854775805'),'0x8000000000000003')
})
test('exported predictions cannot become measurement evidence',()=>{
  const note=pairCSV('case,a_cycles,a_mhz,b_cycles,b_mhz\n[DCIM_MODEL] estimate,656,500,532,410')[0]
  assert.ok(isPrediction(note))
  assert.throws(()=>newEvidence(src,note,'',bindingFor(emptyWorkspace().draft,'scope')),/模型导出/)
  assert.equal(newEvidence(src,note,'',null).binding,null)
})
