const assert=require('node:assert/strict')
const {readCatalog,exportCounts,encode}=require('./inventory')
const bytes=require('node:fs').readFileSync(process.argv[2])
const c=readCatalog(bytes)
assert.ok(bytes.equals(encode(c.source)))
const p=c.products
assert.equal(p.length,3966)
const missing=p.filter(x=>!x.barcode)
assert.equal(missing.length,2)
const picked=[p[0],p[1983],p.at(-1),...missing]
const quantities=new Map(picked.map((x,i)=>[x.id,['0','12.25','1','7','33'][i]]))
for (const all of [true,false]){
  const result=readCatalog(exportCounts(c,quantities,all))
  if(c.columns===8){
    assert.equal(result.columns,8)
    const prefixRows=s=>s.match(/<tr>.*?<\/tr>/g).map(row=>row.slice(0,row.lastIndexOf('<td')))
    assert.deepEqual(prefixRows(result.source),prefixRows(c.source).filter((_,i)=>!i||all||quantities.has(p[i-1].id)))
  }
  assert.deepEqual(result.products,p.filter(x=>all||quantities.has(x.id)).map(x=>({...x,original:quantities.get(x.id)??x.original??''})))
  const updated=readCatalog(exportCounts(result,new Map([[p[0].id,'15']]),true))
  assert.equal(updated.products[0].original,'15')
  assert.deepEqual(updated.products.slice(1),result.products.slice(1))
}
for(const v of ['','-2','NaN','=1+1'])assert.throws(()=>exportCounts(c,new Map([[p[0].id,v]])))
assert.throws(()=>exportCounts(c,new Map()))
assert.throws(()=>exportCounts(c,new Map([['missing','4']])))
console.log('Passed: original bytes, full and partial export, reimport, invalid counts')

