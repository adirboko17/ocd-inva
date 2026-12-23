const fs=require('node:fs')
fs.mkdirSync('public',{recursive:true})
fs.copyFileSync('node_modules/zxing-wasm/dist/reader/zxing_reader.wasm','public/zxing_reader.wasm')
