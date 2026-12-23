const {zipSync,strToU8}=require('fflate')
const {checkQty}=require('./inventory')
const mime='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

function totalQty(previous,value,operation){
  const qty=checkQty(value.trim().replace(',','.'))
  if(previous===undefined||operation==='replace')return qty
  if(operation!=='add')throw Error('בחרו הוספה או החלפה')
  function scaled(text){
    const [whole,part='']=checkQty(text).split('.')
    return BigInt(whole+part.padEnd(4,'0'))
  }
  const sum=(scaled(previous)+scaled(qty)).toString().padStart(5,'0')
  return checkQty((sum.slice(0,-4)+'.'+sum.slice(-4)).replace(/\.?0+$/,''))
}

function komaxRows(products,counts,all=false){
  const rows=[],missing=[],seen=new Set()
  for(const {id,barcode} of products){
    const counted=counts.has(id)
    if(!counted&&!all)continue
    if(!barcode){missing.push(id);continue}
    if(seen.has(barcode))throw Error('ברקוד כפול בקובץ: '+barcode)
    seen.add(barcode)
    rows.push([barcode,counted?checkQty(counts.get(id)):null])
  }
  return {rows,missing}
}

function komaxExcel(products,counts,{all=false,headers=true}={}){
  const {rows}=komaxRows(products,counts,all)
  if(!rows.some(([,qty])=>qty!==null))throw Error('אין פריטים שנספרו עם ברקוד לייצוא')
  const base='http://schemas.openxmlformats.org/'
  const ns=base+'spreadsheetml/2006/main'
  const rel=base+'officeDocument/2006/relationships'
  const types='application/vnd.openxmlformats-officedocument.spreadsheetml.'
  const xml=body=>strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+body)
  const link=(type,target)=>xml(`<Relationships xmlns="${base}package/2006/relationships"><Relationship Id="rId1" Type="${rel}/${type}" Target="${target}"/></Relationships>`)
  const text=(ref,value)=>`<c r="${ref}" t="inlineStr"><is><t>${value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')}</t></is></c>`
  const body=headers?['<row r="1">'+text('A1','ברקוד')+text('B1','כמות')+'</row>']:[]
  for(const [barcode,qty] of rows){
    const i=body.length+1
    const quantity=qty===null?'':`<c r="B${i}" t="n"><v>${qty}</v></c>`
    body.push(`<row r="${i}">${text('A'+i,barcode)}${quantity}</row>`)
  }
  return zipSync({
    '[Content_Types].xml':xml(`<Types xmlns="${base}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${types}sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${types}worksheet+xml"/></Types>`),
    '_rels/.rels':link('officeDocument','xl/workbook.xml'),
    'xl/workbook.xml':xml(`<workbook xmlns="${ns}" xmlns:r="${rel}"><sheets><sheet name="מלאי" sheetId="1" r:id="rId1"/></sheets></workbook>`),
    'xl/_rels/workbook.xml.rels':link('worksheet','worksheets/sheet1.xml'),
    'xl/worksheets/sheet1.xml':xml(`<worksheet xmlns="${ns}"><dimension ref="A1:B${body.length}"/><cols><col min="1" max="1" width="24" customWidth="1"/><col min="2" max="2" width="16" customWidth="1"/></cols><sheetData>${body.join('')}</sheetData></worksheet>`)
  })
}
module.exports={mime,totalQty,komaxExcel,komaxRows}
