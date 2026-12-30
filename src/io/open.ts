import {digest} from '../util.ts'
import {FILE_VERSION,parseWorkspace,SINGLE} from '../engine/workspace.ts'
import {parseBatch} from '../engine/explore.ts'
import {parseForm} from '../engine/protocol.ts'
import {type Note,pairCSV,type Source} from './evidence.ts'
import {readCell,readZipReport} from './bitcell.ts'
import {parseVCD} from './vcd.ts'
import {staReport} from './sta.ts'
import {readVectors} from './rtl.ts'
import {parseDelimited} from './csv.ts'
import {unzipSync,strFromU8} from 'fflate'

export type FileView=Awaited<ReturnType<typeof readFile>>
export async function readFile(file:File){
  if(!file.size)throw new Error('文件为空')
  if(file.size>64*1024**2)throw new Error('文件超过 64 MiB，请截取相关结果再导入')
  const buf=await file.arrayBuffer()
  const source:Source={file:file.name,sha:await digest(buf),size:file.size}
  const v=new Uint8Array(buf)
  if(v[0]===80&&v[1]===75&&v[2]===3&&v[3]===4){
    const seen=new Set<string>()
    const files=unzipSync(v,{filter:f=>{
      if(f.name!=='experiment.json'&&f.name!=='sha256.json')return false
      if(seen.has(f.name))throw new Error('复现包内有重复配置或校验表')
      seen.add(f.name)
      if(f.originalSize>(f.name==='sha256.json'?1:64)*1024**2)throw new Error('复现包内配置或校验表过大')
      return true
    }})
    if(files['experiment.json']){
      const manifest=files['sha256.json']
      const body=files['experiment.json']
      if(manifest){
        const checked=JSON.parse(strFromU8(manifest))
        if(await digest(body.slice().buffer)!==checked?.['experiment.json'])throw new Error('实验配置指纹与复现包校验表不符。请核对原始实验，未载入本机工作区。')
      }
      const value=JSON.parse(strFromU8(body))
      return {type:'backup' as const,source,data:parseWorkspace(value),single:value.schema===SINGLE,checked:!!manifest}
    }
    const info=readCell(readZipReport(v))
    return {type:'cell' as const,source,info}
  }
  let text=''
  try{text=new TextDecoder('utf-8',{fatal:true}).decode(buf).trimStart()}
  catch{throw new Error('文件需要使用 UTF-8 编码。压缩包请选 ZIP 格式')}
  if(text.startsWith('{')){
    const body=JSON.parse(text)
    if(body.schema===FILE_VERSION||body.schema===SINGLE)return {type:'backup' as const,source,data:parseWorkspace(body),single:body.schema===SINGLE,checked:false}
    return {type:'cell' as const,source,info:readCell(body)}
  }
  if(/\$enddefinitions\s+\$end/i.test(text)||/\.vcd$/i.test(file.name)){
    return {type:'vcd' as const,source,data:parseVCD(text)}
  }
  if(/\.(rpt|sta|log|txt)$/i.test(file.name)&&!/^(?:case|name)[;,\t]/i.test(text)||/^\s*(?:wns|clock period|startpoint|fmax|slack)\b/im.test(text)&&!text.split('\n',1)[0].includes(',')){
    staReport(text)
    return {type:'sta' as const,source,text}
  }
  const keys=parseDelimited(text.split(/\r?\n/,1)[0])[0].map(x=>x.toLowerCase())
  if(keys.includes('step')&&keys.includes('rtl_acc'))return {type:'capture' as const,source,text}
  if(keys.includes('x')&&keys.includes('w'))return {type:'vectors' as const,source,items:readVectors(text)}
  if(keys.includes('dcim_experiment_id'))return {type:'protocol' as const,source,rows:parseForm(text)}
  if(['m','k','n'].every(k=>keys.includes(k))&&!keys.includes('a_cycles')){
    if(text.length>500000)throw new Error('批量表最多 500,000 个字符')
    return {type:'batch' as const,source,text,items:parseBatch(text)}
  }
  if(!keys.includes('a_cycles'))throw new Error('未识别文件类型。请参考下方模板。支持实验包、配对计数、层表、时序、VCD 和 BitCell Lab 结果')
  const list:Note[]=pairCSV(text)
  return {type:'pair' as const,source,list}
}
