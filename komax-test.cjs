const {unzipSync,strFromU8}=require('fflate')
const assert=require('node:assert/strict')
const {totalQty,komaxExcel}=require('./komax')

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
  console.log('Recount and two-column Excel tests passed')
}
module.exports=checkWorkbook
