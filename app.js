const $=id=>document.getElementById(id)
let catalog, counts, key, selected, limit=50, stream
$('file').onchange=async e=>{
  const file=e.target.files[0]
  if(!file)return
  e.target.value=''
  try {
    const bytes=await file.arrayBuffer()
    const data=readCatalog(bytes)
    const hash=await crypto.subtle.digest('SHA-256',bytes)
    const storageKey='inva:'+Array.from(new Uint8Array(hash)).join('-')
    const saved=new Map(JSON.parse(localStorage.getItem(storageKey)||'[]'))
    catalog=data
    counts=saved
    key=storageKey
    $('main').hidden=false
    $('welcome').hidden=true
    $('alert').textContent=''
    $('search').value=$('filter').value=''
    render()
  }catch(err){alert(err.message)}
}
function details(p){return 'פריט '+p.id+'  ·  '+(p.barcode?'ברקוד '+p.barcode:'ללא ברקוד')}
function render(){
  const n=catalog.products.length
  $('total').textContent=counts.size.toLocaleString('he-IL')+' מתוך '+n.toLocaleString('he-IL')
  $('status').textContent='נותרו '+(n-counts.size)+' פריטים לספירה'
  $('bar').max=n
  $('bar').value=counts.size
  $('download').disabled=!counts.size
  const q=$('search').value.trim().toLowerCase(), f=$('filter').value
  const matches=catalog.products.filter(p=>{
    if(f==='missing' && p.barcode || f==='done'&&!counts.has(p.id)||f==='todo'&&counts.has(p.id))return false
    return [p.barcode,p.id,p.name].some(x=>x.toLowerCase().includes(q))
  })
  const root=$('items')
  root.textContent=matches.length?'':'לא נמצאו מוצרים'
  for(const p of matches.slice(0,limit)){
    const button=document.createElement('button'), line=document.createElement('div'), qty=document.createElement('strong'), detail=document.createElement('small')
    line.className='line'
    line.textContent=p.name
    qty.textContent=counts.has(p.id)?counts.get(p.id)+' ✓':'＋'
    detail.textContent=details(p)
    line.append(qty)
    button.append(line,detail)
    button.onclick=()=>edit(p)
    root.append(button)
  }
  $('more').hidden=matches.length<=limit
}
$('more').onclick=()=>{limit+=50;render()}
$('search').oninput=$('filter').onchange=()=>{limit=50;render()}
function lookup(code){
  if(!code)return
  $('filter').value=''
  $('search').value=code
  render()
  const found=catalog.products.filter(p=>p.barcode===code)
  if(found.length===1)edit(found[0])
  else alert(found.length?'הברקוד משויך לכמה מוצרים. בחרו את הפריט מהרשימה.':'אין התאמה מדויקת לברקוד. בדקו את מספר הפריט.')
}
$('search').onkeydown=e=>{if(e.key==='Enter')lookup(e.target.value.trim())}
function edit(p){
  selected=p
  $('title').textContent=p.name
  $('details').textContent=details(p)
  $('previous').textContent=counts.has(p.id)?'נספרו '+counts.get(p.id)+'. שמירה תחליף את הכמות הקודמת.':''
  $('remove').hidden=!counts.has(p.id)
  $('qty').value=counts.get(p.id)??''
  $('edit').showModal()
  $('qty').focus()
  $('qty').select()
}
function commit(remove){
  try{
    if(localStorage.getItem(key)!==null && localStorage.getItem(key)!==JSON.stringify([...counts]))
      throw Error('הספירה השתנתה בחלון אחר. יש לטעון מחדש את הקובץ.')
    const next=new Map(counts)
    if(remove)next.delete(selected.id)
    else next.set(selected.id,checkQty($('qty').value.trim().replace(',','.')))
    localStorage.setItem(key,JSON.stringify([...next]))
    counts=next
    $('edit').close()
    $('search').value=''
    render()
  }catch(err){alert(err.message)}
}
$('form').onsubmit=e=>{e.preventDefault();commit(false)}
$('remove').onclick=()=>commit(true)
$('download').onclick=()=>{
  $('info').textContent='נספרו '+counts.size+' פריטים, מתוכם '+[...counts.values()].filter(x=>Number(x)===0).length+' בכמות אפס.'
  $('scope').value='some'
  $('scope').onchange()
  $('output').showModal()
}
$('scope').onchange=()=>{
  $('note').textContent=$('scope').value==='some'?'פריטים שלא נספרו יושמטו מהקובץ.':catalog.withQuantity?'פריטים שלא נספרו ישמרו על הכמות המקורית.':'הכמות תישאר ריקה לפריטים שלא נספרו. יש לבדוק כיצד קומאקס מטפלת בתאים ריקים.'
}
$('save').onclick=()=>{
  try{
    const bytes=exportCounts(catalog,counts,$('scope').value==='all')
    const a=document.createElement('a')
    a.href=URL.createObjectURL(new Blob([bytes],{type:'application/vnd.ms-excel'}))
    a.download='INVA-count-'+Date.now()+'.xls'
    a.click()
    setTimeout(()=>URL.revokeObjectURL(a.href),30000)
    $('output').close()
  }catch(err){alert(err.message)}
}
$('camera').onclose=()=>{stream?.getTracks().forEach(t=>t.stop());stream=null}
$('scan').onclick=async()=>{
  if(!window.BarcodeDetector || !navigator.mediaDevices){
    alert('הדפדפן אינו תומך בסריקת מצלמה. אפשר לחפש ידנית או לחבר סורק חיצוני.')
    $('search').focus()
    return
  }
  const video=document.querySelector('video')
  try{
    const detector=new BarcodeDetector()
    stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}}})
    video.srcObject=stream
    $('camera').showModal()
    await video.play()
    const active=stream
    while($('camera').open && active===stream){
      const results=await detector.detect(video)
      if(!$('camera').open || active!==stream)return
      if(results.length===1){
        $('camera').close()
        lookup(results[0].rawValue)
        return
      }
      await new Promise(resolve=>setTimeout(resolve,120))
    }
  }catch{
    $('camera').close()
    alert('לא ניתן לסרוק. בדקו הרשאות מצלמה או חפשו ידנית.')
  }
}
