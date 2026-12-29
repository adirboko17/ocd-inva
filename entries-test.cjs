// Run with @electric-sql/pglite available. No remote database or .env required.
const {PGlite}=require('@electric-sql/pglite')
const fs=require('node:fs'),assert=require('node:assert/strict')
const {createHash,randomUUID}=require('node:crypto')
const digest=s=>createHash('sha256').update(s).digest('hex')
async function fixture(){
 const db=new PGlite()
 await db.exec('create role anon; create role authenticated; create publication supabase_realtime;')
 for(const file of ['setup','reset','barcodes','team_entries']){
   await db.exec(fs.readFileSync(__dirname+'/database/'+file+'.sql','utf8')
     .replace('SERVER_DIGEST',digest('fixture')).replace('RESET_DIGEST',digest('reset')))
 }
 await db.exec(`insert into public.inva_products(id,position,name,barcode) values ('101',1,'Test','00123');
 insert into public.inva_counts(id) values ('101');
 set role anon; set request.headers='{"x-inva-token":"fixture"}';`)
 return db
}
module.exports=fixture
if(require.main===module)(async()=>{
 const db=await fixture()
 const call=async(name,...args)=>(await db.query('select public.inva_'+name+'('+args.map((_,i)=>'$'+(i+1)).join(',')+') as result',args)).rows[0].result
 const add=(worker,n,rid=randomUUID(),rev=null)=>call('contribute',rid,0,'101',worker,n,rev)
 const rid=randomUUID()
 await Promise.all([add('Dana',2.5,rid),add('Ron',4)])
 assert.equal((await add('Dana',2.5,rid)).qty,6.5)
 await add('Dana',1)
 let state=await call('review')
 assert.equal(state.rows[0].qty,7.5)
 assert.deepEqual(state.parts['101'].workers.map(p=>Number(p.qty)),[3.5,4])
 assert.equal(await add('Boss',12,randomUUID(),1),null)
 await add('Boss',6,randomUUID(),3)
 state=await call('review')
 assert.equal(Number(state.parts['101'].workers[2].qty),-1.5)
 const missing=(code,id=randomUUID())=>call('report_missing',id,0,code,[], 'Test missing','Ron',2)
 assert.equal(await missing('00123'),false)
 assert.equal(await missing('101'),false)
 const reportId=randomUUID()
 await missing('00999',reportId);await missing('00999',reportId);await missing('00999')
 assert.equal(Number((await call('review')).missing[0].qty),4)
 await db.exec("update public.inva_counts set qty=null,worker='Boss' where id='101'")
 await add('Dan',0)
 assert.equal((await call('review')).parts['101'].workers.length,1)
 assert.equal(await call('reset','reset','Boss',0,6),true)
 assert.equal(await add('Dana',1),null)
 assert.equal(await missing('00999'),false)
 state=await call('review')
 assert.deepEqual(state.missing,[]);assert.deepEqual(state.parts,{})
 await db.exec("set request.headers='{}'")
 assert.equal(await call('review'),null)
 await assert.rejects(add('A',1))
 await db.close()
 console.log('PASS additions, retry, breakdown, correction, reports, cancellation, reset, permissions')
})().catch(e=>{console.error(e.message,e.detail,e.where);process.exitCode=1})
