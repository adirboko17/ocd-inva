const {zeroVariants}=require('./barcode.cjs')

// PostgreSQL returns exact decimal sums as strings, including trailing zeros.
function decimal(n){
  if(n<0n)return '-'+decimal(-n)
  return String(n).padStart(5,'0').replace(/(....)$/,'.$1').replace(/\.?0+$/,'')
}
function missingProducts(reports){
  const groups=new Map()
  for(const {barcode,name,worker,qty,edits=1,revision,correction=false} of reports){
    const group=groups.get(barcode)||{barcode,name,total:0n,revision:0,workers:new Map()}
    group.revision=revision??(group.revision+edits)
    // Keep the same label even if concurrent first reports had different names.
    if(name<group.name)group.name=name
    const [whole,part='']=qty.split('.')
    const amount=BigInt(whole+part.padEnd(4,'0'))
    group.total+=amount
    const key=String(correction)+worker
    group.workers.set(key,{worker,correction,n:(group.workers.get(key)?.n??0n)+amount})
    groups.set(barcode,group)
  }
  return [...groups.values()].map(({barcode,name,total,workers,revision})=>({
    barcode,name,revision,qty:decimal(total),
    workers:[...workers.values()].map(({worker,correction,n})=>({worker,correction,qty:decimal(n)}))
  }))
}
function personalReport({barcode,name,revision,qty,workers},worker){
  const own=workers.find(w=>!w.correction&&w.worker===worker)?.qty
  return {barcode,name,revision,qty,own}
}
function findMissing(products,code){
  const exact=products.find(p=>p.barcode===code)
  if(exact)return exact
  const variants=zeroVariants(code)
  const matches=products.filter(p=>variants.has(p.barcode))
  return matches.length===1?matches[0]:null
}
module.exports={missingProducts,findMissing,personalReport}
