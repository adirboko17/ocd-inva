const {chromium}=require('playwright')
const bwip=require('bwip-js')
const assert=require('node:assert/strict')
;(async()=>{
 const browser=await chromium.launch({channel:'msedge'})
 try{
 const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true})
 page.setDefaultTimeout(5500)
 page.on('pageerror',e=>console.log('error',e.message))
 page.on('console',m=>console.log(m.text().slice(0,180)))
 const images=await Promise.all(['qrcode','code128'].map(async (bcid,i)=>'data:image/png;base64,'+(await bwip.toBuffer({bcid,text:i?'25':'10',scale:5,backgroundcolor:'ffffff'})).toString('base64')))
 await page.addInitScript(images=>{
   window.streams=[]
   navigator.mediaDevices.getUserMedia=async()=>{
     const canvas=document.createElement('canvas')
     canvas.width=780;canvas.height=1688
     const ctx=canvas.getContext('2d'),img=new Image()
     img.src=images[streams.length]
     await img.decode()
     const draw=()=>{ctx.fillStyle='white';ctx.fillRect(0,0,780,1688);ctx.drawImage(img,390-img.width/2,844-img.height/2)}
     draw()
     const stream=canvas.captureStream(12)
     streams.push(stream)
     const tick=setInterval(()=>stream.active?draw():clearInterval(tick),80)
     return stream
   }
 },images)
 await page.goto(process.env.INVA_URL||'http://127.0.0.1:3192')
 await page.waitForSelector('button.cta:enabled')
 const shot=name=>page.screenshot({path:'test-results/'+name+'.png'})
 await shot('home')
 const start=()=>process.argv[2]?page.getByText('המשך מהקובץ שהועלה',{exact:true}).click():page.getByText('בואו נתחיל',{exact:true}).click()
 if(process.argv[2])await page.locator('main>input').setInputFiles(process.argv[2])
 else await start()
 await page.locator('.dock button').waitFor()
 await page.locator('.line').filter({hasText:'3,966'}).waitFor()
 await shot('list')
 await page.locator('.dock button').click()
 for(const [i,id] of ['10','25'].entries()){
   await page.locator('.sheet small').filter({hasText:'פריט '+id+' ·'}).waitFor()
   assert.equal(await page.evaluate(()=>streams.every(s=>!s.active)),true)
   await page.locator('.step input').fill(i?'0':'12')
   if(!i)await shot('qty')
   await page.getByText(i?'שמירה וסיום':'שמירה וסריקה הבאה',{exact:true}).click()
 }
 await page.reload()
 await start()
 await page.locator('.line b',{hasText:'2'}).waitFor()
 await page.getByText('ייצוא',{exact:true}).click()
 const download=page.waitForEvent('download')
 await page.locator('.sheet .cta').click()
 const output=require('./inventory').readCatalog(require('fs').readFileSync(await (await download).path()))
 assert.deepEqual(output.products.map(p=>[p.id,p.original]),[['10','12'],['25','0']])
 console.log('Passed mobile QR, Code128, camera release, persistence, XLS')
 } finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})


