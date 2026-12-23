import {readFile} from 'node:fs/promises'

export const dynamic='force-dynamic'

export async function GET(request){
  if(process.env.NEXT_PUBLIC_SUPABASE_URL)return new Response(null,{status:404})
  const path=process.env.INVA_CATALOG
  const host=request.headers.get('host')||''
  if(!path || !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(host)
    || request.headers.get('sec-fetch-site')==='cross-site'){
    return new Response(null,{status:404})
  }
  try{
    return new Response(await readFile(path),{headers:{
      'Content-Type':'application/octet-stream',
      'Cache-Control':'private, no-store',
      'Cross-Origin-Resource-Policy':'same-origin',
      'X-Content-Type-Options':'nosniff'
    }})
  }catch{
    return new Response(null,{status:404})
  }
}
