import {createClient} from '@supabase/supabase-js'
import {createHmac,timingSafeEqual} from 'node:crypto'
import {komaxExcel,missingExcel,mime} from '../../../komax'
import {missingProducts,findMissing,personalReport} from '../../../missing.cjs'
import {NextResponse} from 'next/server'
import {checkQty} from '../../../inventory'
import {marker,correctedTotal,contributions,personal} from '../../../contributions.cjs'
import {alternate,zeroVariants} from '../../../barcode.cjs'

const secret=process.env.INVA_SERVER_TOKEN
const code=process.env.INVA_TEAM_CODE
const cookie='inva_session'
const options={auth:{persistSession:false,autoRefreshToken:false},global:{headers:{'x-inva-token':secret},fetch:(url,init)=>fetch(url,{...init,cache:'no-store'})}}
const json=(body,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'private, no-store'}})
const sign=value=>createHmac('sha256',secret).update(value).digest('base64url')
function session(request){
  const [body,mac]=request.cookies.get(cookie)?.value.split('.')||[]
  if(!body||!mac||sign(body+code)!==mac)return null
  const user=JSON.parse(Buffer.from(body,'base64url').toString())
  return user.exp>Date.now()?user:null
}
const attempts=new Map()
async function login(request,{worker,pin},db){
  const ip=request.headers.get('x-real-ip')||'local'
  const now=Date.now()
  for(const [key,v] of attempts)if(v.until<now)attempts.delete(key)
  const state=attempts.get(ip)||{until:now+60000,n:0}
  if(state.n>=12)return json({error:'יותר מדי ניסיונות. נסו שוב בעוד דקה'},429)
  if(typeof worker!=='string'||!worker.trim()||worker.length>59||worker.trim().startsWith(marker))return json({error:'הזינו שם עובד תקין עד 59 תווים'},400)
  const value=typeof pin==='string'?pin.trim().toUpperCase():''
  const employee=timingSafeEqual(Buffer.from(sign(value)),Buffer.from(sign(code)))
  let manager=false
  if(!employee){
    state.n++;attempts.set(ip,state)
    if(/^\d{4}$/.test(value)){
      const {data,error}=await db.rpc('inva_manager_login',{proof:sign('manager:'+value)})
      if(error)throw error
      manager=data===true
    }
    if(!manager)return json({error:'קוד הכניסה שגוי'},401)
  }
  attempts.delete(ip)
  const body=Buffer.from(JSON.stringify({worker:worker.trim(),manager,exp:now+43200000})).toString('base64url')
  const res=json({worker:worker.trim()})
  res.cookies.set(cookie,body+'.'+sign(body+code),{httpOnly:true,sameSite:'strict',secure:request.nextUrl.protocol==='https:'||request.headers.get('x-forwarded-proto')==='https',path:'/',maxAge:43200})
  return res
}
async function read(db,table,fields){
  const rows=[]
  for(let offset=0;;offset+=500){
    const {error,data}=await db.from(table).select(fields).order(table==='inva_counts'?'id':'position').range(offset,offset+499)
    if(error||(!offset&&!data.length))throw Error('catalog unavailable')
    rows.push(...data)
    if(data.length<500)return rows
  }
}
async function snapshot(db){
  const {data,error}=await db.rpc('inva_state')
  if(error||!data)throw Error('snapshot unavailable')
  return data
}
async function review(db){
  const {data,error}=await db.rpc('inva_review')
  if(error||!data)throw error||Error('review unavailable')
  return {...data,parts:contributions(data.parts),missing:missingProducts(data.missing)}
}
export async function POST(request){
  if(!secret||!code)return json({error:'חסרה הגדרת צוות בשרת'},503)
  if(request.headers.get('content-type')!=='application/json'||request.headers.get('sec-fetch-site')==='cross-site')return json({},403)
  try{
    const body=await request.json()
    const {action,id,qty,revision}=body
    const db=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,options)
    if(action==='login')return await login(request,body,db)
    if(action==='logout'){
      const res=json({});res.cookies.delete(cookie);return res
    }
    const user=session(request)
    if(!user)return json({error:'יש להיכנס עם קוד צוות',numericPin:/^[0-9]{4}$/.test(code)},401)
    const {worker,manager=false}=user
    if(action==='assignBarcode'){
      if(manager!==true)return json({error:'רק מנהל יכול לשייך ברקוד'},403)
      const {barcode}=body
      if(typeof id!=='string'||typeof barcode!=='string'||!/^[A-Za-z0-9][A-Za-z0-9._/-]{0,63}$/.test(barcode))
        return json({error:'הקוד אינו ברקוד מוצר תקין. נסו לסרוק שוב.'},400)
      const equivalent=alternate(barcode)
      if(equivalent){
        const {data,error}=await db.from('inva_products').select('id').eq('barcode',equivalent).limit(1)
        if(error)throw error
        if(data.length)return json({error:'הברקוד כבר משויך למוצר אחר. נסו לסרוק שוב.'},409)
      }
      const privileged=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,{
        ...options,global:{...options.global,headers:{...options.global.headers,'x-inva-barcode':sign('authorize-barcode')}}
      })
      const {data,error}=await privileged.from('inva_products')
        .update({barcode,barcode_assigned_by:worker}).eq('id',id).select('id,barcode').maybeSingle()
      if(error?.code==='23505')return json({error:'הברקוד כבר משויך למוצר אחר. נסו לסרוק שוב.'},409)
      if(error)throw error
      if(!data)return json({error:'למוצר כבר שויך ברקוד. חזרו לכרטיס המוצר.'},409)
      return json(data)
    }
    if(action==='catalog'){
      const products=await read(db,'inva_products','id,name,barcode')
      return json({worker,manager,products})
    }
    if(action==='lookupMissing'){
      if(typeof body.barcode!=='string'||body.barcode.length>64)return json({},400)
      const state=await review(db)
      const item=findMissing(state.missing,body.barcode)
      // Never send manager breakdowns or other missing items to workers.
      return json({generation:state.generation,product:item?personalReport(item,worker):null})
    }
    if(action==='counts'){
      if(manager&&body.version===2)return json(await review(db))
      if(body.version===2){
        const {parts,missing,...state}=await review(db)
        return json({...state,own:personal(parts,worker),myReports:missing.map(p=>personalReport(p,worker)).filter(p=>p.own!==undefined)})
      }
      // Older clients still expect a plain list including reset revisions.
      const {data,error}=await db.rpc('inva_snapshot')
      if(error)throw error
      return json(data)
    }
    if(action==='deleteMissing'){
      if(manager!==true)return json({error:'רק מנהל יכול למחוק מוצר מחוץ לקטלוג'},403)
      const {barcode,generation,confirm}=body
      if(confirm!==true||typeof barcode!=='string'||!/^[A-Za-z0-9][A-Za-z0-9._/-]{0,63}$/.test(barcode)||
        !Number.isSafeInteger(generation)||generation<0||!Number.isSafeInteger(revision)||revision<1)return json({},400)
      const {data,error}=await db.rpc('inva_archive_missing',{round_id:generation,code:barcode,actor_name:worker,expected_revision:revision})
      if(error)throw error
      if(!data)return json({error:'המוצר השתנה או כבר נמחק. בדקו את הרשימה המעודכנת.'},409)
      return json({ok:true})
    }
    if(action==='reset'){
      if(manager!==true)return json({error:'רק מנהל יכול לאפס ספירה'},403)
      const {generation,changes,confirm}=body
      if(confirm!==true||!Number.isSafeInteger(generation)||generation<0||!Number.isSafeInteger(changes)||changes<1)return json({},400)
      const {data,error}=await db.rpc('inva_reset',{proof:sign('authorize-reset'),actor:worker,expected_generation:generation,expected_changes:changes})
      if(error)throw error
      if(!data)return json({error:'הספירה השתנתה. בדקו את הנתונים ואשרו מחדש.'},409)
      return json(await snapshot(db))
    }
    if(action==='save'||action==='missing'||action==='correctMissing'){
      const {generation,requestId,operation}=body
      if(!Number.isSafeInteger(generation)||generation<0||typeof requestId!=='string'||
        !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(requestId))
        return json({error:'רעננו את הדף לפני המשך הספירה'},409)
      if(action!=='save'||qty!==null){try{checkQty(qty)}catch(e){return json({error:e.message},400)}}
      const args={rid:requestId,round_id:generation,actor_name:worker,units:qty}
      if(action==='correctMissing'){
        if(operation!==(manager?'replace':'self'))return json({error:'אין הרשאה לתיקון הזה'},403)
        if(typeof body.barcode!=='string'||!Number.isSafeInteger(revision)||revision<1)return json({},400)
        const state=await review(db)
        const item=state.missing.find(p=>p.barcode===body.barcode)
        if(!item||state.generation!==generation||revision!==item.revision)
          return json({error:'הספירה השתנתה. פתחו את המוצר מחדש.'},409)
        if(!manager){
          const {own}=personalReport(item,worker)
          if(own===undefined)return json({error:'אפשר לשנות רק ספירה שלך'},403)
          try{checkQty(correctedTotal(item.qty,own,qty))}catch(e){return json({error:e.message},400)}
        }
        const {data,error}=await db.rpc('inva_correct_missing',{...args,code:item.barcode,expected_revision:revision,change_total:manager})
        if(error?.code==='22003')return json({error:'הכמות גדולה מדי'},400)
        if(error)throw error
        if(!data)return json({error:'הספירה השתנתה. פתחו את המוצר מחדש.'},409)
        return json({ok:true})
      }
      if(action==='missing'){
        const {barcode,name}=body
        if(typeof barcode!=='string'||!/^[A-Za-z0-9][A-Za-z0-9._/-]{0,63}$/.test(barcode)||
           typeof name!=='string'||!name.trim()||name.length>160)return json({error:'בדקו את הברקוד ואת שם הפריט'},400)
        const state=await review(db)
        const existing=findMissing(state.missing,barcode)
        if(state.generation!==generation||(!existing&&body.existing)||
          (existing&&existing.name!==name.trim()))
          return json({error:'פרטי המוצר השתנו. סרקו שוב כדי לבדוק את השם והכמות.'},409)
        const code=existing?.barcode||barcode
        const params={...args,code,variants:[...zeroVariants(code)],title_text:existing?.name||name.trim()}
        const {data,error}=existing
          ?await db.rpc('inva_append_missing',{...params,seen_revision:Number.isSafeInteger(revision)?revision:existing.revision})
          :await db.rpc('inva_report_missing',params)
        if(error)throw error
        if(!data)return json({error:'פרטי הברקוד השתנו או שהסבב התחלף. חפשו שוב את הברקוד.'},409)
        return json({ok:true})
      }
      if(typeof id!=='string'||!Number.isSafeInteger(revision)||revision<0)return json({},400)
      if(operation==='self'&&!manager&&qty!==null){
        if(worker.length>59||worker.startsWith(marker))return json({error:'יש להתחבר מחדש בשם תקין'},403)
        const state=await review(db)
        const own=personal(state.parts,worker)
        if(!Object.hasOwn(own,id))return json({error:'אפשר לשנות רק ספירה שלך'},403)
        const row=state.rows.find(r=>r.id===id)
        if(state.generation!==generation||row?.revision!==revision||own[id].revision!==revision)
          return json({error:'הספירה השתנתה. פתחו את הפריט מחדש.'},409)
        let units
        try{units=checkQty(correctedTotal(row.qty,own[id].qty,qty))}
        catch(e){return json({error:e.message},400)}
        const {data,error}=await db.rpc('inva_contribute',{...args,actor_name:marker+worker,units,sku:id,replace_revision:revision})
        if(error)throw error
        if(!data)return json({error:'הספירה השתנתה. פתחו את הפריט מחדש.'},409)
        return json(data)
      }
      if(!manager&&(operation!=='add'||qty===null))return json({error:'רק מנהל יכול להחליף או לבטל ספירה'},403)
      if(qty!==null){
        if(!['add','replace'].includes(operation))return json({},400)
        const {data,error}=await db.rpc('inva_contribute',{...args,sku:id,replace_revision:operation==='replace'?revision:null})
        if(error?.code==='22003')return json({error:'הכמות הכוללת גדולה מדי'},400)
        if(error)throw error
        if(!data)return json({error:'הספירה השתנתה. פתחו את הפריט מחדש.'},409)
        return json(data)
      }
      const {data,error}=await db.from('inva_counts').update({qty,worker}).eq('id',id).eq('revision',revision).select().maybeSingle()
      if(error)throw error
      if(!data)return json({error:'עובד אחר עדכן את הפריט. סגרו ופתחו אותו מחדש לפני שמירה.'},409)
      return json(data)
    }
    if(action==='export'){
      if(body.format!=='xlsx')return json({error:'רעננו את הדף לקבלת הייצוא החדש'},409)
      if(body.missing===true){
        if(!manager)return json({error:'ייצוא מוצרים מחוץ לקטלוג זמין למנהל בלבד'},403)
        const state=await review(db)
        if(state.generation!==body.generation)return json({error:'הסבב התחלף. רעננו את הרשימה'},409)
        if(!state.missing.length)return json({error:'אין מוצרים מחוץ לקטלוג לייצוא'},400)
        return new Response(missingExcel(state.missing),{headers:{'Content-Type':mime,'Cache-Control':'private, no-store'}})
      }
      const combined=body.combined===true
      if(combined&&!manager)return json({error:'ייצוא מאוחד זמין למנהל בלבד'},403)
      const products=await read(db,'inva_products','id,barcode')
      const state=combined?await review(db):await snapshot(db)
      if(combined&&state.generation!==body.generation)return json({error:'הסבב התחלף. רעננו את הרשימה'},409)
      const outside=combined?state.missing:[]
      const counts=new Map(state.rows.filter(r=>r.qty!==null).map(r=>[r.id,String(r.qty)]))
      if(!counts.size&&!outside.length)return json({error:'אין ספירות לייצוא'},400)
      try{
        const file=komaxExcel(products,counts,{all:body.all===true,headers:body.headers!==false,outside})
        return new Response(file,{headers:{'Content-Type':mime,'Cache-Control':'private, no-store'}})
      }catch(e){return json({error:e.message},400)}
    }
    return json({},400)
  }catch(e){
    if(e.code==='PGRST202')return json({error:'נדרש עדכון של מסד הנתונים לפני המשך הספירה'},503)
    console.error('INVA request failed',e.code||e.name)
    return json({error:'לא התקבל אישור מהשרת. בדקו את החיבור ורעננו את הספירה.'},503)
  }
}
