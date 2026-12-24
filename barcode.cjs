// UPC-A and a zero-prefixed EAN-13 encode the same GTIN. Never strip other zeros.
function alternate(code) {
  if(!/^(?:0\d{12}|\d{12})$/.test(code))return null
  const upc=code.slice(-12)
  const sum=[...upc].reduce((total,digit,i)=>total+Number(digit)*(i%2?1:3),0)
  if(sum%10!==0)return null
  return code.length===13?upc:'0'+upc
}

// Only infer omitted leading zeros when the longer representation is a
// checksum-valid GTIN. Keep arbitrary internal codes and SKUs literal.
function zeroVariants(code){
  const variants=new Set()
  if(!/^[0-9]{1,14}$/.test(code)||!/[1-9]/.test(code))return variants
  let sum=0
  for(let i=0;i<code.length;i++){
    sum+=Number(code[code.length-1-i])*(i%2?3:1)
  }
  if(sum%10!==0)return variants
  const lengths=[8,12,13,14]
  if(lengths.includes(code.length)){
    for(let i=0;code[i]==='0';i++)variants.add(code.slice(i+1))
  }
  for(const length of lengths){
    if(length>code.length)variants.add(code.padStart(length,'0'))
  }
  return variants
}

function productMatches(products,code){
  if(!code)return []
  const exact=products.filter(p=>p.barcode===code)
  if(exact.length)return exact
  const variants=zeroVariants(code)
  // A collision with a different literal SKU also requires manual selection.
  return products.filter(p=>p.id===code||variants.has(p.barcode))
}

function productCodes(results){
  return [...new Set(results.map(r=>r.rawValue.trim()).filter(s=>s&&!/^https?:\/\//i.test(s)))]
}
module.exports={alternate,zeroVariants,productMatches,productCodes}
