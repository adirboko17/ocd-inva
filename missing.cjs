const {zeroVariants}=require('./barcode.cjs')

// PostgreSQL returns exact decimal sums as strings, including trailing zeros.
function decimal(n){
  return String(n).padStart(5,'0').replace(/(....)$/,'.$1').replace(/\.?0+$/,'')
}
function missingProducts(reports){
  const groups=new Map()
  for(const {barcode,name,worker,qty} of reports){
    const group=groups.get(barcode)||{barcode,name,total:0n,workers:new Map()}
    // Keep the same label even if concurrent first reports had different names.
    if(name<group.name)group.name=name
    const [whole,part='']=qty.split('.')
    const amount=BigInt(whole+part.padEnd(4,'0'))
    group.total+=amount
    group.workers.set(worker,(group.workers.get(worker)||0n)+amount)
    groups.set(barcode,group)
  }
  return [...groups.values()].map(({barcode,name,total,workers})=>({
    barcode,name,qty:decimal(total),
    workers:[...workers].map(([worker,n])=>({worker,qty:decimal(n)}))
  }))
}
function findMissing(products,code){
  const exact=products.find(p=>p.barcode===code)
  if(exact)return exact
  const variants=zeroVariants(code)
  const matches=products.filter(p=>variants.has(p.barcode))
  return matches.length===1?matches[0]:null
}
module.exports={missingProducts,findMissing}
