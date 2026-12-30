import {Bookmark, BookOpen, CircleCheck, Layers2, Monitor, Network, NotebookText, Settings, SlidersHorizontal, Upload} from 'lucide-react'
import {IconButton} from './ui.tsx'
import type {ReactNode} from 'react'

export const NAV=[
  ['lab','宏实验室',Layers2],['explore','架构探索',Network],['numbers','数值验证',CircleCheck],
  ['library','文献对照',BookOpen],['history','实验记录',NotebookText]
] as const
export type Page=typeof NAV[number][0]
export type Modal='save'|'settings'|'import'|'report'|'plan'
export function Chrome({page,go,open,params,headline,children,inspector,storeState}:{
  page:Page;go:(p:Page)=>void;open:(m:Modal)=>void;params:()=>void;headline:ReactNode
  children:ReactNode;inspector?:ReactNode;storeState:string
}){
  return <div className={'shell '+(inspector?'with-side':'full')}>
    <header className="app-header">
      <div className="brand"><svg aria-hidden viewBox="0 0 52 32" width="52" height="32"><path d="M1 27H16V5H36V27H51" fill="none" stroke="currentColor" strokeWidth="5"/></svg>
        <b>临界点</b><span>DCIM Lab</span></div>
      <nav aria-label="主导航">{NAV.map(([id,title,Icon])=>
        <button type="button" key={id} onClick={()=>go(id)} aria-current={page===id?'page':undefined}
          className={page===id?'active':''}><Icon/>{title}</button>)}</nav>
      <div className="app-actions">
        {inspector&&<IconButton label="实验参数" className="mobile-params" onClick={params}><SlidersHorizontal/></IconButton>}
        <button aria-label="导入" onClick={()=>open('import')}><Upload/><span>导入</span></button>
        <button aria-label="保存实验" className="primary" onClick={()=>open('save')}><Bookmark/><span>保存实验</span></button>
        <IconButton label="设置与帮助" onClick={()=>open('settings')}><Settings/></IconButton>
      </div>
    </header>
    {inspector}
    <main className="workspace">{children}</main>
    <footer className="statusbar">
      <div className={storeState?'store-issue':''}><Monitor size={18}/>{storeState||'本地运行'}</div>
      <div>{headline}</div>
    </footer>
  </div>
}
