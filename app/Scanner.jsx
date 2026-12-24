import {useEffect,useRef,useState} from 'react'
import {X,Flashlight,ImagePlus,Keyboard,ScanLine} from 'lucide-react'
import {productCodes} from '../barcode.cjs'

// On dark or slightly blurred labels a high-contrast pass can recover thin bars.
async function decode(reader,canvas,thresholds){
  const raw=await reader.detect(canvas)
  const codes=productCodes(raw)
  if(codes.length)return codes
  if(thresholds.length){
    const ctx=canvas.getContext('2d',{willReadFrequently:true})
    const pixels=ctx.getImageData(0,0,canvas.width,canvas.height)
    const data=pixels.data
    const gray=new Uint8Array(data.length/4)
    for(let i=0;i<data.length;i+=4)gray[i/4]=(data[i]+2*data[i+1]+data[i+2])>>2
    for(const threshold of thresholds){
      for(let i=0;i<data.length;i+=4)data[i]=data[i+1]=data[i+2]=gray[i/4]<threshold?0:255
      ctx.putImageData(pixels,0,0)
      const retry=productCodes(await reader.detect(canvas))
      if(retry.length)return retry
    }
  }
  return []
}

let engine
function detector(){
  return engine??=import('barcode-detector/ponyfill').then(({BarcodeDetector,setZXingModuleOverrides})=>{
    setZXingModuleOverrides({locateFile:()=>'/zxing_reader.wasm'})
    return new BarcodeDetector()
  })
}
export default function Scanner({onRead,close,manual}){
  const video=useRef(), photo=useRef(), track=useRef(), callback=useRef(onRead)
  callback.current=onRead
  const [attempt,retry]=useState(0),[error,fail]=useState(''),[tip,hint]=useState('')
  const [torch,light]=useState(null)
  useEffect(()=>{
    let stopped=false, stream, timer
    const view=video.current
    const release=()=>stream?.getTracks().forEach(t=>t.stop())
    const stop=()=>{stopped=true;clearTimeout(timer);release()}
    const hide=()=>{if(document.hidden){stop();fail('המצלמה נעצרה כשעברת למסך אחר')}}
    document.addEventListener('visibilitychange',hide)
    async function start(){
      fail('');light(null);hint('')
      if(!navigator.mediaDevices?.getUserMedia)return fail('לפתיחת המצלמה נדרש דפדפן תומך וחיבור HTTPS או localhost')
      try{
        stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1920},height:{ideal:1080}},audio:false})
        if(stopped)return release()
        view.srcObject=stream
        const t=track.current=stream.getVideoTracks()[0]
        if(t.getCapabilities?.().torch)light(false)
        await view.play()
        const reader=await detector()
        const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{willReadFrequently:true})
        let attemptIndex=0
        async function frame(){
          if(stopped)return
          try{
            const rect=view.getBoundingClientRect(),box=view.nextElementSibling.getBoundingClientRect()
            const scale=Math.min(view.videoWidth/rect.width,view.videoHeight/rect.height)
            const w=box.width*scale,h=box.height*scale
            canvas.width=Math.round(w);canvas.height=Math.round(h)
            // Copy whole camera pixels so narrow bars are not blended by resampling.
            ctx.drawImage(view,Math.round((canvas.width-view.videoWidth)/2),Math.round((canvas.height-view.videoHeight)/2))
            const threshold=[0,65,0,125,0,85,0,165][attemptIndex++%8]
            const results=await decode(reader,canvas,threshold?[threshold]:[])
            if(stopped)return
            if(results.length===1){
              stop();callback.current(results[0]);return
            }
            if(results.length>1)hint('מקדו את המסגרת בקוד אחד')
            timer=setTimeout(frame,110)
          }catch{if(!stopped){stop();fail('לא ניתן לפענח את התמונה. נסו שוב')}}
        }
        frame()
      }catch(e){
        if(stopped)return
        release()
        fail(e.name==='NotAllowedError'?'יש לאפשר גישה למצלמה בהגדרות האתר ולנסות שוב':'המצלמה לא זמינה. אפשר לבחור תמונה או לחפש ידנית')
      }
    }
    start()
    return ()=>{stop();document.removeEventListener('visibilitychange',hide)}
  },[attempt])
  async function fromPhoto(e){
    const file=e.target.files[0]
    if(!file)return
    e.target.value=''
    try{
      const reader=await detector()
      const bitmap=await createImageBitmap(file)
      const canvas=document.createElement('canvas')
      const scale=Math.min(1,2400/Math.max(bitmap.width,bitmap.height))
      canvas.width=Math.round(bitmap.width*scale)
      canvas.height=Math.round(bitmap.height*scale)
      canvas.getContext('2d',{willReadFrequently:true}).drawImage(bitmap,0,0,canvas.width,canvas.height)
      bitmap.close()
      const result=await decode(reader,canvas,[65,125,175])
      if(result.length===1)onRead(result[0])
      else hint('בחרו תמונה חדה ובה קוד אחד בלבד')
    }catch{hint('לא ניתן לקרוא את התמונה')}
  }
  return <div className="scanner">
    <video ref={video} muted playsInline autoPlay/>
    <div className="frame"><i/><i/><i/><i/><div/></div>
    <header><button aria-label="סגירה" onClick={close}><X/></button>{manual?'סריקת מוצר':'סריקת ברקוד חדש'}
    {torch!==null&&!error?<button aria-label="פנס" aria-pressed={torch} onClick={async()=>{
      try{await track.current.applyConstraints({advanced:[{torch:!torch}]});light(!torch)}catch{hint('הפנס אינו זמין')}
    }}><Flashlight/></button>:<span/>}</header>
    {error&&<div className="error"><ScanLine size={42}/><p>{error}</p><button onClick={()=>retry(attempt+1)}>ניסיון נוסף</button></div>}
    <footer><p role="status">{tip||(!error&&'מקמו ברקוד או קוד QR בתוך המסגרת')}</p>
    <input hidden ref={photo} type="file" accept="image/*" onChange={fromPhoto}/>
    <button onClick={()=>photo.current.click()}><ImagePlus/>סריקת ברקוד מתמונה</button>
    {manual&&<button onClick={manual}><Keyboard/>חיפוש ידני</button>}</footer>
  </div>
}
