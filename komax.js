const {zipSync,strToU8}=require('fflate')
const {checkQty}=require('./inventory')
const mime='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

function scaled(text){
  const [whole,part='']=checkQty(text).split('.')
  return BigInt(whole+part.padEnd(4,'0'))
}
function formatted(units){
  const sum=units.toString().padStart(5,'0')
  return checkQty((sum.slice(0,-4)+'.'+sum.slice(-4)).replace(/\.?0+$/,''))
}
function totalQty(previous,value,operation,wrong){
  const qty=checkQty(value.trim().replace(',','.'))
  if(operation==='correct'){
    const original=scaled(checkQty(wrong.trim().replace(',','.')))
    if(previous===undefined||original>scaled(previous))throw Error('הכמות השגויה גדולה מהסכום הנוכחי')
    return formatted(scaled(previous)-original+scaled(qty))
  }
  if(previous===undefined||operation==='replace')return qty
  if(operation!=='add')throw Error('בחרו הוספה או החלפה')
  return formatted(scaled(previous)+scaled(qty))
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

function komaxExcel(products,counts,{all=false,headers=true,outside=[]}={}){
  const {rows}=komaxRows(products,counts,all)
  if(outside.length){
    // A reported barcode may since have been assigned to a catalog item.
    const byCode=new Map(rows.map(row=>[row[0],row]))
    for(const {barcode,qty} of outside){
      const existing=byCode.get(barcode)
      if(existing)existing[1]=totalQty(existing[1]??'0',qty,'add')
      else{
        const row=[barcode,checkQty(qty)]
        rows.push(row)
        byCode.set(barcode,row)
      }
    }
  }
  if(!rows.some(([,qty])=>qty!==null))throw Error('אין פריטים שנספרו עם ברקוד לייצוא')
  return workbook(rows,headers?['ברקוד','כמות']:[],[24,16])
}

function missingExcel(products){
  if(!products.length)throw Error('אין מוצרים מחוץ לקטלוג לייצוא')
  return workbook(products.map(p=>[p.name,p.barcode,p.qty]),['שם המוצר','ברקוד','כמות'],[44,26,16])
}

function workbook(rows,headers,widths){
  const base='http://schemas.openxmlformats.org/'
  const ns=base+'spreadsheetml/2006/main'
  const rel=base+'officeDocument/2006/relationships'
  const types='application/vnd.openxmlformats-officedocument.spreadsheetml.'
  const xml=body=>strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+body)
  const link=(type,target)=>xml(`<Relationships xmlns="${base}package/2006/relationships"><Relationship Id="rId1" Type="${rel}/${type}" Target="${target}"/></Relationships>`)
  const text=(ref,value)=>`<c r="${ref}" t="inlineStr"><is><t>${value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')}</t></is></c>`
  const letters='ABC'
  const last=letters[widths.length-1]
  const cols=widths.map((width,i)=>`<col min="${i+1}" max="${i+1}" width="${width}" customWidth="1"/>`).join('')
  const body=headers.length?['<row r="1">'+headers.map((h,i)=>text(letters[i]+'1',h)).join('')+'</row>']:[]
  for(const row of rows){
    const i=body.length+1
    const qty=row.at(-1)
    if(qty!==null&&!/^\d+(?:\.\d{1,4})?$/.test(qty))throw Error('כמות לא תקינה')
    const quantity=qty===null?'':`<c r="${last}${i}" t="n"><v>${qty}</v></c>`
    const cells=row.slice(0,-1).map((v,j)=>text(letters[j]+i,v.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,''))).join('')
    body.push(`<row r="${i}">${cells}${quantity}</row>`)
  }
  return zipSync({
    '[Content_Types].xml':xml(`<Types xmlns="${base}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${types}sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${types}worksheet+xml"/></Types>`),
    '_rels/.rels':link('officeDocument','xl/workbook.xml'),
    'xl/workbook.xml':xml(`<workbook xmlns="${ns}" xmlns:r="${rel}"><sheets><sheet name="מלאי" sheetId="1" r:id="rId1"/></sheets></workbook>`),
    'xl/_rels/workbook.xml.rels':link('worksheet','worksheets/sheet1.xml'),
    'xl/worksheets/sheet1.xml':xml(`<worksheet xmlns="${ns}"><dimension ref="A1:${last}${body.length}"/>${last==='C'?'<sheetViews><sheetView rightToLeft="1" workbookViewId="0"><pane ySplit="1" topLeftCell="A2" state="frozen"/></sheetView></sheetViews>':''}<cols>${cols}</cols><sheetData>${body.join('')}</sheetData>${last==='C'?'<autoFilter ref="A1:C'+body.length+'"/>':''}</worksheet>`)
  })
}
module.exports={mime,totalQty,komaxExcel,komaxRows,missingExcel}
