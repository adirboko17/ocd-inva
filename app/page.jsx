'use client'
import {useEffect,useRef,useState} from 'react'
import {ScanBarcode,Upload,Download,Search,Plus,Minus,Check,X,ChevronLeft,HardDrive,FileSpreadsheet,PackageOpen} from 'lucide-react'
import {readCatalog,exportCounts,checkQty} from '../inventory'
import {catalogFile} from './storage'
import Scanner from './Scanner'
import Box from './Box'

function Modal({children,close}){
  const el=useRef()
  useEffect(()=>{
    const dialog=el.current
    dialog.showModal()
    document.body.style.overflow='hidden'
    return ()=>{dialog.close();document.body.style.overflow=''}
  },[])
  return <dialog ref={el} onCancel={close}>{children}</dialog>
}
const number=n=>n.toLocaleString('he-IL')
export default function Home(){
  const [data,setData]=useState(null),[counts,update]=useState(new Map()),[busy,wait]=useState(true)
  const [q,search]=useState(''),[tab,filter]=useState(0),[limit,more]=useState(40)
  const [mode,show]=useState(''),[item,pick]=useState(null),[qty,set]=useState(''),[msg,tell]=useState('')
  const [all,scope]=useState(false),file=useRef(),input=useRef(),camera=useRef(false)
  const products=data?.products||[]
  const close=()=>{show('');tell('')}
  function reset(){filter(0);search('');more(40)}
  async function load(f,restore=false){
    if(!f)return
    wait(true);tell('')
    try{
      const bytes=await f.arrayBuffer(), catalog=readCatalog(bytes)
      const key='inva:'+Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).join('-')
      const saved=new Map(JSON.parse(localStorage.getItem(key)||'[]'))
      if(!restore)await catalogFile(f)
      setData({...catalog,key});update(saved);reset()
    }catch(e){tell(e.message)}
    finally{wait(false)}
  }
  useEffect(()=>{
    catalogFile().then(f=>f?load(f,true):wait(false)).catch(()=>{wait(false);tell('יש לאפשר שמירה מקומית בדפדפן')})
  },[])
  useEffect(()=>{
    function sync(e){if(e.key===data?.key)update(new Map(JSON.parse(e.newValue||'[]')))}
    window.addEventListener('storage',sync)
    return ()=>window.removeEventListener('storage',sync)
  },[data?.key])
  function edit(p,scan=false){
    camera.current=scan;pick({...p,previous:counts.get(p.id)});set(counts.get(p.id)??'');tell('');show('edit')
  }
  function manual(){
    close();reset();setTimeout(()=>input.current?.focus(),50)
  }
  function lookup(code,scan){
    if(!code)return
    const hits=products.filter(p=>p.barcode===code)
    const matched=hits.length?hits:products.filter(p=>p.id===code)
    if(matched.length===1)return edit(matched[0],scan)
    close();reset();search(code);window.scrollTo(0,0)
    tell(matched.length?'נמצאו כמה התאמות. בחרו פריט מהרשימה':'הקוד לא נמצא. חפשו לפי שם או מספר פריט')
  }
  function save(remove=false,next=false){
    try{
      const fresh=new Map(JSON.parse(localStorage.getItem(data.key)||'[]'))
      if(fresh.get(item.id)!==item.previous){update(fresh);throw Error('הכמות השתנתה בחלון אחר. סגרו ופתחו את הפריט מחדש')}
      if(remove)fresh.delete(item.id)
      else fresh.set(item.id,checkQty(qty.trim().replace(',','.')))
      localStorage.setItem(data.key,JSON.stringify([...fresh]))
      update(fresh);close()
      if(next)show('scan')
      else if(!remove)tell('נשמרו '+fresh.get(item.id)+' יחידות · '+item.name)
    }catch(e){tell(e.message)}
  }
  function download(){
    try{
      const a=document.createElement('a')
      a.href=URL.createObjectURL(new Blob([exportCounts(data,counts,all)],{type:'application/vnd.ms-excel'}))
      a.download='INVA-count-'+Date.now()+'.xls'
      a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);close()
    }catch(e){tell(e.message)}
  }
  const term=q.trim().toLowerCase()
  const rows=products.filter(p=>(!tab||[true,!counts.has(p.id),counts.has(p.id),!p.barcode][tab])&&
    (!term||[p.name,p.id,p.barcode].some(s=>s.toLowerCase().includes(term))))
  const choose=()=>file.current.click()
  const percent=Math.floor(counts.size*100/(products.length||1))
  return <main>
    <header><div className="brand" dir="ltr"><i/>INVA</div>
      {data?<div className="actions"><button aria-label="החלפת קובץ" onClick={choose} disabled={busy}><Upload size={19}/></button>
      <button disabled={!counts.size} onClick={()=>{tell('');scope(false);show('export')}}><Download size={18}/>ייצוא</button></div>:<span><HardDrive size={16}/>שמירה במכשיר</span>}
    </header>
    <input ref={file} type="file" hidden accept=".xls" onChange={e=>{load(e.target.files[0]);e.target.value=''}}/>
    {!mode&&msg&&<aside role="status">{msg}<button onClick={()=>tell('')} aria-label="הסתרה"><X size={17}/></button></aside>}
    {!data?<section className="intro" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();load(e.dataTransfer.files[0])}}>
      <Box/><h1>ספירת מלאי</h1>
      <p>העלו את רשימת המוצרים מקומאקס<br/>כדי להתחיל לסרוק ולספור.</p>
      <button className="cta" onClick={choose} disabled={busy}><Upload/>{busy?'טוען רשימה…':'בחירת קובץ מוצרים'}</button>
      <small><FileSpreadsheet size={16}/>קובץ Excel בפורמט XLS</small>
    </section>:<>
    <section className="summary">
      <h1>ספירת מלאי</h1>
      <div className="line"><span><b>{number(counts.size)}</b> מתוך {number(products.length)} פריטים</span><strong>{percent}%</strong></div>
      <progress value={counts.size} max={products.length}/>
    </section>
    <div className="tools">
      <label className="search"><Search size={21}/><input ref={input} type="search" placeholder="חיפוש לפי שם, מספר פריט או ברקוד" value={q}
       onChange={e=>{search(e.target.value);tell('');more(40)}} onKeyDown={e=>{if(e.key==='Enter')lookup(q.trim(),false)}}/></label>
      <nav>{['הכול','טרם נספרו','נספרו','ללא ברקוד'].map((s,i)=><button key={s} aria-pressed={tab===i} onClick={()=>{filter(i);more(40);tell('')}}>{s}</button>)}</nav>
    </div>
    <section className="list">
      {!rows.length&&<center><PackageOpen/><p>אין פריטים להצגה</p><button onClick={reset}>לכל הפריטים</button></center>}
      {rows.slice(0,limit).map(p=><button key={p.id} onClick={()=>edit(p)}>
        <div>{p.name}<small>פריט <bdi>{p.id}</bdi> · {p.barcode?<bdi>{p.barcode}</bdi>:'ללא ברקוד'}</small></div>
        {counts.has(p.id)?<strong><Check size={16}/>{counts.get(p.id)}</strong>:<ChevronLeft size={18}/>}
      </button>)}
      {limit<rows.length&&<button onClick={()=>more(limit+40)}>הצגת מוצרים נוספים</button>}
    </section>
    <div className="dock"><button className="cta" onClick={()=>{tell('');show('scan')}}><ScanBarcode/>סריקת מוצר</button></div>
    </>}
    {mode&&<Modal close={close}>
      {mode==='scan'?<Scanner close={close} manual={manual} onRead={code=>lookup(code,true)}/>:<section className="sheet">
      <button className="close" aria-label="סגירה" onClick={close}><X/></button>
      {mode==='edit'?<>
        <small>פריט {item.id} · {item.barcode||'ללא ברקוד'}</small><h2>{item.name}</h2>
        <p>{item.previous!==undefined?'כמות קודמת '+item.previous+' · השמירה תחליף אותה':'כמה יחידות ספרת?'}</p>
        <div className="step" dir="ltr">
        <button aria-label="הפחתה" onClick={()=>set(String(Math.max(0,Number(qty.replace(',','.'))-1)))}><Minus/></button>
        <input autoFocus inputMode="decimal" aria-label="כמות" placeholder="0" value={qty} onFocus={e=>e.target.select()} onChange={e=>set(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')save()}}/>
        <button aria-label="הוספה" onClick={()=>set(String(Number(qty.replace(',','.'))+1))}><Plus/></button></div>
        {msg&&<p role="alert">{msg}</p>}
        <button className="cta" onClick={()=>save(false,camera.current)}>{camera.current?<ScanBarcode/>:<Check/>}{camera.current?'שמירה וסריקה הבאה':'שמירת כמות'}</button>
        {camera.current&&<button onClick={()=>save()}>שמירה וסיום</button>}
        {item.previous!==undefined&&<button onClick={()=>save(true)}>ביטול הספירה לפריט</button>}
      </>:<>
        <h2>ייצוא לאקסל</h2><p>נספרו {number(counts.size)} פריטים, מתוכם {[...counts.values()].filter(v=>Number(v)===0).length} בכמות אפס.</p>
        <select aria-label="שורות לייצוא" value={+all} onChange={e=>scope(e.target.value==='1')}><option value="0">רק פריטים שנספרו</option><option value="1">כל הרשימה</option></select>
        {all&&<p>{data.withQuantity?'הכמות המקורית תישמר בפריטים שלא נספרו':'הכמות תישאר ריקה בפריטים שלא נספרו'}</p>}
        <p>{data.columns===8?'כל שמונה העמודות יישמרו, כולל ספק ומחירים. הספירה תיכתב בעמודה H ״מלאי״.':'הספירה תיכתב בעמודה הרביעית ״כמות״.'}</p>
        <p>פורמט הייבוא טרם אומת. בדקו בתצוגה מקדימה בקומאקס לפני עדכון המלאי.</p>
        {msg&&<p role="alert">{msg}</p>}<button className="cta" onClick={download}><Download/>הורדת XLS</button>
      </>}
      </section>}
    </Modal>}
  </main>
}

