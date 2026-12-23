export function catalogFile(file) {
  return new Promise((resolve,reject)=>{
    const open=indexedDB.open('inva',1)
    open.onupgradeneeded=()=>open.result.createObjectStore('catalog')
    open.onerror=()=>reject(open.error)
    open.onsuccess=()=>{
      const db=open.result
      const tx=db.transaction('catalog',file?'readwrite':'readonly')
      const store=tx.objectStore('catalog')
      const req=file?store.put(file,'last'):store.get('last')
      tx.oncomplete=()=>{db.close();resolve(req.result)}
      tx.onabort=()=>{db.close();reject(tx.error)}
    }
  })
}
