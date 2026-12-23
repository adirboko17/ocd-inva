import {createClient} from '@supabase/supabase-js'
import {createHmac,timingSafeEqual} from 'node:crypto'
import header from '../../../komax-header.json'
import {NextResponse} from 'next/server'
import {readCatalog,exportCounts,checkQty,encode} from '../../../inventory'

function blankCatalog(products){
  const rows=products.map(({id,name,barcode})=>{
    const cells=[id,name,barcode,'','','','',''].map((v,i)=>{
      const value=v.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
      return " <td align=right class='"+(i===0||i===3?'KodStyle':'TextStyle')+"'> "+value+"</td>"
    })
    return '<tr>'+cells.join('')+'</tr>'
  })
  return readCatalog(encode([header,...rows,'</TABLE> '].join('\r\r\n')))
}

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
  return user.exp>Date.now()?user.worker:null
}
const attempts=new Map()
function login(request,{worker,pin}){
  const ip=request.headers.get('x-real-ip')||'local'
  const now=Date.now()
  for(const [key,v] of attempts)if(v.until<now)attempts.delete(key)
  const state=attempts.get(ip)||{until:now+60000,n:0}
  if(state.n>=12)return json({error:'יותר מדי ניסיונות. נסו שוב בעוד דקה'},429)
  if(typeof pin!=='string'||!timingSafeEqual(Buffer.from(sign(pin.trim().toUpperCase())),Buffer.from(sign(code)))){
    state.n++;attempts.set(ip,state)
    return json({error:'קוד הצוות שגוי'},401)
  }
  if(typeof worker!=='string'||!worker.trim()||worker.length>60)return json({error:'הזינו שם עובד'},400)
  attempts.delete(ip)
  const body=Buffer.from(JSON.stringify({worker:worker.trim(),exp:now+43200000})).toString('base64url')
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
  const {data,error}=await db.rpc('inva_snapshot')
  if(error||!data)throw Error('snapshot unavailable')
  return data
}
export async function POST(request){
  if(!secret||!code)return json({error:'חסרה הגדרת צוות בשרת'},503)
  if(request.headers.get('content-type')!=='application/json'||request.headers.get('sec-fetch-site')==='cross-site')return json({},403)
  try{
    const body=await request.json()
    const {action,id,qty,revision}=body
    if(action==='login')return login(request,body)
    if(action==='logout'){
      const res=json({});res.cookies.delete(cookie);return res
    }
    const worker=session(request)
    if(!worker)return json({error:'יש להיכנס עם קוד צוות',numericPin:/^[0-9]{4}$/.test(code)},401)
    const db=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,options)
    if(action==='catalog'){
      const products=await read(db,'inva_products','id,name,barcode')
      return json({worker,products})
    }
    if(action==='counts')return json(await snapshot(db))
    if(action==='save'){
      if(typeof id!=='string'||!Number.isSafeInteger(revision)||revision<0)return json({},400)
      if(qty!==null){try{checkQty(qty)}catch(e){return json({error:e.message},400)}}
      const {data,error}=await db.from('inva_counts').update({qty,worker}).eq('id',id).eq('revision',revision).select().maybeSingle()
      if(error)throw error
      if(!data)return json({error:'עובד אחר עדכן את הפריט. סגרו ופתחו אותו מחדש לפני שמירה.'},409)
      return json(data)
    }
    if(action==='export'){
      const catalog=blankCatalog(await read(db,'inva_products','id,name,barcode'))
      const rows=await snapshot(db)
      const counts=new Map(rows.filter(r=>r.qty!==null).map(r=>[r.id,String(r.qty)]))
      if(!counts.size)return json({error:'אין ספירות לייצוא'},400)
      return new Response(exportCounts(catalog,counts,body.all===true),{headers:{'Content-Type':'application/vnd.ms-excel','Cache-Control':'private, no-store'}})
    }
    return json({},400)
  }catch(e){
    console.error('INVA request failed',e.code||e.name)
    return json({error:'לא התקבל אישור מהשרת. בדקו את החיבור ורעננו את הספירה.'},503)
  }
}
