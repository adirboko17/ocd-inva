// UPC-A and a zero-prefixed EAN-13 encode the same GTIN. Never strip other zeros.
function alternate(code) {
  if(!/^(?:0\d{12}|\d{12})$/.test(code))return null
  const upc=code.slice(-12)
  const sum=[...upc].reduce((total,digit,i)=>total+Number(digit)*(i%2?1:3),0)
  if(sum%10!==0)return null
  return code.length===13?upc:'0'+upc
}

function productMatches(products,code){
  if(!code)return []
  const exact=products.filter(p=>p.barcode===code)
  if(exact.length)return exact
  const alias=alternate(code)
  const equivalent=alias?products.filter(p=>p.barcode===alias):[]
  return equivalent.length?equivalent:products.filter(p=>p.id===code)
}

function productCodes(results){
  return [...new Set(results.map(r=>r.rawValue.trim()).filter(s=>s&&!/^https?:\/\//i.test(s)))]
}
module.exports={alternate,productMatches,productCodes}
