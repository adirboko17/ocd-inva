const {unzipSync,strFromU8}=require('fflate')
const assert=require('node:assert/strict')
const {totalQty,komaxExcel,missingExcel}=require('./komax')
const {missingProducts,findMissing}=require('./missing.cjs')
assert.equal(totalQty('57','5','correct','50'),'12')
assert.equal(totalQty('7','50','correct','2'),'55')
assert.equal(totalQty('5','0','correct','5'),'0')
assert.equal(totalQty('1.0001','0,3','correct','0.1'),'1.2001')
assert.throws(()=>totalQty('5','2','correct','6'))
assert.throws(()=>totalQty('5','2','correct',''))

function checkWorkbook(bytes,expected,headers=true){
  const files=unzipSync(bytes)
  assert.deepEqual(Object.keys(files).filter(s=>s.startsWith('xl/worksheets/')),['xl/worksheets/sheet1.xml'])
  const sheet=strFromU8(files['xl/worksheets/sheet1.xml'])
  const rows=[...sheet.matchAll(/<row .*?>(.*?)<\/row>/g)].map(r=>r[1])
  if(headers)assert.equal(rows.shift(),'<c r="A1" t="inlineStr"><is><t>ברקוד</t></is></c><c r="B1" t="inlineStr"><is><t>כמות</t></is></c>')
  assert.equal(rows.length,expected.length)
  for(const [index,[code,qty]] of expected.entries()){
    const i=index+(headers?2:1)
    assert.equal(rows[index],'<c r="A'+i+'" t="inlineStr"><is><t>'+code+'</t></is></c>'+(qty===null?'':'<c r="B'+i+'" t="n"><v>'+qty+'</v></c>'))
  }
}
if(require.main===module){
  assert.equal(totalQty('10','5','add'),'15')
  assert.equal(totalQty('10','5','replace'),'5')
  assert.equal(totalQty('0.1','0,2','add'),'0.3')
  assert.equal(totalQty('0','0','add'),'0')
  assert.equal(totalQty('9','1','add'),'10')
  assert.throws(()=>totalQty('1','-1','add'))
  const products=['00123','456','','00001'].map((barcode,id)=>({barcode,id:String(id)}))
  const counts=new Map([['0','0'],['1','12.25'],['2','56']])
  const rows=[['00123','0'],['456','12.25']]
  checkWorkbook(komaxExcel(products,counts),rows)
  checkWorkbook(komaxExcel(products,counts,{all:true,headers:false}),[...rows,['00001',null]],false)
  assert.throws(()=>komaxExcel(products,new Map([['2','0']])))
  const reports=missingProducts([
    {name:'סבון & מים',barcode:'00999',worker:'Dana',qty:'0.1000'},
    {name:'סבון & מים',barcode:'00999',worker:'Ron',qty:'0.2'},
    {name:'סבון & מים',barcode:'00999',worker:'Dana',qty:'5'},
    {name:'=1+1',barcode:'012345678905',worker:'Dana',qty:'0.0000'}
  ])
  assert.equal(findMissing(reports,'00999').qty,'5.3')
  assert.equal(findMissing(reports,'0012345678905').qty,'0')
  assert.equal(findMissing(reports,'999'),null)
  assert.equal(reports[0].workers[0].qty,'5.1')
  const extra=[['00999','5.3'],['012345678905','0']]
  checkWorkbook(komaxExcel(products,counts,{outside:reports}),[...rows,...extra])
  checkWorkbook(komaxExcel(products,new Map(),{outside:reports}),extra)
  checkWorkbook(komaxExcel(products,counts,{outside:reports,all:true,headers:false}),[...rows,['00001',null],...extra],false)
  checkWorkbook(komaxExcel(products,counts,{outside:[{barcode:'456',qty:'0.05'}]}),[rows[0],['456','12.3']])
  const sheet=strFromU8(unzipSync(missingExcel(reports))['xl/worksheets/sheet1.xml'])
  for(const part of ['A1:C3','שם המוצר','ברקוד','כמות','סבון &amp; מים','<t>00999</t>','<v>5.3</v>','<t>=1+1</t>','<v>0</v>'])assert.ok(sheet.includes(part),part)
  assert.throws(()=>missingExcel([]))
  console.log('PASS recount, Komax export, shared missing products and three-column Excel')
}
module.exports=checkWorkbook
