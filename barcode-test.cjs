const {alternate,productMatches,productCodes}=require('./barcode.cjs')
const assert=require('node:assert/strict')
const upc='036000291452',ean='0'+upc
const products=[{id:'1',barcode:upc},{id:'2',barcode:'00042'}]
assert.equal(alternate(upc),ean)
assert.equal(alternate(ean),upc)
assert.equal(alternate('0036000291459'),null)
assert.equal(alternate('00042'),null)
assert.deepEqual(productMatches(products,ean),[products[0]])
assert.deepEqual(productMatches(products,'42'),[])
assert.deepEqual(productMatches(products,'2'),[products[1]])
const other={id:'3',barcode:ean}
assert.deepEqual(productMatches([other],upc),[other])
assert.deepEqual(productMatches([...products,other],ean),[other])
assert.deepEqual(productCodes([{rawValue:'https://example.org'},{rawValue:ean}]),[ean])
assert.deepEqual(productCodes([{rawValue:'QR-123'}]),['QR-123'])
const short={id:'x',barcode:'36000291452'}
const full={id:'y',barcode:'036000291452'}
const padded='0036000291452'
for(const code of [full.barcode,padded,'0'+padded]){
  assert.deepEqual(productMatches([short],code),[short])
}
assert.deepEqual(productMatches([full],short.barcode),[full])
assert.deepEqual(productMatches([short,full],padded),[short,full])
assert.deepEqual(productMatches([short,full],full.barcode),[full])
const sku={id:padded,barcode:'890'}
assert.deepEqual(productMatches([short,sku],padded),[short,sku])
assert.deepEqual(productMatches([{id:'x',barcode:'36000291453'}],'0036000291453'),[])
assert.deepEqual(productMatches([{id:'x',barcode:'123A'}],'00000000123A'),[])
assert.deepEqual(productMatches([{id:'x',barcode:'0'}],'000000000000'),[])
assert.deepEqual(productMatches([{id:'x',barcode:'1234567'}],'01234567'),[])
console.log('Barcode tests passed')
