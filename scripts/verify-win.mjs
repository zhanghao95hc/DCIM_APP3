import {randomUUID} from 'node:crypto'
import {tmpdir} from 'node:os'
import {existsSync,mkdirSync,readFileSync,readdirSync,writeFileSync,copyFileSync,realpathSync,statSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {spawnSync} from 'node:child_process'
import {unzipSync} from 'fflate'
import assert from 'node:assert/strict'

if(process.platform!=='win32')throw new Error('Windows x64 is required')
const root=resolve('.')
const key=randomUUID().replaceAll('-','')
const base=join(realpathSync.native(tmpdir()),'dcim-crossover-check-'+key)
const output=resolve(process.env.DCIM_QA||'.cache/qa',key)
mkdirSync(base)
mkdirSync(output,{recursive:true})
const app='临界点'
const home=join(base,'.cache','native-check')
console.log('Isolated test',app,home)

const launcher=join(root,app+'.cmd')
const job=spawnSync(process.env.ComSpec||'cmd.exe',['/d','/s','/c','""'+launcher+'" --self-test "'],
  {cwd:base,windowsVerbatimArguments:true,encoding:'utf8',windowsHide:true,timeout:155000})
if(job.error)throw job.error
if(job.stdout||job.stderr)console.log(job.stdout,job.stderr)
const files=readdirSync(home)
for(const name of files){
  const file=join(home,name)
  if(!statSync(file).isFile()||!/\.(log|txt|result|pdf|png|zip|json)$/.test(name)||name==='incoming.json')continue
  if(/(\.log|\.result|result\.txt)$/.test(name))console.log(readFileSync(file,'utf8'))
  copyFileSync(file,join(output,name))
}
assert.equal(job.status,0,'The standalone launcher failed')
assert.match(readFileSync(join(home,'result.txt'),'utf8'),/PASS\s*$/)
const entries=Object.keys(unzipSync(readFileSync(join(home,files.find(s=>s.endsWith('.zip'))))))
assert(entries.some(f=>f.endsWith('experiment.json')))

const pdf=readFileSync(join(home,files.find(s=>s.endsWith('.pdf'))))
assert.equal(pdf.subarray(0,5).toString(),'%PDF-')
assert(pdf.length>1500)


console.log('Artifacts',output)
