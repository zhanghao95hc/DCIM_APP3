import fs from 'node:fs'
import path from 'node:path'
const packages=['react','react-dom','scheduler','fflate','idb-keyval','lucide-react']
const sections=packages.map(pkg=>{
  const root=path.resolve('node_modules',pkg)
  const read=name=>fs.readFileSync(path.join(root,name),'utf8')
  const meta=JSON.parse(read('package.json'))
  return pkg+' '+meta.version+'\n\n'+read(pkg==='idb-keyval'?'LICENCE':'LICENSE').trim()
})
sections.push('Microsoft WebView2 SDK 1.0.4402.50\n\n'+fs.readFileSync('desktop/WebView2-LICENSE.txt','utf8').trim())
fs.writeFileSync('public/notices.txt','DCIM Lab — Third-party notices\n\n'+sections.join('\n\n----------------------------------------\n\n')+'\n')
