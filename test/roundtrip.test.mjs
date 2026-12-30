import {test} from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {parseConfig,preset} from '../src/engine/config.ts'
import {simulate,inspect} from '../src/engine/timing.ts'
import {attribution,bankState,cycleAt} from '../src/engine/attribution.ts'
import {reviews} from '../src/engine/review.ts'
import {emptyWorkspace,parseWorkspace,saveExperiment} from '../src/engine/workspace.ts'
import {startTrial,parseForm,previewForm,applyForm} from '../src/engine/protocol.ts'
import {readFile} from '../src/io/open.ts'
import {buildReview} from '../src/io/report.ts'
const src={file:'result.csv',size:602,sha:'a'.repeat(64)}
function plan(){
  const w=emptyWorkspace()
  w.saved.push(saveExperiment(w.draft,'earlier',''))
  const p=startTrial(w,'test','教学基准 · 首块写入到末结果',false)
  assert.equal(p.experiments.length,3)
  const csv=p.text.replace('K128 N32,,,,,','K128 N32,528,500,528,410,')
    .replace('K128 N32,,,,,','K128 N32,656,500,538,410,')
  return {p,csv}
}
test('measurement sheet links only its own snapshots and leaves blank rows untouched',async()=>{
  const {p,csv}=plan()
  const parsed=await readFile(new File([csv],'run.csv'))
  assert.equal(parsed.type,'protocol')
  const trial=applyForm(p.w,parsed.rows,src)
  const w=parseWorkspace(JSON.parse(JSON.stringify(trial.w)))
  const result=reviews(w)
  assert.equal(result.length,2)
  assert.equal(result[0].s.draft.config.shape.m,5);assert.equal(result[0].flipped,true)
  assert.equal(result[1].state,'原值吻合')
  assert.ok(!result.some(v=>v.s.name==='earlier'))
  assert.throws(()=>applyForm(w,parsed.rows,src),/没有新增/)
})
test('filling later rows does not re-alert unchanged cases, changed conditions and replicate tags are retained',()=>{
  const {p,csv}=plan()
  const first=applyForm(p.w,parseForm(csv),src)
  const updated=csv.replace('K128 N32,,,,,','K128 N32,784,500,536,410,')
  const second=applyForm(first.w,parseForm(updated),{...src,sha:'b'.repeat(64)})
  assert.equal(second.entries.length,1)
  assert.equal(reviews(second.w).length,3)
  const changed=updated.replace(',538,410,',',537,410,')
  const third=applyForm(second.w,parseForm(changed),{...src,sha:'c'.repeat(64)})
  assert.equal(third.entries.length,1)
  assert.equal(reviews(third.w).length,4)
  const tagged=changed.replace('656,532,,','656,532,run 2,')
  const next=applyForm(third.w,parseForm(tagged),{...src,sha:'d'.repeat(64)})
  assert.equal(next.entries.length,1)
  assert.equal(next.entries[0].memo,'run 2')
})
test('tampered sheet, missing pairs, mismatched conditions and duplicate identifiers are blocked',()=>{
  const {p,csv}=plan()
  assert.throws(()=>parseForm(csv.replace(',528,500,528,',',,500,528,')))
  const wrong=parseForm(csv.replace('GEMM,5,128','GEMM,6,128'))
  assert.equal(previewForm(p.w,wrong)[1].error,'原表条件已变动 · m')
  assert.throws(()=>applyForm(p.w,wrong,src))
  assert.throws(()=>parseForm(csv.replace(p.experiments[1].id,p.experiments[0].id)))
  assert.throws(()=>applyForm(p.w,parseForm(p.text),src))
  const w=emptyWorkspace()
  w.draft.config=preset(3)
  const c=startTrial(w,'conv','@scope',false)
  assert.equal(c.experiments.length,3)
  assert.ok(previewForm(c.w,parseForm(c.text)).every(q=>!q.error))
})
test('shared PSUM ownership and ready/active weight slots at exact boundaries',()=>{
  const s=simulate(preset(3)),p=s.a
  const note=attribution(p,50)
  assert.equal(note.event,'PSUM 写口冲突');assert.match(note.owner,/槽 1 · 块 2/)
  assert.equal(note.remaining,16);assert.equal(note.until,66)
  assert.equal(bankState(p,50,1).state,'writing')
  assert.equal(bankState(p,66,1).state,'ready')
  assert.equal(attribution(p,66).event,'写回 PSUM')
  assert.equal(bankState(p,130,1).state,'using')
  assert.equal(inspect(s.b,50).event,'写回 PSUM')
})
test('each active clock belongs to an event with a future end, including collapsed zero vectors and tails',()=>{
  for(let n=0;n<8;n++){
    const c=preset(n)
    for(const k of ['a','b']){
      const check=p=>{
        for(let t=0;t<p.summary.cycles;t+=Math.max(1,Math.floor(p.summary.cycles/5000))){
          const event=attribution(p,t)
          assert.ok(event.remaining>0&&event.until<=p.summary.cycles,JSON.stringify(event))
          assert.equal(cycleAt(t*1000/p.p.freq,p),t)
        }
        assert.equal(attribution(p,p.summary.cycles).event,'任务结束')
      }
      check(simulate(c)[k])
      c.shape.zero=100
      c[k].skip='compact'
      check(simulate(c)[k])
    }
  }
})
test('the printable review escapes untrusted markup and preserves units',()=>{
  const w=emptyWorkspace()
  w.draft.config.a.name='<svg onload=alert()>'
  const r=buildReview({draft:w.draft,evidence:[],title:'<script>alert(1)</script>',memo:'</div><img src=x>',at:1})
  assert.doesNotMatch(r.htmlFile,/<script>|<svg |<img /)
  assert.match(r.markup,/&lt;script&gt;/)
  assert.match(r.markdown,/405.487805 MHz/)
})
test('a second implementation in the Python replay script matches 512 deterministic hardware schedules',t=>{
  const configs=[]
  for(let i=0;i<512;i++){
    const c=preset(i%8)
    Object.assign(c.shape,{zero:i*7%101,m:1+(i*137)%211,k:1+(i*7)%131,n:1+(i*19)%134,groups:i%3+1})
    for(const k of ['a','b']){
      const p=c[k]
      Object.assign(p,{dual:!!(i&8),psPort:i%3?'shared':'independent',extra:i%7,ps:i%17,input:i%21,output:i%11,
        repair:i%19,stages:i%9,latency:i%12,flow:(i&16)?'WS':'OS',osWindow:1+i%26,
        skip:['none','compact','gate'][i%3],protection:['none','residue','secded'][Math.floor(i/3)%3]})
    }
    const s=simulate(parseConfig(c))
    configs.push([c,s.a.summary.cycles,s.b.summary.cycles])
  }
  const python='import json,sys\nsys.path.insert(0,"public")\nimport replay\nfor c,a,b in json.load(sys.stdin):\n assert a==replay.counted_ticks(c["shape"],c["a"])\n assert b==replay.counted_ticks(c["shape"],c["b"])\n'
  const result=spawnSync('python',['-X','utf8','-B','-c',python],{input:JSON.stringify(configs),encoding:'utf8',windowsHide:true})
  if(result.error?.code==='ENOENT'){t.skip('Optional Python not installed');return}
  assert.equal(result.status,0,result.stderr)
})
