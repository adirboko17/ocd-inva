const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const fs=require('node:fs')
process.loadEnvFile('.env.local')
const origin='http://127.0.0.1:3192'
;(async()=>{
 const browser=await chromium.launch({channel:'msedge'})
 try{
 const pages=await Promise.all(['QA1','QA2'].map(async worker=>{
   const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true})
   page.setDefaultTimeout(20000)
   page.on('pageerror',e=>console.log(e.message.slice(0,120)))
   page.on('response',r=>{if(r.status()>=400&&r.url().endsWith('team'))console.log(worker,r.status())})
   await page.goto(origin)
   await page.getByText('בואו נתחיל',{exact:true}).click()
   await page.locator('[name=worker]').fill(worker)
   await page.locator('[name=pin]').fill(process.env.INVA_TEAM_CODE)
   await page.locator('.login .cta').click()
   await page.getByText(/מסונכרן בזמן אמת/).waitFor()
   if(process.argv.includes('--clean')){
    await page.locator('.line').filter({hasText:'3,966'}).waitFor()
    assert.equal(await page.locator('.line b').innerText(),'0')
    return page
   }
   await page.locator('.list button').filter({hasText:'INVA_TEST_8CA412'}).click()
   return page
 }))
 if(process.argv.includes('--clean')){console.log('clean 3966 and zero saved on two devices');return}
 const [a,b]=pages
 const save=async(page,n)=>{
   await page.locator('.step input').fill(n)
   await page.locator('.sheet .cta').click()
 }
 const start=Date.now()
 await save(a,'12')
 await b.locator('.list strong').filter({hasText:'12'}).waitFor({timeout:8000})
 console.log('propagated in',Date.now()-start)
 await save(b,'99')
 await b.getByText(/עובד אחר עדכן/).waitFor()
 await b.locator('.sheet .close').click()
 await b.locator('.list button').filter({hasText:'INVA_TEST_8CA412'}).click()
 await save(b,'0')
 await a.locator('.list strong').filter({hasText:'0'}).waitFor({timeout:8000})
 await a.getByText('ייצוא',{exact:true}).click()
 const download=a.waitForEvent('download')
 await a.locator('.sheet .cta').click()
 const c=require('./inventory').readCatalog(fs.readFileSync(await (await download).path()))
 assert.equal(c.columns,8)
 assert.deepEqual(c.products.map(p=>[p.id,p.original]),[['INVA_TEST_8CA412','0']])
 console.log('PASS realtime, conflict, zero and export')
 }finally{await browser.close()}
})().catch(e=>{console.error(e.message.slice(0,400));process.exitCode=1})
