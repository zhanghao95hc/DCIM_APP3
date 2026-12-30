import assert from 'node:assert/strict'
import {test} from 'node:test'
import {readFileSync} from 'node:fs'
import {zipSync,strToU8} from 'fflate'
import {readFile} from '../src/io/open.ts'
import {readCell,readZipReport} from '../src/io/bitcell.ts'
import {pairCSV,newEvidence,parseEvidence,readingText} from '../src/io/evidence.ts'
import {staReport,timingNote} from '../src/io/sta.ts'
import {guessSignals,parseVCD,sampleVCD,vcdNote} from '../src/io/vcd.ts'
import {parseWorkspace,emptyWorkspace,saveExperiment,mergeWorkspace,fileFor} from '../src/engine/workspace.ts'
import {bindingFor,matches,reviews,fitReading,stress} from '../src/engine/review.ts'
import {simulate} from '../src/engine/timing.ts'
import {citation,parseCitation,checkPoints,publicCatalog,teachingCatalog,parseCatalog,publisher} from '../src/io/library.ts'

const bytes=name=>readFileSync(new URL('../public/samples/'+name,import.meta.url))
const text=name=>bytes(name).toString('utf8')
const source={file:'demo.dat',size:53,sha:'7'.repeat(64)}
const fixture=()=>{
  const w=emptyWorkspace(),d=w.draft
  const original=saveExperiment(d,'M5','冻结结论')
  const other=structuredClone(d);other.config.shape.m=6
  const variant=structuredClone(d);variant.config.b.rows=32
  const changed=structuredClone(d);changed.condition='TT-different'
  w.saved=[original,saveExperiment(other,'M6',''),saveExperiment(variant,'B32',''),saveExperiment(changed,'TT','')]
  return {w,d,original,other,changed,variant}
}

test('a paired record never borrows clocks for an absent field',()=>{
  const pairs=pairCSV(text('pairs.csv'))
  assert.equal(pairs.length,7);assert.match(pairs[4].summary,/A 领先/)
  assert.match(pairs[6].summary,/405\.487805 MHz/)
  assert.match(readingText({...pairs[6].values,af:null}),/无法判断/)
  assert.throws(()=>pairCSV('case,a_cycles,a_mhz,b_cycles,b_mhz\nn,12,412.3333,10,399'))
  assert.throws(()=>pairCSV('case,a_cycles,a_mhz,b_cycles,b_mhz\nn,0,412,10,399'))
  assert.throws(()=>pairCSV('case,a_cycles,b_cycles\nn,1,2'))
})
test('VCD windows count non-overlapping elapsed periods, independent handshake and stalled periods',()=>{
  const v=parseVCD(text('rtl-B.vcd'))
  const s=guessSignals(v)
  for(const sample of ['after','before']){
    const data=sampleVCD(v,{...s,sample})
    const {n,block}=vcdNote(v,{...s,sample},data,0,'b')
    assert.equal(block,false);assert.equal(n.values.bc,538);assert.equal(n.values.bf,410)
    assert.equal(n.rows.length,512)
    const kv=Object.fromEntries(n.details)
    assert.equal(kv['stall 拍数'],'4');assert.equal(kv['二者重叠拍数'],'2');assert.equal(kv['valid 且 !ready 拍数'],'4')
    assert.equal(vcdNote(v,{...s,inclusive:true},data,0,'a').n.values.ac,539)
  }
  assert.throws(()=>sampleVCD(v,{...s,done:s.clock}))
  assert.throws(()=>sampleVCD(v,{...s,done:''}))
})
test('same timestamp is order-independent and a variable clock is left blank',()=>{
  const v=parseVCD('$timescale 10 ps $end\n$var reg 1 ! clk $end\n$var wire 1 % start $end\n$var reg 1 + done $end\n$enddefinitions $end\n#0 0! 0% 0+ #5 1! 1% #10 0! #15 0% 1! #20 0! #26 1! 1+')
  const s=guessSignals(v),sample=sampleVCD(v,s)
  const note=vcdNote(v,s,sample,0,'a')
  assert.equal(note.n.values.af,null);assert.equal(note.n.values.ac,2);assert.equal(note.block,true)
  const alternate={...v,body:v.body.replace('1! 1%','1% 1!').replace('1! 1+','1+ 1!')}
  assert.deepEqual(sampleVCD(alternate,s),sample)
  assert.throws(()=>sampleVCD(v,{...s,sample:'before'}))
  assert.throws(()=>parseVCD('garbage'))
})
test('STA handles units, extracted period, estimates and excludes hold paths',()=>{
  let path=staReport(text('setup-B.rpt'))[0]
  assert.equal(timingNote(path,'b').values.bf,400)
  assert.equal(timingNote(staReport('Clock period: 2200 ps\nWNS = -300 ps')[0],'a').values.af,400)
  assert.equal(timingNote(staReport('Fmax = 1.3 GHz')[0],'b').values.bf,1300)
  path=staReport('clock clk (rise edge)   0.0    0.0\nclock clk (rise edge)   2.5   2.5\nslack (MET) 0.000')[0]
  assert.equal(path.inferred,true);assert.equal(timingNote(path,'a').values.af,400)
  assert.throws(()=>timingNote(staReport('slack -0.02')[0],'a'))
  assert.throws(()=>staReport('Path Type: min\nslack (VIOLATED) -0.01'))
  assert.throws(()=>timingNote(staReport('period 2 ns\nslack 3 ns')[0],'b'))
})
test('ZIP imports retain sample, design failure, unknown and solver classifications',async()=>{
  const raw=bytes('bitcell-demo.json')
  const zip=zipSync({'report.json':raw,'unrelated.txt':strToU8('not executed')})
  const record=readCell(readZipReport(zip))
  assert.match(record.summary,/1 个设计失效，1 个未判定/);assert.equal(record.trace.rows.length,101)
  assert.equal(record.rows[0][3],'失效')
  assert.equal(Object.fromEntries(record.details)['求解错误（报告值）'],'1')
  assert.throws(()=>readZipReport(zipSync({'other.json':raw})))
  assert.throws(()=>readZipReport(zipSync({'one/report.json':raw,'two/report.json':raw})))
  const wrapped=await readFile(new File([zip],'demo.zip'))
  assert.equal(wrapped.type,'cell')
  assert.match(wrapped.source.sha,/^[a-f0-9]{64}$/)
  assert.throws(()=>parseEvidence({...newEvidence(source,record,'',null),values:{...record.values,bf:600}}))
})
test('review changes only matching experiments, never mutates original or combines evidence implicitly',()=>{
  const {w,d,original}=fixture()
  const csv=pairCSV(text('pairs.csv'))
  const observed=newEvidence(source,csv[4],'',bindingFor(d,d.condition))
  const unknown=newEvidence(source,csv[6],'',bindingFor(d,d.condition))
  w.evidence=[observed,unknown]
  const list=reviews(w)
  assert.equal(list.length,2);assert.equal(list[0].state,'结论改变');assert.equal(list[1].state,'证据不足')
  const next=fitReading(d,observed).draft
  assert.equal(next.config.b.extra,6);assert.equal(simulate(next.config).delta.winner,'a')
  assert.equal(original.original.bc,532);assert.equal(d.config.b.extra,0)
  assert.throws(()=>fitReading(d,unknown))
  const impossible=newEvidence(source,{...csv[4],values:{...csv[4].values,bc:530}},'',bindingFor(d,d.condition))
  assert.throws(()=>fitReading(d,impossible),/非负/)
})
test('STA can be explicitly shared over shapes while matching the same implementation and scope',()=>{
  const {w,d,changed,variant,other}=fixture()
  const e=newEvidence(source,timingNote(staReport(text('setup-B.rpt'))[0],'b'),'',bindingFor(d,d.condition,true))
  w.evidence.push(e)
  assert.equal(matches(changed,e),false);assert.equal(matches(variant,e),false);assert.equal(matches(other,e),true)
  const findings=reviews(w)
  assert.equal(findings.length,2);assert.ok(findings.every(v=>v.held.length===3))
  w.seen=[findings[0].id];assert.equal(reviews(w).filter(v=>v.seen).length,1)
  const {draft}=fitReading(d,e);assert.equal(draft.config.b.freq,400)
})
test('workspace round trips preserve immutable named snapshots and reject conflicting identifiers',()=>{
  const {w,d,original}=fixture()
  const first=newEvidence(source,pairCSV(text('pairs.csv'))[0],'demo',null)
  w.evidence=[first];w.draft.sources.push(first.id)
  const s=saveExperiment(d,'with attachment','')
  const incoming=parseWorkspace(JSON.parse(JSON.stringify(fileFor(d,w.evidence,s))))
  const next=mergeWorkspace(w,incoming,true)
  assert.equal(next.evidence.length,1);assert.equal(next.saved.length,5)
  assert.deepEqual(mergeWorkspace(next,incoming,false),next)
  const tampered=structuredClone(w);tampered.saved[0].original.bc++
  assert.throws(()=>parseWorkspace(tampered),/复算/)
  assert.throws(()=>parseWorkspace({...w,evidence:[]}),/缺失/)
  assert.throws(()=>mergeWorkspace(w,{...incoming,saved:[{...original,name:'different'}]},true),/不同/)
  const band=stress(original.original,1,6)
  assert.match(band.text,/反转/);assert.equal(stress(original.original,0,0).text,'B 始终领先')
})
test('input auto-detection accepts all published templates and a reproduction ZIP',async()=>{
  for(const [f,kind] of [['layers.csv','batch'],['pairs.csv','pair'],['setup-B.rpt','sta'],['bitcell-demo.json','cell'],['rtl-B.vcd','vcd']]){
    const parsed=await readFile(new File([bytes(f)],f));assert.equal(parsed.type,kind)
  }
  const w=emptyWorkspace()
  const zip=zipSync({'experiment.json':strToU8(JSON.stringify(fileFor(w.draft,[])))})
  const body=strToU8(JSON.stringify(fileFor(w.draft,[])))
  const expected=Buffer.from(await crypto.subtle.digest('SHA-256',body)).toString('hex')
  const manifest=strToU8(JSON.stringify({'experiment.json':expected}))
  const verified=zipSync({'experiment.json':body,'sha256.json':manifest})
  assert.equal((await readFile(new File([verified],'review.zip'))).checked,true)
  const edited=zipSync({'experiment.json':strToU8(JSON.stringify(fileFor(w.draft,[]))+' '),'sha256.json':manifest})
  await assert.rejects(()=>readFile(new File([edited],'edited.zip')),/配置指纹/)
  const result=await readFile(new File([zip],'sample.zip'))
  assert.equal(result.single,true)
  assert.deepEqual(result.data.draft,w.draft)
})
test('public metadata can be cited without a private library, PDF or guessed clock',async()=>{
  const db=await publicCatalog()
  assert.equal(db.records.length,0)
  assert(db.papers.length>0)
  for(const p of db.papers){
    const ref=parseCitation(citation(db,p))
    assert.equal(ref.mhz,null)
    assert.equal(ref.row,-1)
    assert.equal(p.files.length+p.metrics.length+p.analyses.length,0)
    assert.match(publisher(p.id),/^https:\/\/ieeexplore\.ieee\.org\//)
  }
})
test('standalone catalog import validates local entries, keeps missing clocks and ignores file paths',async()=>{
  const source=await teachingCatalog()
  source.papers[0].files=[{path:'dummy',verified:true}]
  const db=parseCatalog(source)
  const f=db.records[0],p=db.papers[0]
  assert.equal(publisher(p.id),'')
  assert.equal(p.files.length,0)
  assert.deepEqual(f.work.map((_,i)=>parseCitation(citation(db,p,f,i)).mhz),[400,410,null])
  assert(checkPoints({family:f,q:f.work[0]},{family:f,q:f.work[2]}).includes('频率'))
  const wrong=structuredClone(source)
  wrong.records[0].versions[0].id='12345678'
  assert.throws(()=>parseCatalog(wrong),/版本/)
  source.records[0].work[0].frequency_hz=-1
  assert.throws(()=>parseCatalog(source),/工作点/)
  assert.throws(()=>parseCatalog({schema:2}))
})
