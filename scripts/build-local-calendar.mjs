import {build} from 'vite'
await build({configFile:false,publicDir:false,logLevel:'error',ssr:{noExternal:true},build:{ssr:true,target:'node22',minify:false,outDir:'worker',emptyOutDir:false,lib:{entry:'server/calendar-draft-logic.ts',formats:['es'],fileName:()=> 'calendar-draft-logic.mjs'},rollupOptions:{external:['node:crypto'],output:{entryFileNames:'calendar-draft-logic.mjs'}}}})
