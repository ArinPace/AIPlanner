import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {zipSync} from 'fflate'
const files={}
for(const name of ['manifest.json','background.js','planner.js','chatgpt.js','README.txt'])files[name]=new Uint8Array(await readFile(new URL('../chat-extension/'+name,import.meta.url)))
const archive=zipSync(files,{level:9,mtime:new Date(2000,0,1)})
await writeFile(new URL('../public/chat-relay-extension.zip',import.meta.url),archive)
await mkdir(new URL('../dist/',import.meta.url),{recursive:true})
await writeFile(new URL('../dist/chat-relay-extension.zip',import.meta.url),archive)
