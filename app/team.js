import {createClient} from '@supabase/supabase-js'
export const shared=!!process.env.NEXT_PUBLIC_SUPABASE_URL
export async function team(action,fields={}){
  const res=await fetch('/api/team',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,version:2,...fields}),signal:AbortSignal.timeout(30000)})
  if(res.ok&&action==='export')return res.blob()
  const result=await res.json()
  if(!res.ok)throw Object.assign(Error(result.error||'הפעולה נכשלה'),{status:res.status,numericPin:result.numericPin})
  return result
}
export function follow(onRows,status,expired){
  const db=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,{auth:{persistSession:false,autoRefreshToken:false}})
  let active=true,connected=false,refreshing=false,pending=false
  async function refresh(){
    if(!active)return
    if(refreshing){pending=true;return}
    refreshing=true
    try{
      const rows=await team('counts')
      if(active){onRows(rows);status(connected?'מסונכרן בזמן אמת':'עדכון תקופתי')}
    }catch(e){
      if(active){status('אין סנכרון');if(e.status===401)expired()}
    }finally{
      refreshing=false
      if(pending){pending=false;refresh()}
    }
  }
  const channel=db.channel('inventory').on('postgres_changes',{event:'UPDATE',schema:'public',table:'inva_signal'},refresh)
    .subscribe(state=>{
      connected=state==='SUBSCRIBED'
      if(active){status(connected?'מסנכרן…':'עדכון תקופתי');refresh()}
    })
  refresh()
  const timer=setInterval(refresh,15000)
  window.addEventListener('online',refresh)
  document.addEventListener('visibilitychange',refresh)
  return ()=>{
    active=false;clearInterval(timer)
    window.removeEventListener('online',refresh)
    document.removeEventListener('visibilitychange',refresh)
    db.removeChannel(channel).finally(()=>db.realtime.disconnect())
  }
}
