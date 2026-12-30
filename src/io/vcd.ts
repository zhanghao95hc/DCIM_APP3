import type {Slot} from '../engine/config.ts'
import {fmt} from '../util.ts'
import {note,singleReading} from './evidence.ts'

type Signal={name:string;id:string}
export type VCD={signals:Signal[];tickNs:number|null;body:string}
export type Selection={
  clock:string;start:string;done:string;valid:string;ready:string;stall:string
  sample:'before'|'after';inclusive:boolean
}
const possible=(s:Signal[],re:RegExp)=>s.filter(v=>re.test(v.name.split('.').at(-1)!)).sort((a,b)=>a.name.length-b.name.length)[0]?.id||''
export function parseVCD(text:string):VCD{
  if(text.length>48*1024*1024)throw new Error('VCD 超过 48 MiB，请截取相关时间窗')
  const end=/\$enddefinitions\s+\$end\b/i.exec(text)
  if(!end)throw new Error('未找到 VCD 的 $enddefinitions')
  const header=text.slice(0,end.index)
  const stack:string[]=[],signals:Signal[]=[]
  let tickNs:number|null=null
  for(const item of header.matchAll(/\$(scope|upscope|timescale|var|comment|date|version)\b([\s\S]*?)\$end(?=\s|$)/gi)){
    const data=item[2].trim(),arr=data.split(/\s+/)
    switch(item[1].toLowerCase()){
      case 'scope':if(stack.length>100)throw new Error('VCD 层级过深')
        stack.push(arr[1]||'?');break
      case 'upscope':stack.pop();break
      case 'timescale':{
        const res=/^(\d+)\s*(s|ms|us|ns|ps|fs)$/i.exec(data)
        if(res){
          const mult:Record<string,number>={s:1e9,ms:1e6,us:1e3,ns:1,ps:.001,fs:1e-6}
          tickNs=Number(res[1])*mult[res[2].toLowerCase()]
          if(!(tickNs>0&&Number.isFinite(tickNs)))tickNs=null
        }break
      }
      case 'var':
        if(arr[1]==='1'&&arr[2]&&arr[3]&&arr[0]!=='real'){
          if(signals.length>=60000)throw new Error('单比特信号过多，请只导出时钟和接口握手信号')
          signals.push({id:arr[2],name:[...stack,...arr.slice(3)].join('.').replace('.[','[').slice(0,200)})
        }
    }
  }
  if(!signals.length)throw new Error('没有可用于边沿计数的标量信号')
  return {signals,tickNs,body:text.slice(end.index+end[0].length)}
}
export function guessSignals(v:VCD):Selection{
  const s=v.signals
  const begin=possible(s,/^(?:ap_|i_|in_|req_)?(?:start|launch|go|begin|kick|issue)(?:_i)?$/i)
  const done=possible(s,/^(?:ap_|o_|out_|res_)?(?:done|finish|complete|end)(?:_o)?$/i)
  return {clock:possible(s,/^(?:[a-z]+_)?(?:clk|clock)(?:_i)?$/i),start:begin&&done?begin:'',done:begin&&done?done:'',
    valid:possible(s,/^(?:out_|o_|resp_|result_|m_)?valid(?:_o)?$/i),ready:possible(s,/^(?:out_|o_|resp_|result_|m_)?ready(?:_i)?$/i),
    stall:possible(s,/^(?:[a-z]+_)?(?:stall|wait|blocked|backpressure)$/i),sample:'after',inclusive:false}
}
type Edge={t:number;start:string;done:string;valid:string;ready:string;stall:string}
export type Window={lo:number;hi:number}
export function sampleVCD(v:VCD,s:Selection){
  if(!s.clock)throw new Error('请选择时钟信号')
  if(Boolean(s.start)!==Boolean(s.done))throw new Error('请同时选择开始和完成信号，或均留空以统计整个时段')
  const ids=[s.clock,s.start,s.done,s.valid,s.ready,s.stall].filter(Boolean)
  if(new Set(ids).size!==ids.length)throw new Error('同一信号不能同时作为多种接口角色')
  const interested=new Set(ids),values=new Map<string,string>()
  const get=(id:string)=>id?values.get(id)??'x':'-'
  const edges:Edge[]=[]
  let t=0,rising=false,previous:Edge|undefined
  function snapshot():Edge{return {t,start:get(s.start),done:get(s.done),valid:get(s.valid),ready:get(s.ready),stall:get(s.stall)}}
  function flush(){
    if(rising&&get(s.clock)==='1'){
      if(edges.length>=600000)throw new Error('VCD 超过 60 万个时钟边沿，请截取一次任务')
      edges.push(s.sample==='before'&&previous?previous:snapshot())
    }
    rising=false;previous=undefined
  }
  const put=(id:string,bit:string)=>{
    if(!interested.has(id))return
    if(!previous&&s.sample==='before')previous=snapshot()
    if(id===s.clock&&get(id)==='0'&&bit==='1')rising=true
    values.set(id,bit.toLowerCase())
  }
  // Group all changes sharing a timestamp to avoid dependence on dump order.
  const tokens=v.body.matchAll(/\S+/g)
  let skip=false
  for(const x of tokens){
    const token=x[0]
    if(skip){if(token==='$end')skip=false;continue}
    if(token==='$comment'){skip=true;continue}
    if(token.startsWith('#')){
      const next=Number(token.slice(1))
      if(!Number.isSafeInteger(next)||next<t||!/^\d+$/.test(token.slice(1)))throw new Error('VCD 时间戳无效或超出精确整数范围')
      if(next!==t){flush();t=next}
    }else if(/^[01xXzZ]/.test(token))put(token.slice(1),token[0])
    else if(/^[bBrRsS]/.test(token)){
      const id=tokens.next().value?.[0]
      if(id&&/^[bB][01xXzZ]$/.test(token))put(id,token[1])
    }
  }
  flush()
  if(edges.length<2)throw new Error('至少需要两个明确的时钟 0→1 上升沿')
  const windows:Window[]=[]
  let incomplete=false,overlaps=0
  if(!s.start)windows.push({lo:0,hi:edges.length-1})
  else{
    let lo=-1
    for(let i=0;i<edges.length;i++){
      if(edges[i].start==='1'&&(i===0||edges[i-1].start!=='1')){
        if(lo>=0)overlaps++
        else lo=i
      }
      if(lo>=0&&edges[i].done==='1'&&(i===0||edges[i-1].done!=='1')){
        if(i>lo||s.inclusive)windows.push({lo,hi:i})
        lo=-1
      }
    }
    incomplete=lo>=0
    if(!windows.length)throw new Error('没有完整的开始到完成窗口。请核对信号、采样相位和计数边界')
  }
  return {edges,windows,overlaps,incomplete}
}
export function vcdNote(v:VCD,s:Selection,data:ReturnType<typeof sampleVCD>,index:number,side:Slot){
  const {edges,windows,incomplete,overlaps}=data
  const win=windows[index]
  if(!win)throw new Error('未选中有效窗口')
  const {lo,hi}=win,count=hi-lo+Number(s.inclusive)
  const t0=edges[lo].t,t1=edges[hi].t
  let min=Infinity,max=0,back=0,stall=0,same=0,unknown=0,uncertain=0
  for(let i=lo;i<=hi;i++){
    const e=edges[i]
    if(i!==lo){const dt=e.t-edges[i-1].t;min=Math.min(min,dt);max=Math.max(max,dt)}
    if(/[xz]/.test(e.start+e.done))uncertain++
    if(i>=lo+count)break
    if(/[xz]/.test(e.valid+e.ready+e.stall))unknown++
    const held=e.valid==='1'&&e.ready==='0'
    if(held)back++
    if(e.stall==='1'){stall++;if(held)same++}
  }
  const ticks=hi-lo
  const stable=ticks>0&&min===max
  const measured=stable&&v.tickNs?1000/(min*v.tickNs):null
  const clock=measured&&measured<=100000&&measured>=.001?Math.round(measured*1000)/1000:null
  const x=side.toUpperCase(),get=(id:string)=>v.signals.find(q=>q.id===id)?.name||'—'
  const n=note('vcd',x+' · RTL 上升沿计数',`${get(s.clock)} · #${t0} → #${t1} · 窗口 ${index+1}/${windows.length}`)
  n.values=singleReading(side,count,clock)
  n.summary=`${x} 共 ${fmt(count)} 拍 · `+(clock?fmt(clock,3)+' MHz 仿真时钟':'未绑定单一频率')
  n.details=[['时钟',get(s.clock)],['开始 / 完成',get(s.start)+' → '+get(s.done)],
    ['采样时刻',s.sample==='before'?'上升沿前':'同一时刻所有更新后'],['计数边界',s.inclusive?'首尾都计入':'含开始，不含完成'],
    ['时间刻度 ns',v.tickNs?String(v.tickNs):'未给出'],['时钟周期范围 · 刻度',ticks?min+' – '+max:'—'],
    ['两沿时间差 ns',v.tickNs?fmt((t1-t0)*v.tickNs,8):'—'],['回压信号',get(s.valid)+' / '+get(s.ready)],['停顿信号',get(s.stall)],
    ['valid 且 !ready 拍数',s.valid&&s.ready?String(back):'—'],['stall 拍数',s.stall?String(stall):'—'],
    ['二者重叠拍数',s.valid&&s.ready&&s.stall?String(same):'—'],['控制 X/Z 拍数',showCount(unknown)],['起止信号 X/Z 拍数',showCount(uncertain)]]
  n.headers=['边沿编号','时间戳','开始','完成','valid','ready','stall']
  const rows=hi-lo+1
  for(let i=lo;i<=hi;i++){
    if(rows>512&&i===lo+256)i=hi-255
    const e=edges[i]
    n.rows.push([String(i),String(e.t),e.start,e.done,e.valid,e.ready,e.stall])
  }
  n.warning=[!s.start?'未选起止信号，统计全文件首末时钟上升沿。':'',
    incomplete?'末尾有未完成的窗口。':'',overlaps?'存在重叠请求，首个开始配对首次完成，不能区分并发事务。':'',
    !stable?'周期不一致或无法识别，保留拍数，不推断频率。':'',uncertain?'起止信号含 X/Z，不接受为时序复核依据。':'',
    rows>512?'仅保留首尾各 256 个边沿的预览。':'','握手与停顿可以重叠，均未追加到总拍数。仿真时钟不代表 Fmax。'].filter(Boolean).join(' ')
  return {n,block:uncertain>0||overlaps>0||(!stable&&ticks>1)}
}
const showCount=(n:number)=>String(n)
