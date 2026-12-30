import {geometry} from './config.ts'
import type {Config,Chip,Geometry,Shape,Slot} from './config.ts'

// A tile occupies one weight bank. 'ready' is the instant its weights are present
// AND the previous tile has released the datapath. 'span' goes to the next ready.
// All micro-events are offsets in cycles relative to ready. Durations are integers.
export interface Block {
  rows:number; cols:number; vectors:number; issued:number; zeros:number
  read:number; feed:number; first:number; step:number; core:number; pipe:number; index:number
  issue:number; done:number; nextLoad:number; postStart:number; post:number; output:number
  end:number; span:number
  xBytes:number; rBytes:number; wBytes:number; yBytes:number; metaBytes:number
}
type Layout = {s:Shape; p:Chip; g:Geometry; kt:number; nt:number; mt:number; window:number; count:number; payload:number; stored:number; load:number}
const ceil = Math.ceil
const transfer=(bytes:number,rate:number)=>rate?ceil(bytes/rate):0
const bytes=(bits:number)=>ceil(bits/8)

function layout(s:Shape,p:Chip):Layout {
  const g=geometry(s)
  const kt=ceil(g.k/p.rows), nt=ceil(g.n/p.cols)
  const window=p.flow==='OS'?Math.min(g.m,p.osWindow):g.m
  const mt=ceil(g.m/window), count=g.groups*nt*mt*kt
  const payload=bytes(p.rows*p.cols*s.bits)
  const stored=payload+(p.protection==='secded'?ceil(payload/8):0)
  const load=ceil(stored/p.write)
  return {s,p,g,kt,nt,mt,window,count,payload,stored,load}
}
function plan(l:Layout,ki:number,mi:number,ni:number):Block {
  const {s,p,g,kt,window,load}=l
  const rows=Math.min(p.rows,g.k-ki*p.rows),cols=Math.min(p.cols,g.n-ni*p.cols)
  const vectors=Math.min(window,g.m-mi*window)
  // A declared fraction of complete K-slice vectors is zero. No probabilistic
  // conversion from scalar sparsity. Dense logical outputs are always preserved.
  const zeros=Math.max(0,Math.min(vectors,Math.floor(g.m*s.zero/100)-mi*window))
  const compact=p.skip==='compact'
  const issued=vectors-(compact?zeros:0)
  const metaBytes=compact?bytes(vectors):0
  const index=compact?ceil(vectors/16):0
  const stateBytes=vectors*bytes(cols*g.acc)
  const rBytes=ki>0?stateBytes:0, wBytes=ki<kt-1?stateBytes:0, yBytes=ki===kt-1?stateBytes:0
  const read=p.flow==='WS'?transfer(rBytes,p.ps):0
  const post=p.flow==='WS'?transfer(wBytes,p.ps):0
  const output=transfer(yBytes,p.output)
  const xv=bytes(rows*s.bits)
  const xBytes=xv*issued
  const feed=issued?transfer(xv,p.input):0
  const step=Math.max(feed,p.ii)
  const first=Math.max(p.latency,p.ii)+p.stages+(p.protection==='none'?0:1)
  const pipe=issued?first:0
  const issue=Math.max(read,feed+index)
  const core=issued?(issued-1)*step+pipe:0
  const done=issue+core
  // WS combined port uses non-preemptive weight bursts. In single-slot mode
  // a PSUM write already waiting gets priority before the next weight burst.
  const shared=p.psPort==='shared'&&p.flow==='WS'
  const nextLoad=p.dual?issue:done+(shared?post:0)
  const postStart=shared&&post&&p.dual?Math.max(done,nextLoad+load):done
  const end=postStart+post+output
  const span=Math.max(end,nextLoad+load)
  return {rows,cols,vectors,issued,zeros,read,feed,first,step,core,pipe,index,issue,done,nextLoad,postStart,post,
    output,end,span,xBytes,rBytes,wBytes,yBytes,metaBytes}
}
function counters(){
  return {prefill:0,body:0,pipe:0,starved:0,conflict:0,psumWrite:0,drain:0,loadWait:0,extra:0,repair:0}
}
export type Ledger = ReturnType<typeof counters>
function traffic(){
  return {weights:0,activations:0,psumRead:0,psumWrite:0,output:0,metadata:0}
}
export type Traffic=ReturnType<typeof traffic>
export type Tile=Block & {id:number;group:number;ki:number;mi:number;ni:number;startM:number;
  ready:number;writeStart:number;writeEnd:number;bank:number;finish:number;until:number}
type Run = {count:number; base:number; ticks:number; first:number; span:number; children?:Run[]; block?:Block}

// Repeated full groups / columns / M windows / K runs are compressed exactly.
// The number of event templates is independent of matrix size. The last tile
// has no subsequent prefetch and its virtual overlap is removed from the total.
function repeat(total:number, exceptionalFirst:boolean, make:(first:number,repeat:number)=>Run):Run[] {
  if(total<=1)return [make(0,1)]
  const out:Run[]=[]
  const offset=exceptionalFirst?1:0
  if(offset)out.push(make(0,1))
  if(total>1+offset)out.push(make(offset,total-1-offset))
  out.push(make(total-1,1))
  return out
}
// Both mappings consume precisely the same zero prefix. Split at the two
// boundaries of the one partially sparse OS window, independent of K and N.
function windows(l:Layout,make:(first:number,times:number)=>Run){
  const cut=Math.floor(Math.floor(l.g.m*l.s.zero/100)/l.window)
  const edges=Array.from(new Set([0,cut,cut+1,l.mt-1,l.mt])).filter(x=>x>=0&&x<=l.mt).sort((a,b)=>a-b)
  return edges.slice(0,-1).map((from,i)=>make(from,edges[i+1]-from))
}
function nest(first:number,times:number,children:Run[]):Run{
  const count=children.reduce((sum,x)=>sum+x.count,0)
  const span=children.reduce((sum,x)=>sum+x.ticks,0)
  return {first,count:count*times,base:count,span,ticks:span*times,children}
}
function locate(run:Run,id:number,base:number):{block:Block;ready:number} {
  const iter=Math.floor(id/run.base)
  let offset=id-iter*run.base
  base+=iter*run.span
  if(run.block)return {block:run.block,ready:base}
  for(const child of run.children!){
    if(offset<child.count)return locate(child,offset,base)
    offset-=child.count; base+=child.ticks
  }
  throw new Error('排程索引越界')
}
export function makePlan(s:Shape,p:Chip){
  const l=layout(s,p),{g,kt,mt,nt,count,load}=l
  const time=counters(), io=traffic()
  let issued=0, switched=0, vectorCount=0
  function leaf(ki:number,mi:number,ni:number,times:number,outer:number):Run{
    const b=plan(l,ki,mi,ni)
    const mult=times*outer
    time.prefill+=mult*b.issue
    time.body+=mult*Math.max(0,b.issued-1)*p.ii
    time.pipe+=mult*b.pipe
    time.starved+=mult*Math.max(0,b.issued-1)*(b.step-p.ii)
    time.conflict+=mult*(b.postStart-b.done)
    time.psumWrite+=mult*b.post
    time.drain+=mult*b.output
    time.loadWait+=mult*(b.span-b.end)
    io.weights+=mult*l.stored
    io.activations+=mult*b.xBytes
    io.psumRead+=mult*b.rBytes
    io.psumWrite+=mult*b.wBytes
    io.output+=mult*b.yBytes
    io.metadata+=mult*b.metaBytes
    issued+=mult*b.issued
    switched+=mult*(p.skip==='gate'?b.vectors-b.zeros:b.issued)*b.rows*b.cols
    vectorCount+=mult*b.vectors
    return {first:ki,count:times,base:1,span:b.span,ticks:b.span*times,block:b}
  }
  const root=nest(0,g.groups,repeat(nt,false,(ni,nTimes)=>
    nest(ni,nTimes,windows(l,(mi,mTimes)=>
      nest(mi,mTimes,repeat(kt,true,(ki,kTimes)=>leaf(ki,mi,ni,kTimes,g.groups*mTimes*nTimes)))
    ))
  ))
  const last=locate(root,count-1,load)
  const activeCycles=last.ready+last.block.end
  const repair=p.protection==='none'?0:p.repair
  const cycles=activeCycles+p.extra+repair
  if(!Number.isSafeInteger(cycles)||cycles>9e12)throw new Error('排程过长，请拆分为多组实验')
  time.loadWait+=load-(last.block.span-last.block.end)
  time.extra=p.extra; time.repair=repair
  if(Object.values(time).reduce((a,b)=>a+b)!==cycles)throw new Error('时间分解不一致')
  const usedState=kt>1?l.window*bytes(Math.min(g.n,p.cols)*g.acc):0
  const weightStorage=l.stored*(p.dual?2:1)
  const memory=weightStorage+usedState
  const violations:string[]=[]
  if(g.acc<g.minimum)violations.push(`累加器仅 ${g.acc} b，完整有符号范围需 ${g.minimum} b`)
  if(p.memory&&memory>p.memory)violations.push(`存储超出预算 ${memory-p.memory} B`)
  const ns=cycles*1000/p.freq
  const metrics=estimate(l,io,time,ns,memory,switched,issued)
  const summary={g,kt,nt,mt,count,load,window:l.window,stored:l.stored,payload:l.payload,
    activeCycles,cycles,ns,usedState,weightStorage,memory,violations,vectorCount,issued,switched,
    occupancy:g.macs/(vectorCount*p.rows*p.cols),tops:2*g.macs/(ns*1000),time,io,...metrics}
  function tileAt(id:number):Tile{
    id=Math.max(0,Math.min(count-1,Math.floor(id)))
    const {block:b,ready}=locate(root,id,load)
    const prev=id?locate(root,id-1,load):null
    const writeStart=prev?prev.ready+prev.block.nextLoad:0
    const group=Math.floor(id/(kt*mt*nt)), ki=id%kt,mi=Math.floor(id/kt)%mt,ni=Math.floor(id/(kt*mt))%nt
    return {...b,id,group,ki,mi,ni,startM:mi*l.window,ready,writeStart,writeEnd:writeStart+load,
      bank:p.dual?id%2:0,finish:ready+b.end,until:id<count-1?ready+b.span:activeCycles}
  }
  function idAt(cycle:number){
    let lo=0,hi=count
    while(lo<hi){
      const mid=Math.floor((lo+hi)/2)
      if(locate(root,mid,load).ready<=cycle)lo=mid+1
      else hi=mid
    }
    return Math.max(0,lo-1)
  }
  return {p,s,summary,tileAt,idAt}
}
export type Plan = ReturnType<typeof makePlan>
export type Summary=Plan['summary']
function estimate(l:Layout,io:Traffic,time:Ledger,ns:number,memory:number,switched:number,issued:number){
  const {p,g,s}=l,c=p.costs
  const factor={ '6T':1,'8T':8/6,'Latch':2.5 }[p.cell]
  const tree=p.tree==='compressor'?0.84:1
  const parallel=Math.ceil(s.bits/p.ii)
  const protect=p.protection==='none'?1:p.protection==='secded'?1.06:1.12
  const area={
    cell:memory*8*c.bitArea*factor,
    multiplier:p.rows*p.cols*parallel*s.bits/8*c.laneArea,
    tree:(p.rows-1)*p.cols*(2*s.bits+Math.ceil(Math.log2(p.rows)))/8*c.treeArea*tree,
    register:p.cols*g.acc*(p.stages+1)*c.bitArea*2.5,
    periphery:c.fixedArea*(1+p.write/64+(p.input+p.output+p.ps)/256+(p.dual?0.1:0)+(p.skip==='compact'?0.12:0))*protect
  }
  const cycles=Object.values(time).reduce((a,b)=>a+b,0)
  const link=io.weights+io.activations+io.metadata+io.output+(p.flow==='WS'?io.psumRead+io.psumWrite:0)
  const macWork=switched*(s.bits/8)**2*tree*protect
  const energy={
    mac:macWork*c.mac, weights:io.weights*c.weight, activations:(io.activations+io.metadata)*c.activation,
    psum:(io.psumRead+io.psumWrite)*c.psum*(p.flow==='OS'?0.25:1), output:io.output*c.writeback,
    link:link*c.link,clock:cycles*c.clock,leak:ns*c.idle
  }
  const totalPJ=Object.values(energy).reduce((a,b)=>a+b,0)
  const mm2=Object.values(area).reduce((a,b)=>a+b,0)/1e6
  return {energy,totalPJ,area,mm2,link,macWork,ee:totalPJ>0?2*g.macs/totalPJ:null,
    density:mm2>0?2*g.macs/(ns*1e3*mm2):null,issuedMac:issued*p.rows*p.cols}
}
export function compareClocks(ca:number,fa:number,cb:number,fb:number) {
  const ka=Math.round(fa*1000),kb=Math.round(fb*1000)
  if(!(Number.isSafeInteger(ca)&&Number.isSafeInteger(cb)&&ca>0&&cb>0&&ka>0&&kb>0))
    throw new Error('拍数或时钟无效')
  const cross=BigInt(ca)*BigInt(kb)-BigInt(cb)*BigInt(ka)
  const winner:Slot|null=cross>0n?'b':cross<0n?'a':null
  const denom=BigInt(winner==='b'?ka:kb),mag=cross<0n?-cross:cross
  const margin=mag/denom
  const gap=Number(mag)*1e6/(ka*kb)
  const ta=ca*1e6/ka, tb=cb*1e6/kb
  return {winner,gap,percent:gap/Math.max(ta,tb)*100,budget:Number(margin),loss:Number(margin+1n),
    tieAtLimit:mag%denom===0n, bMHz:cb*ka/ca/1000,aMHz:ca*kb/cb/1000,ta,tb}
}
export type Verdict=ReturnType<typeof compareClocks>
export function simulate(c:Config){
  const a=makePlan(c.shape,c.a),b=makePlan(c.shape,c.b)
  const issues=[...a.summary.violations.map(t=>'A '+t),...b.summary.violations.map(t=>'B '+t)]
  const delta=compareClocks(a.summary.cycles,c.a.freq,b.summary.cycles,c.b.freq)
  return {a,b,delta,issues}
}
export type Simulation=ReturnType<typeof simulate>
export function inspect(plan:Plan,cycle:number) {
  const {summary:r,tileAt,idAt,p}=plan
  cycle=Math.max(0,Math.floor(cycle))
  const id=idAt(cycle),tile=tileAt(id),next=id+1<r.count?tileAt(id+1):null
  const t=cycle-tile.ready
  const writing=[tile,next].find(w=>w&&cycle>=w.writeStart&&cycle<w.writeEnd)||null
  const span=t-tile.issue
  const running=span>=0&&t<tile.done
  const vec=running?Math.min(tile.issued-1,Math.floor(span/tile.step)):-1
  const phase=vec<0?-1:span-vec*tile.step
  const event=cycle>=r.cycles?'任务结束':cycle>=r.activeCycles+r.time.repair?'额外等待':
    cycle>=r.activeCycles?'保护恢复':t<0||t>=tile.end?'等待权重':
    t<tile.issue?(t<tile.read?'读取 PSUM':t<tile.index?'扫描零索引':'输入预取'):
    running?(phase>=p.ii&&vec<tile.issued-1?'等待输入':phase>=p.ii?'流水排空':'计算'):
    t<tile.postStart?'PSUM 写口冲突':tile.post?'写回 PSUM':'输出结果'
  return {cycle,tile,next,t,writing,vec,phase,event,running}
}
