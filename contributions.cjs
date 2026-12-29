// inva_review groups by (actor, correction). Reserve a visible prefix for
// self-corrections so manager adjustments remain separate, even for namesakes.
const marker='↺'
function units(text){
  const [whole,fraction='']=String(text).replace(/^-/,'').split('.')
  return BigInt(whole+fraction.padEnd(4,'0'))*(String(text).startsWith('-')?-1n:1n)
}
function quantity(value){
  if(value<0n)throw Error('הסכום לאחר התיקון שלילי. יש לפנות למנהל')
  const digits=value.toString().padStart(5,'0')
  return (digits.slice(0,-4)+'.'+digits.slice(-4)).replace(/\.?0+$/,'')
}
function correctedTotal(total,own,next){
  return quantity(units(total)-units(own)+units(next))
}
function contributions(parts){
  for(const part of Object.values(parts)){
    const changes=new Map(part.workers.filter(w=>w.correction&&w.worker.startsWith(marker))
      .map(w=>[w.worker.slice(marker.length),w.qty]))
    part.workers=part.workers.filter(w=>!w.correction||!w.worker.startsWith(marker))
    for(const w of part.workers)if(!w.correction){
      w.qty=quantity(units(w.qty)+units(changes.get(w.worker)??0))
    }
  }
  return parts
}
function personal(parts,worker){
  return Object.fromEntries(Object.entries(parts).flatMap(([id,part])=>{
    const own=part.workers.find(w=>!w.correction&&w.worker===worker)
    return own?[[id,{revision:part.revision,qty:own.qty}]]:[]
  }))
}
module.exports={marker,correctedTotal,contributions,personal}
