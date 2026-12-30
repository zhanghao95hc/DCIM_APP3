import {preview} from 'vite'
import {chromium} from 'playwright'
import {mkdirSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import assert from 'node:assert/strict'
export const output=process.env.DCIM_QA||'.cache/qa'
export const launch=()=>chromium.launch({channel:process.env.DCIM_BROWSER||(!existsSync(chromium.executablePath())&&process.platform==='win32'?'msedge':undefined)})
export async function serve(execute){
  mkdirSync(output,{recursive:true})
  const app=await preview({preview:{host:'127.0.0.1',port:0,open:false}})
  const browser=await launch()
  const issues=[]
  try{
    const url='http://127.0.0.1:'+app.httpServer.address().port+'/'
    const context=await browser.newContext({viewport:{width:1586,height:992},locale:'zh-CN',acceptDownloads:true})
    context.setDefaultTimeout(6000)
    context.on('page',p=>{
      p.on('pageerror',e=>issues.push(e.stack))
      p.on('console',m=>{
        // Edge's built-in download manager shares the context console on Windows.
        if(m.type()==='warning'&&m.text().startsWith('The resource edge://downloads-hub/'))return
        if(m.type()==='error'||m.type()==='warning')issues.push(m.type()+' '+m.text().slice(0,500))
      })
      p.on('response',r=>{if(!r.ok()&&r.status()!==304)issues.push(r.status()+' '+r.url())})
      p.on('request',r=>{if(/^https?:/.test(r.url())&&!r.url().startsWith(url))issues.push('External request '+r.url())})
    })
    const page=await context.newPage()
    await execute({page,context,url,issues})
    assert.deepEqual(issues,[])
  }catch(e){
    const pages=browser.contexts().flatMap(ctx=>ctx.pages()).filter(p=>p.url().startsWith('http://127.0.0.1'))
    if(pages.length)await shot(pages.at(-1),'failure').catch(()=>{})
    if(issues.length)console.error(issues.slice(0,10))
    throw e
  }finally{
    await browser.close()
    await app.close()
  }
}
export const btn=(p,name)=>p.getByRole('button',{name,exact:typeof name==='string'})
export async function shot(p,file){
  await p.evaluate(async()=>{await document.fonts.ready;await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))})
  await p.screenshot({path:join(output,file+'.png'),animations:'disabled',caret:'hide'})
}
