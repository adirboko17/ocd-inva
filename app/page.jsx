'use client'
import {useEffect,useRef,useState} from 'react'
import {ScanBarcode,Upload,Download,Search,Plus,Minus,Check,X,ChevronLeft,HardDrive,FileSpreadsheet,PackageOpen,Pencil,Trash2} from 'lucide-react'
import {readCatalog} from '../inventory'
import {komaxExcel,mime,totalQty} from '../komax'
import {alternate,productMatches,zeroVariants} from '../barcode.cjs'
import {catalogFile} from './storage'
import Scanner from './Scanner'
import Box from './Box'
import {shared,team,follow} from './team'
import {correctedTotal} from '../contributions.cjs'

function Modal({children,close}){
  const el=useRef()
  useEffect(()=>{
    const dialog=el.current
    dialog.showModal()
    document.body.style.overflow='hidden'
    return ()=>{dialog.close();document.body.style.overflow=''}
  },[])
  return <dialog ref={el} onCancel={e=>{e.preventDefault();close()}}>{children}</dialog>
}
const number=n=>n.toLocaleString('he-IL')
function Breakdown({part,row}){
  if(!row||row.qty===null)return null
  if(!part||row.revision!==part.revision)return <small>סה״כ {row.qty} · אין פירוט זמין</small>
  return <div className="breakdown">
    {Number(part.base)!==0&&<span>יתרה קודמת <bdi>{part.base}</bdi></span>}
    {part.workers.map(({worker,qty,correction})=><span key={String(correction)+worker}>
      {correction?'תיקון מנהל · ':''}<bdi>{worker}</bdi> <bdi>{qty}</bdi>
    </span>)}
    <b>סה״כ {row.qty}</b>
  </div>
}
function MissingList({reports,query,download,busy,manager,edit,remove}){
  const visible=reports.filter(p=>[p.barcode,p.name,...(p.workers||[]).map(w=>w.worker)].some(v=>v.toLowerCase().includes(query)))
  return <section className="reports">
    <h2>מוצרים שלא קיימים בקטלוג</h2>
    <small>{manager?'דיווחי הסבב הנוכחי · נכללים בייצוא המאוחד':'מוצרים שספרת בסבב הנוכחי'}</small>
    {manager&&<button className="reportLink" onClick={download} disabled={busy||!reports.length}>
      <FileSpreadsheet size={20}/>הורדת כל המוצרים החסרים ל־Excel ({reports.length})<Download size={17}/>
    </button>}
    {!visible.length&&<p>{query?'לא נמצאו דיווחים מתאימים':'עדיין אין דיווחים בסבב הזה'}</p>}
    {visible.map(p=><article key={p.barcode}>
      <div className="line"><span>{p.name}<br/><bdi dir="ltr">{p.barcode}</bdi></span><strong>סה״כ {p.qty}</strong></div>
      {manager?p.workers.map(r=><div className="line" key={String(r.correction)+r.worker}><span>{r.correction?'תיקון מנהל · ':''}{r.worker}</span><bdi dir="ltr">{r.qty}</bdi></div>):<div className="line">הספירה שלי <bdi>{p.own}</bdi></div>}
      <div className="reportActions">
        <button className="reportLink" disabled={busy} onClick={()=>edit(p)}><Pencil size={17}/>{manager?'שינוי כמות ספירה':'שינוי הספירה שלי'}</button>
        {manager&&<button className="removeReport" disabled={busy} aria-label={'מחיקת '+p.name} onClick={()=>remove(p)}><Trash2 size={17}/>מחיקה</button>}
      </div>
    </article>)}
  </section>
}
function TeamPin(){
  const [pin,setPin]=useState('')
  const [cursor,move]=useState(0)
  function enter(input){
    const clean=input.value.replace(/[^0-9]/g,'').slice(0,4)
    input.value=clean
    setPin(clean)
    move(input.selectionStart??clean.length)
  }
  return <label>קוד צוות
    <span className="pin" dir="ltr">
      <input aria-label="קוד צוות, ארבע ספרות" name="pin" type="password"
        inputMode="numeric" autoComplete="current-password" required pattern="[0-9]{4}"
        maxLength={4} value={pin} onChange={e=>enter(e.target)}
        onSelect={e=>move(e.target.selectionStart)}
        onPaste={e=>{
          e.preventDefault()
          const digits=e.clipboardData.getData('text').replace(/[^0-9]/g,'')
          if(digits){e.target.value=digits;enter(e.target)}
        }}
        onClick={e=>{
          const input=e.currentTarget,rect=input.getBoundingClientRect()
          const pos=Math.max(0,Math.min(pin.length,Math.floor(4*(e.clientX-rect.left)/rect.width)))
          input.setSelectionRange(pos,Math.min(pin.length,pos+1))
          move(pos)
        }}/>
      {[0,1,2,3].map(i=><span key={i} aria-hidden="true"
        className={i===Math.min(3,cursor)?'active':''}>{pin[i]?'●':''}</span>)}
    </span>
  </label>
}
export default function Home(){
  const [data,setData]=useState(null),[counts,update]=useState(new Map()),[busy,wait]=useState(false)
  const [last,setLast]=useState(null)
  const [numericPin,setNumericPin]=useState(true)
  const [worker,identify]=useState(''),[syncState,status]=useState('מתחבר…')
  const versions=useRef(new Map()),saving=useRef(false)
  const generation=useRef(null)
  const [review,setReview]=useState(null)
  const [barcodeDraft,draft]=useState('')
  const [missing,setMissing]=useState([]),[parts,setParts]=useState({})
  const [removal,setRemoval]=useState(null)
  const [known,setKnown]=useState(null)
  const [title,setTitle]=useState('')
  const request=useRef(null)
  function requestId(payload){
    const key=JSON.stringify(payload)
    if(request.current?.key!==key)request.current={key,id:crypto.randomUUID()}
    return request.current.id
  }
  function applyBarcodes(barcodes){
    if(!barcodes||!Object.keys(barcodes).length)return
    setData(current=>{
      if(!current)return current
      const needs=p=>!p.barcode&&Object.hasOwn(barcodes,p.id)
      if(!current.products.some(needs))return current
      return {...current,products:current.products.map(p=>needs(p)?{...p,barcode:barcodes[p.id]}:p)}
    })
  }
  const [mine,setMine]=useState({})
  function ownQty(id){
    return Object.hasOwn(mine,id)&&mine[id].revision===versions.current.get(id)?.revision?mine[id].qty:undefined
  }
  function merge({rows,generation:round,barcodes,parts,missing,myReports,own}){
    applyBarcodes(barcodes)
    if(generation.current!==null&&round<generation.current)return
    if(own||generation.current!==round)setMine(own||{})
    if(parts)setParts(parts)
    if(missing||myReports)setMissing(missing||myReports)
    if(round!==generation.current){
      if(!missing&&!myReports)setMissing([])
      if(!parts)setParts({})
      if(generation.current!==null){
        reset();placeNotice()
      }
      versions.current.clear()
      generation.current=round
    }
    for(const row of rows){
      if(row.revision>(versions.current.get(row.id)?.revision||0))versions.current.set(row.id,row)
    }
    update(new Map([...versions.current.values()].filter(r=>r.qty!==null).map(r=>[r.id,String(r.qty)])))
  }
  function placeNotice(){
    show('');tell('התחילה ספירה חדשה. הרשימה עודכנה לכל הצוות.')
  }
  function reviewReset(){
    const changes=[...versions.current.values()].reduce((total,row)=>total+row.revision-generation.current,0)
    setReview({generation:generation.current,changes,size:counts.size})
    tell('');show('reset')
  }
  async function resetTeam(){
    if(saving.current)return
    saving.current=true;wait(true)
    try{
      const state=await team('reset',{generation:review.generation,changes:review.changes,confirm:true})
      merge(state);reset();placeNotice()
    }catch(e){
      if(e.status===401){leave();show('login');return}
      if(e.status===409)await team('counts').then(merge).catch(()=>{})
      show('');tell(e.message)
    }finally{saving.current=false;wait(false)}
  }
  function leave(){
    setMissing([]);setParts({});request.current=null
    generation.current=null;versions.current.clear();update(new Map());identify('');setData(null);close();reset()
  }
  async function connect(event){
    event?.preventDefault()
    const fields=event?Object.fromEntries(new FormData(event.currentTarget)):null
    wait(true);tell('')
    try{
      if(fields)await team('login',fields)
      const result=await team('catalog')
      const rows=await team('counts')
      identify(result.worker);setData({...result,columns:8,withQuantity:false})
      generation.current=null;versions.current.clear();merge(rows);close();reset()
    }catch(e){
      if(e.status===401){
        if(e.numericPin!==undefined)setNumericPin(e.numericPin)
        show('login')
      }
      if(fields||e.status!==401)tell(e.message)
    }finally{wait(false)}
  }
  useEffect(()=>{
    if(shared&&worker)return follow(merge,status,()=>{leave();show('login')})
  },[worker])
  const [q,search]=useState(''),[tab,filter]=useState(0),[limit,more]=useState(40)
  const [mode,show]=useState(''),[item,pick]=useState(null),[qty,set]=useState(''),[msg,tell]=useState('')
  const [all,scope]=useState(false),file=useRef(),input=useRef(),camera=useRef(false)
  const products=data?.products||[]
  const itemCode=item?.barcode||products.find(p=>p.id===item?.id)?.barcode
  const assigning=mode==='barcodeScan'||mode==='barcodeConfirm'
  const otherCode=alternate(barcodeDraft)
  const duplicate=assigning&&barcodeDraft?products.find(p=>(p.barcode===barcodeDraft||p.barcode===otherCode)&&p.id!==item.id):null
  function returnToItem(){
    if(busy)return
    draft('');tell('');show('edit')
  }
  function scanBarcode(){
    draft('');tell('');show('barcodeScan')
  }
  async function assignBarcode(){
    if(saving.current||itemCode||duplicate||!data.manager)return
    saving.current=true;wait(true)
    try{
      const result=await team('assignBarcode',{id:item.id,barcode:barcodeDraft})
      applyBarcodes({[result.id]:result.barcode})
      if(generation.current!==item.generation)return
      draft('');tell('');show('edit')
    }catch(e){
      if(e.status===401){leave();show('login');return}
      tell(e.message)
      if(e.status===409)await team('counts').then(merge).catch(()=>{})
    }finally{saving.current=false;wait(false)}
  }
  const [headers,includeHeaders]=useState(true)
  const [operation,selectOperation]=useState('add')
  const [editingReport,setEditingReport]=useState(false)
  const currentReport=mode==='missing'&&known?missing.find(p=>p.barcode===known.barcode):null
  const reportChanged=mode==='missing'&&known&&(
    (known.listed&&!currentReport)||(editingReport&&currentReport?.revision>known.revision))
  const removalChanged=mode==='deleteMissing'&&!missing.some(p=>p.barcode===removal.barcode&&p.revision===removal.revision)
  const [wrong,setWrong]=useState('')
  const wrongInput=useRef()
  const qtyInput=useRef()
  const excluded=mode==='export'?products.filter(p=>!p.barcode&&(all||counts.has(p.id))):[]
  const eligible=counts.size-excluded.filter(p=>counts.has(p.id)).length
  const previous=shared&&item?counts.get(item.id):item?.previous
  const repeat=previous!==undefined
  const changing=operation!=='add'
  const self=operation==='self'
  const employee=shared&&!data?.manager
  function newTotal(){
    if(self)return correctedTotal(previous,item.own,totalQty(undefined,qty,'add'))
    return totalQty(previous,qty,operation,wrong)
  }
  const stale=shared&&mode==='edit'&&changing&&item.revision!==(versions.current.get(item.id)?.revision??generation.current)
  let preview
  if(mode==='missing'&&known&&qty.trim()){
    try{
      const value=totalQty(undefined,qty,'add')
      preview=!editingReport?totalQty(known.qty,value,'add'):employee?correctedTotal(known.qty,known.own,value):value
    }catch{/* Validate on submit. */}
  }
  if(mode==='edit'&&repeat&&qty.trim()){
    try{preview=newTotal()}catch{/* Validation is shown on save. */}
  }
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
  async function start(){
    if(shared)return connect()
    wait(true);tell('')
    try{
      const response=await fetch('/api/catalog',{cache:'no-store'})
      if(!response.ok)throw Error()
      await load(await response.blob(),true)
    }catch{
      wait(false)
      tell('הרשימה המובנית אינה זמינה כאן. אפשר לפתוח קובץ מהמכשיר.')
    }
  }
  useEffect(()=>{
    if(!shared)catalogFile().then(setLast).catch(()=>{})
  },[])
  useEffect(()=>{
    if(shared)return
    function sync(e){if(e.key===data?.key)update(new Map(JSON.parse(e.newValue||'[]')))}
    window.addEventListener('storage',sync)
    return ()=>window.removeEventListener('storage',sync)
  },[data?.key])
  function edit(p,scan=false,entered='',change=false){
    request.current=null
    camera.current=scan
    const current=versions.current.get(p.id)
    const own=ownQty(p.id)
    pick({...p,own,entered,previous:counts.get(p.id),lastWorker:current?.worker,generation:generation.current,revision:current?.revision??generation.current})
    selectOperation(change?(employee?'self':'replace'):'add');setWrong('');set(change?(employee?own:counts.get(p.id)):'');tell('');show('edit')
  }
  function switchOperation(op){
    selectOperation(op);tell('');setWrong('');set(op==='self'?item.own:op==='replace'?previous:'')
    requestAnimationFrame(()=>{const field=op==='correct'?wrongInput.current:qtyInput.current;field?.focus();field?.select()})
  }
  function manual(){
    close();reset();setTimeout(()=>input.current?.focus(),50)
  }
  async function lookup(code,scan,verified=false){
    if(!code||busy)return
    const matched=productMatches(products,code)
    if(matched.length===1)return edit(matched[0],scan,code)
    if(shared&&!matched.length&&(scan||verified||/^[A-Za-z0-9][A-Za-z0-9._/-]{0,63}$/.test(code))){
      camera.current=scan
      request.current=null
      draft(code);setTitle('');setKnown(null);setEditingReport(false);set('');tell('')
      if(!/^[A-Za-z0-9][A-Za-z0-9._/-]{0,63}$/.test(code))return show('verify')
      const round=generation.current
      show('checking');wait(true)
      try{
        const result=await team('lookupMissing',{barcode:code})
        if(round!==generation.current)return
        if(result.generation!==round){await team('counts').then(merge);return}
        if(result.product){
          const p=result.product
          setKnown({...p,listed:missing.some(row=>row.barcode===p.barcode)});setTitle(p.name);draft(p.barcode);show('missing')
        }else show(verified?'missing':'verify')
      }catch(e){
        if(e.status===401){leave();show('login');return}
        show('');tell(e.message)
      }finally{wait(false)}
      return
    }
    close();reset();search(code);window.scrollTo(0,0)
    tell(matched.length?'נמצאו כמה התאמות. בחרו פריט מהרשימה':'הקוד לא נמצא. חפשו לפי שם או מספר פריט')
  }
  function verifyCode(e){
    e.preventDefault()
    const code=barcodeDraft.trim()
    if(!/^[A-Za-z0-9][A-Za-z0-9._/-]{0,63}$/.test(code))return tell('הזינו ברקוד תקין באורך עד 64 תווים')
    lookup(code,camera.current,true)
  }
  function confirmRemoval(p){
    setRemoval({...p,generation:generation.current});tell('');show('deleteMissing')
  }
  async function deleteReport(){
    if(saving.current||removalChanged||!data.manager)return
    saving.current=true;wait(true);tell('')
    const {barcode,revision,generation:round,name}=removal
    try{
      await team('deleteMissing',{barcode,revision,generation:round,confirm:true})
      if(generation.current!==round)return
      setMissing(list=>list.filter(p=>p.barcode!==barcode||p.revision>revision))
      close();tell('המוצר הוסר מהסבב · '+name)
    }catch(e){
      if(e.status===401){leave();show('login');return}
      tell(e.message)
    }finally{
      if(generation.current===round)await team('counts').then(merge).catch(()=>{})
      saving.current=false;wait(false)
    }
  }
  function editReport(p){
    request.current=null;camera.current=false
    setKnown({...p,listed:true});draft(p.barcode);setTitle(p.name);tell('')
    setEditingReport(true);set(employee?p.own:p.qty);show('missing')
  }
  async function report(e){
    e.preventDefault()
    if(saving.current||reportChanged)return
    saving.current=true;wait(true)
    try{
      const next=e.nativeEvent.submitter?.name==='next'
      const payload={barcode:barcodeDraft,name:title.trim(),existing:!!known,qty:totalQty(undefined,qty,'add'),generation:generation.current}
      if(known)payload.revision=known.revision
      if(editingReport){
        payload.operation=employee?'self':'replace'
      }
      await team(editingReport?'correctMissing':'missing',{...payload,requestId:requestId(payload)})
      if(payload.generation!==generation.current)return
      close();if(tab!==4)reset()
      if(next)show('scan')
      else tell((editingReport?'הכמות תוקנה · ':'נוספו '+payload.qty+' יחידות · ')+payload.name)
      await team('counts').then(merge).catch(()=>{})
    }catch(e){
      if(e.status===401){leave();show('login');return}
      if(e.status===409)await team('counts').then(merge).catch(()=>{})
      tell(e.message)
    }finally{saving.current=false;wait(false)}
  }
  async function save(remove=false,next=false){
    if(saving.current||stale)return
    saving.current=true;wait(true)
    try{
      const value=remove?null:newTotal()
      if(shared){
        const payload={id:item.id,qty:remove?null:changing&&!self?value:totalQty(undefined,qty,'add'),operation:self?'self':changing?'replace':'add',revision:item.revision,generation:item.generation}
        const row=await team('save',{...payload,requestId:requestId(payload)})
        if(generation.current!==item.generation)return
        merge({rows:[row],generation:item.generation});close()
        if(next)show('scan')
        else if(!remove)tell('נשמרו '+row.qty+' יחידות · '+item.name)
        await team('counts').then(merge).catch(()=>{})
        return
      }
      const fresh=new Map(JSON.parse(localStorage.getItem(data.key)||'[]'))
      if(fresh.get(item.id)!==item.previous){update(fresh);throw Error('הכמות השתנתה בחלון אחר. סגרו ופתחו את הפריט מחדש')}
      if(remove)fresh.delete(item.id)
      else fresh.set(item.id,value)
      localStorage.setItem(data.key,JSON.stringify([...fresh]))
      update(fresh);close()
      if(next)show('scan')
      else if(!remove)tell('נשמרו '+fresh.get(item.id)+' יחידות · '+item.name)
    }catch(e){
      tell(e.message)
      if(e.status===409)await team('counts').then(merge).catch(()=>{})
      if(e.status===401){leave();show('login')}
    }finally{saving.current=false;wait(false)}
  }
  async function download(kind='catalog'){
    const outside=kind==='outside',combined=kind==='combined'
    wait(true);tell('')
    try{
      const a=document.createElement('a')
      const blob=shared?await team('export',{all,headers,format:'xlsx',missing:outside,combined,generation:generation.current}):new Blob([komaxExcel(products,counts,{all,headers})],{type:mime})
      a.href=URL.createObjectURL(blob)
      a.download=(outside?'OCD-outside-catalog-':combined?'OCD-combined-':'OCD-count-')+Date.now()+'.xlsx'
      a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);close()
    }catch(e){tell(e.message)}finally{wait(false)}
  }
  const term=q.trim().toLowerCase()
  const equivalents=zeroVariants(term)
  const rows=products.filter(p=>(!tab||[true,!counts.has(p.id),counts.has(p.id),!p.barcode][tab])&&
    (!term||equivalents.has(p.barcode)||[p.name,p.id,p.barcode].some(s=>s.toLowerCase().includes(term))))
  const choose=()=>file.current.click()
  const percent=Math.floor(counts.size*100/(products.length||1))
  return <main>
    <header><img className="brand" src="/ocd-superclean.webp" width="482" height="349" alt="OCD SuperClean"/>
      {data?<div className="actions">{shared?<button onClick={()=>team('logout').then(leave).catch(()=>tell('היציאה נכשלה'))}>יציאה</button>:<button aria-label="החלפת קובץ" onClick={choose} disabled={busy}><Upload size={19}/></button>}
      <button disabled={!counts.size&&!(data.manager&&missing.length)} onClick={()=>{tell('');scope(false);show('export')}}><Download size={18}/>ייצוא</button></div>:<span>{shared?'ספירה משותפת':<><HardDrive size={16}/>שמירה במכשיר</>}</span>}
    </header>
    <input ref={file} type="file" hidden accept=".xls" onChange={e=>{load(e.target.files[0]);e.target.value=''}}/>
    {!mode&&msg&&<aside role="status">{msg}<button onClick={()=>tell('')} aria-label="הסתרה"><X size={17}/></button></aside>}
    {!data?<section className="intro" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();if(!shared)load(e.dataTransfer.files[0])}}>
      <Box/><h1>ספירת מלאי</h1>
      <p>סרקו מוצר, הזינו כמות והמשיכו לפריט הבא.<br/>{shared?'הספירה מתעדכנת אצל כל הצוות.':'הספירה נשמרת במכשיר הזה.'}</p>
      <button className="cta" onClick={start} disabled={busy}><ScanBarcode/>{busy?'טוען רשימה…':'בואו נתחיל'}</button>
      {last&&<button disabled={busy} onClick={()=>load(last,true)}><FileSpreadsheet size={16}/>המשך מהקובץ שהועלה</button>}
      {!shared&&msg&&<button onClick={choose} disabled={busy}><Upload size={16}/>פתיחת קובץ מהמכשיר</button>}
    </section>:<>
    <section className="summary">
      <div className="summaryTitle"><h1>ספירת מלאי</h1>
        {data.manager&&<button className="restart" disabled={busy||!counts.size} onClick={reviewReset}>איפוס ספירה</button>}
      </div>
      {shared&&<small role="status">{worker} · {data.manager?'מנהל · ':''}{syncState}</small>}
      <div className="line"><span><b>{number(counts.size)}</b> מתוך {number(products.length)} פריטים</span><strong>{percent}%</strong></div>
      <progress value={counts.size} max={products.length}/>
      {shared&&<button className="reportLink" onClick={()=>{search('');filter(tab===4?0:4);tell('')}}>
        {tab===4?'חזרה לספירת מלאי':(data.manager?'מוצרים שלא קיימים בקטלוג · ':'הספירות שלי מחוץ לקטלוג · ')+missing.length}<ChevronLeft size={18}/>
      </button>}
    </section>
    <div className="tools">
      <label className="search"><Search size={21}/><input ref={input} type="search" placeholder={tab===4?(data.manager?'חיפוש לפי ברקוד, מוצר או עובד':'חיפוש לפי ברקוד או מוצר'):'חיפוש לפי שם, מספר פריט או ברקוד'} value={q}
       onChange={e=>{search(e.target.value);tell('');more(40)}} onKeyDown={e=>{if(e.key==='Enter'&&tab!==4){e.preventDefault();lookup(e.currentTarget.value.trim(),false)}}}/></label>
      {tab!==4&&<nav>{['הכול','טרם נספרו','נספרו','ללא ברקוד'].map((s,i)=><button key={s} aria-pressed={tab===i} onClick={()=>{filter(i);more(40);tell('')}}>{s}</button>)}</nav>}
    </div>
    {tab===4&&shared?<MissingList reports={missing} query={term} busy={busy} manager={data.manager} edit={editReport} remove={confirmRemoval} download={()=>download('outside')}/>:<section className="list">
      {shared&&!rows.length&&/^[A-Za-z0-9][A-Za-z0-9._/-]{0,63}$/.test(q.trim())&&<button onClick={()=>lookup(q.trim(),false)}>בדיקת ברקוד ודיווח למנהל</button>}
      {!rows.length&&<center><PackageOpen/><p>אין פריטים להצגה</p><button onClick={reset}>לכל הפריטים</button></center>}
      {rows.slice(0,limit).map(p=><div className="productRow" key={p.id}><button onClick={()=>edit(p)}>
        <div>{p.name}<small>פריט <bdi>{p.id}</bdi> · {p.barcode?<bdi>{p.barcode}</bdi>:'ללא ברקוד'}</small>
        {data.manager?<Breakdown part={parts[p.id]} row={versions.current.get(p.id)}/>:shared&&counts.has(p.id)&&<small>עדכון אחרון על ידי {versions.current.get(p.id)?.worker}</small>}</div>
        {counts.has(p.id)?<strong><Check size={16}/>{counts.get(p.id)}</strong>:<ChevronLeft size={18}/>}
      </button>
      {counts.has(p.id)&&(!employee||ownQty(p.id)!==undefined)&&<button className="changeCount" aria-label={'שינוי כמות ספירה של '+p.name} onClick={()=>edit(p,false,'',true)}><Pencil size={17}/>שינוי</button>}
      </div>)}
      {limit<rows.length&&<button onClick={()=>more(limit+40)}>הצגת מוצרים נוספים</button>}
    </section>}
    <div className="dock"><button className="cta" onClick={()=>{tell('');show('scan')}}><ScanBarcode/>סריקת מוצר</button></div>
    </>}
    {mode&&<Modal close={()=>{if(!busy)assigning?returnToItem():close()}}>
      {mode==='barcodeScan'?<Scanner close={returnToItem} onRead={code=>{draft(code);show('barcodeConfirm')}}/>:
      mode==='scan'?<Scanner close={close} manual={manual} onRead={code=>lookup(code,true)}/>:<section className="sheet">
      <button className="close" aria-label="סגירה" disabled={busy} onClick={assigning?returnToItem:close}><X/></button>
      {mode==='login'?<form className="login" onSubmit={connect}>
        <h2>כניסה לספירה</h2>
        <label>שם העובד<input name="worker" autoFocus required maxLength={59} autoComplete="name"/></label>
        {numericPin?<TeamPin/>:<label>קוד צוות<input name="pin" type="password" dir="ltr" required autoComplete="current-password"/></label>}
        {msg&&<p role="alert">{msg}</p>}
        <button disabled={busy} className="cta">{busy?'מתחבר…':'כניסה'}</button>
      </form>:mode==='verify'?<form className="login" onSubmit={verifyCode}>
        <h2>הברקוד לא נמצא בקטלוג</h2>
        <p>המספר תואם לברקוד שעל המוצר? אם לא, אפשר לתקן אותו כאן או לסרוק שוב.</p>
        <label>מספר ברקוד<input required dir="ltr" value={barcodeDraft} onChange={e=>{draft(e.target.value);tell('')}}/></label>
        {msg&&<p role="alert">{msg}</p>}
        <button className="cta">אישור ובדיקת הברקוד</button>
        <button type="button" onClick={()=>{tell('');show('scan')}}><ScanBarcode/>סריקה חוזרת</button>
        <button type="button" onClick={manual}>חיפוש לפי שם</button>
      </form>:mode==='checking'?<p role="status">בודק את הברקוד ברשימת הצוות…</p>
      :mode==='missing'?<form className="login" onSubmit={report}>
        <h2>{known?known.name:'דיווח על מוצר חסר'}</h2>
        <div className="prior">מחוץ לקטלוג · <bdi dir="ltr">{barcodeDraft}</bdi>
          {known&&<div><strong>כבר נספרו <bdi>{known.qty}</bdi> יחידות</strong></div>}
        </div>
        {!editingReport&&<button type="button" disabled={busy} onClick={()=>{tell('');show('verify')}}>תיקון ברקוד</button>}
        {known&&(!employee||known.own!==undefined)&&<>
          {employee&&<small>הספירה שלי · {known.own} יחידות</small>}
          <div className="operations">
            <button type="button" aria-pressed={!editingReport} disabled={busy||!editingReport} onClick={()=>{setEditingReport(false);set('');tell('')}}>הוספה לקיים</button>
            <button type="button" aria-pressed={editingReport} disabled={busy||editingReport} onClick={()=>{setEditingReport(true);set(employee?known.own:known.qty);tell('')}}>{employee?'שינוי הספירה שלי':'שינוי כמות ספירה'}</button>
          </div>
        </>}
        {!known&&<label>שם הפריט<input required maxLength={160} value={title} onChange={e=>setTitle(e.target.value)}/></label>}
        <label>{editingReport?(employee?'כמה יחידות ספרת בסך הכול?':'מה הסכום הנכון לכל העובדים יחד?'):known?'כמה יחידות להוסיף?':'כמות שספרת'}<input required autoFocus={!!known} onFocus={e=>e.target.select()} dir="ltr" inputMode="decimal" value={qty} onChange={e=>set(e.target.value)}/></label>
        {reportChanged?<p role="alert">הספירה השתנתה. פתחו את המוצר מחדש.</p>:known&&preview!==undefined&&<div className="result" role="status">סה״כ לאחר השמירה <bdi dir="ltr">{!editingReport&&known.qty+' + '+qty+' = '}<strong>{preview}</strong></bdi></div>}
        {!known&&<p>הצוות יוכל לסרוק את הברקוד ולהוסיף כמות. המוצר יישמר בנפרד מהקטלוג.</p>}
        {msg&&<p role="alert">{msg}</p>}
        <button className="cta" disabled={busy||reportChanged||!title.trim()||!qty.trim()}>{busy?'שומר…':editingReport?'שמירת שינוי':known?'הוספה לכמות הקיימת':'הוספת מוצר לרשימת המנהל'}</button>
        {camera.current&&<button type="submit" name="next" disabled={busy||reportChanged||!title.trim()||!qty.trim()}><ScanBarcode/>שמירה וסריקה הבאה</button>}
      </form>:mode==='deleteMissing'&&data.manager?<>
        <h2>למחוק את המוצר מהסבב?</h2>
        <div className="prior"><strong>{removal.name}</strong>
          <div>ברקוד <bdi dir="ltr">{removal.barcode}</bdi> · סה״כ {removal.qty} יחידות</div>
        </div>
        <p>כל הדיווחים על המוצר יוסרו מרשימות הצוות ומקובצי האקסל הבאים. ההיסטוריה תישמר.</p>
        {(msg||removalChanged)&&<p role="alert">{msg||'הספירה השתנתה. בדקו את המוצר מחדש לפני המחיקה.'}</p>}
        <button className="cta danger" disabled={busy||removalChanged} onClick={deleteReport}><Trash2 size={19}/>{busy?'מוחק…':'אישור מחיקה מהסבב'}</button>
        <button disabled={busy} onClick={close}>ביטול</button>
      </>:mode==='reset'?<>
        <h2>להתחיל ספירה חדשה?</h2>
        <p>האיפוס יחזיר את כל הפריטים למצב ״טרם נספר״ אצל כל העובדים. מספר הפריטים שנספרו כעת הוא <b>{number(review.size)}</b>.</p>
        <p>רשימת המוצרים וההיסטוריה יישמרו. כדי לשמור עותק באקסל, ייצאו את הספירה לפני האיפוס.</p>
        {!!missing.length&&<p>גם דיווחי המוצרים החסרים יעברו להיסטוריה ולא יוצגו בסבב הבא.</p>}
        <button className="cta danger" disabled={busy} onClick={resetTeam}>{busy?'מאפס…':'אישור איפוס לכל הצוות'}</button>
        <button disabled={busy} onClick={close}>ביטול</button>
      </>:mode==='barcodeConfirm'?<>
        <small>שיוך ברקוד · פריט {item.id}</small><h2>{item.name}</h2>
        <div className="prior codePreview"><small>הברקוד שנסרק</small><bdi dir="ltr">{barcodeDraft}</bdi></div>
        {itemCode?<p role="alert">לפריט כבר שויך ברקוד {itemCode}.</p>:duplicate?
          <p role="alert">הברקוד כבר משויך לפריט {duplicate.id} · {duplicate.name}</p>:
          <p>הברקוד יישמר לכל הצוות. לא ניתן להחליף אותו מכאן לאחר האישור.</p>}
        {msg&&<p role="alert">{msg}</p>}
        {!itemCode&&!duplicate&&<button className="cta" disabled={busy} onClick={assignBarcode}><Check/>{busy?'שומר…':'אישור ושמירת ברקוד'}</button>}
        {!itemCode&&<button disabled={busy} onClick={scanBarcode}><ScanBarcode/>סריקה חוזרת</button>}
        <button disabled={busy} onClick={returnToItem}>חזרה לפריט</button>
      </>:mode==='edit'?<>
        <small>פריט {item.id} · {itemCode||'ללא ברקוד'}</small><h2>{item.name}</h2>
        {item.entered&&item.entered!==itemCode&&zeroVariants(item.entered).has(itemCode)&&
          <small>הקוד <bdi>{item.entered}</bdi> תואם לברקוד לאחר התאמת אפסים מובילים</small>}
        {data.manager&&!itemCode&&<button className="assign" disabled={busy} onClick={scanBarcode}><ScanBarcode/>סריקת ברקוד חדש</button>}
        {repeat?<>
          <div className="prior"><strong>כבר נספרו <bdi>{previous}</bdi> יחידות</strong>
            {data.manager?<Breakdown part={parts[item.id]} row={versions.current.get(item.id)}/>:shared&&<small>עדכון אחרון על ידי <bdi>{versions.current.get(item.id)?.worker}</bdi></small>}
          </div>
          {employee&&item.own!==undefined&&<small>מתוך הסכום הזה ספרת <bdi>{item.own}</bdi> יחידות</small>}
          {(!employee||item.own!==undefined)&&<div className="operations" role="group" aria-label="עדכון הכמות">
            <button aria-pressed={!changing} disabled={busy||!changing} onClick={()=>switchOperation('add')}>הוספה לקיים</button>
            <button aria-pressed={changing} disabled={busy||changing} onClick={()=>switchOperation(employee?'self':'replace')}>{employee?'שינוי הספירה שלי':'שינוי כמות ספירה'}</button>
          </div>}
          {changing&&!self&&<label className="singleCorrection"><input type="checkbox" disabled={busy} checked={operation==='correct'} onChange={e=>switchOperation(e.target.checked?'correct':'replace')}/>תיקון דיווח בודד מתוך הסכום</label>}
          {operation==='correct'&&<label className="wrongQty">הכמות שהוזנה בטעות<input ref={wrongInput} inputMode="decimal" value={wrong} onChange={e=>setWrong(e.target.value)} /></label>}
          <small>{self?'כמה יחידות ספרת בסך הכול בפריט הזה?':operation==='add'?'כמה יחידות להוסיף?':operation==='correct'?'מה הכמות הנכונה בדיווח הזה?':'מה הסכום הנכון לכל העובדים יחד?'}</small>
        </>:<p>כמה יחידות ספרת?</p>}
        <div className="step" dir="ltr">
        <button aria-label="הפחתה" onClick={()=>set(String(Math.max(0,Number(qty.replace(',','.'))-1)))}><Minus/></button>
        <input ref={qtyInput} autoFocus={!repeat&&!(data.manager&&!itemCode)} inputMode="decimal" aria-label="כמות" placeholder="0" value={qty} onFocus={e=>e.target.select()} onChange={e=>set(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')save()}}/>
        <button aria-label="הוספה" onClick={()=>set(String(Number(qty.replace(',','.'))+1))}><Plus/></button></div>
        {msg&&<p role="alert">{msg}</p>}
        {stale?<p role="alert">הספירה השתנתה במכשיר אחר. יש לסגור ולפתוח את הפריט מחדש.</p>:repeat&&preview!==undefined&&<div className="result" role="status">סה״כ לאחר השמירה <bdi dir="ltr">{operation==='add'?previous+' + '+qty+' = ':operation==='correct'?previous+' − '+wrong+' + '+qty+' = ':''}<strong>{preview}</strong></bdi></div>}
        <button className="cta" disabled={busy||stale} onClick={()=>save(false,camera.current)}>{camera.current?<ScanBarcode/>:<Check/>}{busy?'שומר…':camera.current?'שמירה וסריקה הבאה':changing?'שמירת שינוי':'שמירת כמות'}</button>
        {camera.current&&<button disabled={busy||stale} onClick={()=>save()}>שמירה וסיום</button>}
        {!changing&&item.previous!==undefined&&(!shared||data.manager)&&<button onClick={()=>save(true)}>ביטול הספירה לפריט</button>}
      </>:<>
        <h2>ייצוא לאקסל</h2><p>נספרו {number(counts.size)} פריטים מהקטלוג, מתוכם {[...counts.values()].filter(v=>Number(v)===0).length} בכמות אפס.</p>
        <select aria-label="שורות לייצוא" value={+all} onChange={e=>scope(e.target.value==='1')}><option value="0">רק פריטים שנספרו</option><option value="1">כל הרשימה</option></select>
        {all&&<p>הכמות תישאר ריקה לפריטים שלא נספרו.</p>}
        <p>שתי עמודות בלבד לקומאקס · ברקוד וכמות</p>
        <label className="headers"><input type="checkbox" checked={headers} onChange={e=>includeHeaders(e.target.checked)}/>כולל שורת כותרות</label>
        {!!excluded.length&&<p role="alert">פריטים ללא ברקוד לא ייכללו בקובץ · {excluded.map(p=>p.id).join(', ')}</p>}
        {msg&&<p role="alert">{msg}</p>}
        {data.manager&&<><button className="cta" disabled={busy||(!eligible&&!missing.length)} onClick={()=>download('combined')}><Download/>הורדת קובץ מאוחד</button>
          <p>כולל את הבחירה מהקטלוג ועוד {number(missing.length)} מוצרים מחוץ לקטלוג</p></>}
        <button className={data.manager?'assign':'cta'} disabled={busy||!eligible} onClick={()=>download()}><Download/>{data.manager?'הורדת הקטלוג בלבד':'הורדת XLSX'}</button>
        {busy&&<small role="status">מכין קובץ…</small>}
      </>}
      </section>}
    </Modal>}
  </main>
}

