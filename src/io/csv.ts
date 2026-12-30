export function parseDelimited(text:string,limit=20000):string[][] {
  text=text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n')
  const first=text.split('\n',1)[0]
  const separator=first.includes('\t')?'\t':first.includes(';')&&!first.includes(',')?';':','
  const rows:string[][]=[]
  let row:string[]=[],v='',inside=false,ended=false
  for(let i=0;i<=text.length;i++){
    const c=text[i]??'\n'
    if(inside){
      if(c==='"'){
        if(text[i+1]==='"'){v+='"';i++}
        else {inside=false;ended=true}
      }else v+=c
    }else if(c===separator||c==='\n'){
      row.push(v.trim())
      v='';ended=false
      if(c==='\n'){
        if(row.some(Boolean))rows.push(row)
        row=[]
        if(rows.length>limit+1)throw new Error('超过 '+limit+' 行限制')
      }else if(row.length>=256)throw new Error('单行字段数超过 256')
    }else if(c==='"'&&!v.trim()&&!ended){inside=true;v=''}
    else if(ended&&c!==' ')throw new Error('CSV 引号后有多余内容')
    else if(!ended)v+=c
  }
  if(inside)throw new Error('CSV 的双引号未闭合')
  if(!rows.length)throw new Error('没有可读的数据行')
  return rows
}
export function records(text:string,limit=20000) {
  const [raw,...rows]=parseDelimited(text,limit)
  const fields=raw.map(v=>v.toLowerCase())
  if(fields.some(x=>!x)||new Set(fields).size!==fields.length)throw new Error('列名重复或为空')
  if(!rows.length)throw new Error('表格只有表头，没有数据')
  return rows.map((row,i)=>{
    if(row.length!==fields.length)throw new Error(`第 ${i+2} 行列数与表头不符`)
    return Object.fromEntries(fields.map((field,j)=>[field,row[j]])) as Record<string,string>
  })
}
export function numberIn(value:unknown,lo:number,hi:number,key:string,integer=false){
  if(typeof value!=='string'||!/^[-+]?(?:\d+\.?\d*|\.\d+)(?:[Ee][+-]?\d+)?$/.test(value.trim()))throw new Error(key+' 缺失或格式错误')
  const n=Number(value)
  if(!Number.isFinite(n)||n<lo||n>hi||(integer&&!Number.isSafeInteger(n)))throw new Error(key+' 超出范围或格式错误')
  return n
}
