import {useEffect,useRef,useState} from 'react'
import {X,Flashlight,ImagePlus,Keyboard,ScanLine} from 'lucide-react'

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
        async function frame(){
          if(stopped)return
          try{
            const rect=view.getBoundingClientRect(),box=view.nextElementSibling.getBoundingClientRect()
            const scale=Math.min(view.videoWidth/rect.width,view.videoHeight/rect.height)
            const w=box.width*scale,h=box.height*scale
            canvas.width=Math.round(w);canvas.height=Math.round(h)
            ctx.drawImage(view,(view.videoWidth-w)/2,(view.videoHeight-h)/2,w,h,0,0,canvas.width,canvas.height)
            const results=await reader.detect(canvas)
            if(stopped)return
            if(results.length===1 && results[0].rawValue.trim()){
              stop();callback.current(results[0].rawValue.trim());return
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
      const result=await (await detector()).detect(file)
      if(result.length===1 && result[0].rawValue.trim())onRead(result[0].rawValue.trim())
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
