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
console.log('Barcode tests passed')
