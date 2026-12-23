const decoder = new TextDecoder('windows-1255')
const charset = new Map()
for (let i=0; i<256; i++) charset.set(decoder.decode(Uint8Array.of(i)),i)
function encode(text) {
  return Uint8Array.from(text, ch => {
    if (!charset.has(ch) || ch==='�') throw Error('תו לא נתמך בקובץ')
    return charset.get(ch)
  })
}

function readCatalog(bytes) {
  const source=decoder.decode(bytes)
  if (!/charset=windows-1255/i.test(source) || /�|<(?:script|iframe|object|embed|link|img)\b|\son\w+\s*=/i.test(source))
    throw Error('יש לבחור קובץ XLS מקורי מהמערכת בפורמט הדוגמה')
  const rows=[...source.matchAll(/<tr>([\s\S]*?)<\/tr>/gi)]
  const keys=new Set()
  const products=[]
  let columns=0
  for (const [i,row] of rows.entries()) {
    const cells=[...row[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)]
    const values=cells.map(c=>c[1].trim())
    if (!i) {
      const base='פריט|שם פריט|ברקוד'
      const layouts=[base,base+'|כמות',base+'|ספק|שם ספק|מחיר מחירון 1|מחיר מחירון 2|מלאי']
      if (!layouts.includes(values.join('|')) || values.some(v=>v.includes('|')))
        throw Error('כותרות הקובץ אינן מתאימות לרשימת המוצרים')
      columns=values.length
      continue
    }
    const [id,name,barcode]=values
    const original=columns>3?values[columns-1]:undefined
    if (cells.length!==columns || !id || keys.has(id))
      throw Error('שורה לא תקינה או מספר פריט כפול בשורה '+(i+1))
    keys.add(id)
    products.push({id,name,barcode,original})
  }
  if (!products.length || rows.length!==(source.match(/<tr\b/gi)||[]).length) throw Error('רשימה ריקה או לא תקינה')
  return {source,products,withQuantity:columns>3,columns}
}

function checkQty(q) {
  if (typeof q!=='string' || !/^\d{1,12}(?:\.\d{1,4})?$/.test(q))
    throw Error('יש להזין כמות חיובית או אפס, עד ארבע ספרות אחרי הנקודה')
  return q
}

function exportCounts({source,products,withQuantity},counts,all=false) {
  if (!counts.size) throw Error('טרם נשמרו כמויות')
  let i=-1, written=0
  const result=source.replace(/<tr>[\s\S]*?<\/tr>(?:[\r\n]*)/gi,row=>{
    i++
    if (!i) return withQuantity ? row : row.replace(/<\/tr>/i,'<td width=100 align=right bgcolor=Yellow>כמות</td></tr>')
    const {id}=products[i-1]
    const counted=counts.has(id)
    if (!counted && !all) return ''
    const qty=counted?checkQty(counts.get(id)):''
    if (counted) written++
    if (withQuantity) {
      if (!counted) return row
      const pos=row.toLowerCase().lastIndexOf('<td')
      return row.slice(0,pos)+row.slice(pos).replace(/>[\s\S]*?<\/td>/i,'> '+qty+'</td>')
    }
    return row.replace(/<\/tr>/i," <td align=right class='NumberStyle4'> "+qty+"</td></tr>")
  })
  if (written!==counts.size) throw Error('נמצאו ספירות שלא שייכות לקובץ')
  const bytes=encode(result)
  const output=readCatalog(bytes).products
  const expected=all?products:products.filter(p=>counts.has(p.id))
  if (output.length!==expected.length || output.some(({id,name,barcode,original},j)=>{
    const p=expected[j]
    return id!==p.id || name!==p.name || barcode!==p.barcode || original!==(counts.get(id)??p.original??'')
  })) throw Error('בדיקת הקובץ נכשלה')
  return bytes
}

module.exports={readCatalog,exportCounts,encode,checkQty}

