import {useState,useEffect,useRef,useMemo,useCallback} from 'react'
import {CheckCircle2,TriangleAlert,X} from 'lucide-react'
import {Chrome,NAV} from './Chrome.tsx'
import type {Page,Modal} from './Chrome.tsx'
import {initial,type Config} from './engine/config.ts'
import {Explore,type ExpTab} from './Explore.tsx'
import {baseRecommendation,challenge,type Scenario} from './engine/analysis.ts'
import type {Boundary} from './engine/boundaries.ts'
import {simulate} from './engine/timing.ts'
import {Inspector} from './Inspector.tsx'
import {Lab,type LabTab,type Scene} from './Lab.tsx'
import {Numbers} from './Numbers.tsx'
import {BenchControls,type NumericTab} from './BenchControls.tsx'
import {Library} from './Library.tsx'
import {Protocol} from './Protocol.tsx'
import {History,type HistoryTab} from './History.tsx'
import {Dialog,IconButton,Message} from './ui.tsx'
import {ImportDialog,type ImportResult} from './Import.tsx'
import {SaveDialog,ReportDialog,Settings} from './Dialogs.tsx'
import {type Workspace,type Draft,type Saved,ensurePortable,withConfig,defaultDraft} from './engine/workspace.ts'
import {reviews} from './engine/review.ts'
import {citeKey} from './io/library.ts'
import {readStore,writer,type Loaded} from './io/storage.ts'
import {fmt,errText} from './util.ts'

function fromHash():Page{
  return NAV.find(([id])=>id===location.hash.slice(1))?.[0]||'lab'
}
export function App(){
  const [loaded,init]=useState<Loaded>()
  useEffect(()=>{
    let live=true
    readStore(new URLSearchParams(location.search).get('safe')==='1').then(l=>{if(live)init(l)})
    return ()=>{live=false}
  },[])
  if(!loaded)return <div role="status" className="fallback">正在打开本地实验…</div>
  return <Studio loaded={loaded}/>
}
function Studio({loaded}:{loaded:Loaded}){
  const [w,set]=useState<Workspace>(loaded.initial),d=w.draft,c=d.config
  const [screen,select]=useState<Page>(fromHash)
  const [mode,tryMode]=useState<Scenario>('original')
  const [lab,labTab]=useState<LabTab>('time')
  const [exp,expTab]=useState<ExpTab>('scan')
  const [num,numTab]=useState<NumericTab>('int')
  const [mobile,show]=useState(false)
  const [modal,popup]=useState<Modal>()
  const [target,focus]=useState<string>()
  const alerts=useMemo(()=>reviews(w),[w.saved,w.seen,w.evidence])
  const pending=alerts.filter(row=>!row.seen).length
  const [log,logTab]=useState<HistoryTab>(pending?'reviews':'saved')
  const [selected,schedule]=useState<Boundary>()
  const [report,paper]=useState<Saved>()
  const [article,visit]=useState<string>()
  const [fromFile,requested]=useState<File>()
  const [rev,recreate]=useState(0)
  const [toast,notice]=useState('')
  const [problem,fail]=useState(loaded.issue)
  const [banner,warn]=useState(!!loaded.issue)
  const storage=useMemo(()=>writer(loaded.revision,msg=>{fail(msg);warn(true)}),[loaded.revision])
  const last=useRef(w)
  const timeout=useRef<number>(0)
  const notify=useCallback((message:string)=>{
    window.clearTimeout(timeout.current)
    notice(message)
    timeout.current=window.setTimeout(()=>notice(''),4800)
  },[])
  useEffect(()=>()=>window.clearTimeout(timeout.current),[])
  useEffect(()=>{if(w!==last.current){last.current=w;storage.write(w)}},[w,storage])
  const calculation=useMemo(()=>{
    try{
      const base=simulate(c)
      const use=screen==='lab'?mode:'original'
      const next=challenge(c,base)[use]??c
      const scene:Scene={draft:c,c:next,base,sim:next===c?base:simulate(next),mode:next===c?'original':use}
      return {scene}
    }catch(e){return {error:errText(e)}}
  },[c,mode,screen])
  const scene=calculation.scene
  const effective=useMemo(()=>scene&&scene.c!==c?withConfig(d,scene.c):d,[scene,d,c])
  const change=(updates:Partial<Draft>)=>set(old=>({...old,draft:{...old.draft,...updates}}))
  const replace=(cfg:Config)=>{
    set(old=>({...old,draft:withConfig(old.draft,cfg)}))
    tryMode('original')
  }
  const close=useCallback(()=>{popup(undefined);schedule(undefined);paper(undefined);requested(undefined)},[])
  const open=useCallback((v:Modal)=>{show(false);paper(undefined);requested(undefined);popup(v)},[])
  const go=useCallback((p:Page)=>{
    select(p);show(false);tryMode('original');focus(undefined);visit(undefined)
    if(p==='history')logTab(pending?'reviews':'saved')
    if(location.hash!=='#'+p)history.replaceState(null,'','#'+p)
  },[pending])
  useEffect(()=>{
    const hash=()=>go(fromHash())
    const media=matchMedia('(min-width: 901px)')
    const resize=()=>{if(media.matches)show(false)}
    const keys=(e:KeyboardEvent)=>{
      if(document.querySelector('dialog[open]')||e.defaultPrevented||e.isComposing)return
      if(e.key==='Escape'){show(false);notice('');return}
      const k=e.key.toLowerCase()
      if(e.altKey&&/^[1-5]$/.test(k)){e.preventDefault();go(NAV[Number(k)-1][0]);return}
      if(e.key==='F1'){e.preventDefault();open('settings');return}
      if((e.ctrlKey||e.metaKey)&&['s','p','o'].includes(k)){
        e.preventDefault();open(k==='s'?'save':k==='o'?'import':'report')
      }
    }
    const drag=(e:DragEvent)=>{if(e.dataTransfer?.types.includes('Files'))e.preventDefault()}
    const drop=(e:DragEvent)=>{
      e.preventDefault()
      if(document.querySelector('dialog[open]'))return
      const f=e.dataTransfer?.files[0]
      if(f){open('import');requested(f)}
    }
    window.addEventListener('hashchange',hash);media.addEventListener('change',resize)
    window.addEventListener('keydown',keys);window.addEventListener('dragover',drag);window.addEventListener('drop',drop)
    return ()=>{
      window.removeEventListener('hashchange',hash);media.removeEventListener('change',resize)
      window.removeEventListener('keydown',keys);window.removeEventListener('dragover',drag);window.removeEventListener('drop',drop)
    }
  },[go,open])
  function restore(draft:Draft,msg:string){
    change(draft);recreate(v=>v+1);labTab('time');go('lab');close();notify(msg)
  }
  function commit(r:ImportResult){
    ensurePortable(r.w)
    set(r.w);close();notify(r.message);recreate(v=>v+1)
    if(r.action==='source'){
      go('history')
      const row=reviews(r.w).find(v=>v.e.id===r.focus)
      logTab(row?'reviews':'evidence');focus(row?.id||r.focus)
    }else if(r.action==='merge'){go('history');logTab('saved')}
    else if(r.action==='numeric'){go('numbers');numTab('int')}
    else if(r.action==='load'){go('lab');labTab('time')}
    else{go('explore');expTab('batch')}
  }
  const numbers=scene?{value:d.bench,set:(bench:Draft['bench'])=>change({bench}),tab:num,setTab:numTab,sim:scene.base,openLab:()=>go('lab')}:null
  const editor={mobile,close:()=>show(false)}
  const inspector=screen==='history'||screen==='library'?undefined:screen==='numbers'&&numbers?<BenchControls key={num} {...editor} {...numbers}/>:<Inspector key={rev} {...editor} c={c} change={replace}/>
  const inspectorUI=inspector&&mobile?<div className="sheet-cover" onClick={e=>{if(e.target===e.currentTarget)show(false)}}>{inspector}</div>:inspector
  const info=screen==='history'?`${w.saved.length} 项实验　·　${pending} 项待复核　·　${w.evidence.length} 条来源`:
    screen==='library'?`${d.pins.length} 条引用　·　本机文献对照　·　请核对来源与工况`:
    screen==='numbers'?`独立数值验证　·　随机种子 ${d.bench.seed}　·　草稿已关联当前宏`:
    !scene?'请修正输入参数':`INT${c.shape.bits}　·　${fmt(scene.sim.a.summary.count)} 个 A 权重块　·　模型估算${pending?'　·　'+pending+' 项待复核':''}`
  return <>
    <Chrome page={screen} go={go} open={open} params={()=>show(true)} storeState={problem?'本地保存受限 · 查看设置':''} headline={info} inspector={inspectorUI}>
      {screen==='history'?<History key={rev} w={w} set={set} restore={restore} open={open} tab={log} go={logTab} focus={target} target={focus} rows={alerts}
        report={s=>{paper(s);popup('report')}} visit={id=>{go('library');visit(id)}} notify={notify}/>:
      screen==='library'?<Library pins={d.pins} initialId={article} setPins={pins=>change({pins})} apply={(k,item)=>{
        if(!item.mhz)return
        const pins=d.pins.some(x=>citeKey(x)===citeKey(item))?d.pins:[...d.pins,item]
        const freq=Math.round(item.mhz*1000)/1000
        change({config:{...c,[k]:{...c[k],freq}},pins,origins:{...d.origins,[k]:`文献试算 ${item.id} 第 ${item.row+1} 个工作点 · ${item.mode}`}})
        go('lab');notify('已引用工作点。'+k.toUpperCase()+' 频率为文献试算值，请核对口径。')
      }}/>:
      !scene?<div className="invalid-config"><h2><TriangleAlert size={22}/>当前参数无法排程</h2>
        <Message error>{calculation.error}</Message><p>调整实验参数后自动重新计算。</p>
        <button onClick={()=>replace(initial())}>恢复默认宏参数</button></div>:
      screen==='numbers'&&numbers?<Numbers key={rev} {...numbers} c={c} openInput={()=>open('import')}/>:
      screen==='explore'?<Explore key={rev} arrange={pair=>{schedule(pair);open('plan')}} c={c} sim={scene.base} tab={exp} setTab={expTab} load={cfg=>{replace(cfg);labTab('time');go('lab')}} scan={d.scan} setScan={scan=>change({scan})}
        batchText={d.batchText} setBatch={batchText=>change({batchText})} study={d.study} adjust={changes=>change({study:{...d.study,...changes}})}/>:
      <Lab key={rev} arrange={()=>{schedule(undefined);open('plan')}} study={d.study} adjust={changes=>change({study:{...d.study,...changes}})} scene={scene} tab={lab} setTab={labTab} tryMode={tryMode} explore={()=>{change({...effective,scan:baseRecommendation(scene.c,scene.sim)});expTab('scan');go('explore')}} exportReport={()=>open('report')} change={replace}/>}
    </Chrome>
    {toast&&<div className="toast" role="status"><CheckCircle2 size={19}/>{toast}<IconButton label="关闭提示" onClick={()=>notice('')}><X size={16}/></IconButton></div>}
    {modal==='import'&&<ImportDialog w={w} close={close} start={fromFile} commit={commit}/>}
    {modal==='plan'&&<Protocol selected={selected} w={{...w,draft:effective}} close={close} commit={(next,msg)=>{set({...next,draft:{...d,condition:next.draft.condition}});close();notify(msg)}}/>}
    {modal==='save'&&<SaveDialog d={effective} preview={effective!==d} close={close} commit={s=>{
      if(w.saved.length>=1500)throw new Error('工作区已达 1,500 项实验上限，请先备份并移除不再使用的记录')
      const next={...w,saved:[s,...w.saved],draft:{...d,condition:s.draft.condition}}
      ensurePortable(next)
      set(next)
      close();notify('已保存实验　'+s.name)
    }}/>}
    {modal==='report'&&<ReportDialog w={w} d={report?.draft??effective} saved={report} close={close}/>}
    {modal==='settings'&&<Settings w={w} issue={problem} recovery={loaded.recovery} close={close} startImport={()=>open('import')}
      reset={()=>restore(defaultDraft(),'已重置草稿，保留历史实验')} overview={()=>{go('lab');labTab('time');close()}}/>}
    {banner&&<Dialog title="当前工作区暂时无法自动保存" close={()=>warn(false)}
      footer={<><button onClick={()=>warn(false)}>知道了</button><button className="primary" onClick={()=>{warn(false);open('settings')}}>设置与备份</button></>}>
      <Message error>{problem}</Message><p>本次未保存的编辑可通过工作区备份导出。已有本机数据不会被覆盖。</p>
    </Dialog>}
  </>
}
