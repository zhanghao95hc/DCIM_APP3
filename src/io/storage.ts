import {createStore,get,update} from 'idb-keyval'
import {emptyWorkspace,parseWorkspace,type Workspace} from '../engine/workspace.ts'
import {errText,uid} from '../util.ts'

const store=createStore('dcim-crossover-1','workspaces')
const key='dcim-crossover.v1'
type Value={revision:string;body:Workspace}
export type Loaded={initial:Workspace;revision:string|null;issue:string;recovery?:unknown}
export async function readStore(safe=false):Promise<Loaded>{
  let saved:Value|undefined
  try{
    saved=await get<Value>(key,store)
    if(safe)return {initial:emptyWorkspace(),revision:null,issue:'恢复模式 · 不覆盖本地记录',recovery:saved?.body}
    if(!saved)return {initial:emptyWorkspace(),revision:'',issue:''}
    if(!saved.revision)throw new Error('本地版本标记缺失')
    return {initial:parseWorkspace(saved.body),revision:saved.revision,issue:''}
  }catch(e){return {initial:emptyWorkspace(),revision:null,issue:'本地数据未载入 · '+errText(e),recovery:saved}}
}
// Serialize writes and coalesce only changes made while a previous transaction is active.
// Compare the stored revision inside the read-write transaction to detect a second window.
export function writer(start:string|null,onError:(msg:string)=>void){
  let revision=start,latest:Workspace|undefined,running=false
  async function flush(){
    if(running||revision==null)return
    running=true
    document.documentElement.setAttribute('data-saving','')
    try{
      while(latest&&revision!=null){
        const body=latest
        latest=undefined
        const next=uid()
        await update<Value>(key,old=>{
          if((old?.revision||'')!==revision)throw new Error('另一个窗口已更新记录，请先备份当前内容，再重新打开')
          return {revision:next,body}
        },store)
        revision=next
      }
    }catch(e){
      revision=null;onError('自动保存暂停 · '+errText(e))
    }finally{running=false;document.documentElement.removeAttribute('data-saving')}
  }
  return {write:(w:Workspace)=>{latest=w;void flush()},pending:()=>running||!!latest}
}
