import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {readFile,access} from 'node:fs/promises'
import path from 'node:path'
const execute=promisify(execFile)
export async function diagnoseTerminal({dataDir,root,run=execute,read=readFile,exists=access}){
 const probe=async(file,args)=>{try{const r=await run(file,args,{cwd:path.join(dataDir,'workspace'),env:{...process.env,CODEX_HOME:path.join(dataDir,'codex')},timeout:20000,maxBuffer:16000});return {ok:true,stdout:r.stdout.trim().slice(0,3000)}}catch(e){return {ok:false,code:e.code,stderr:String(e.stderr||e.message).trim().slice(0,3000)}}}
 const files={}
 for(const file of ['/proc/sys/kernel/apparmor_restrict_unprivileged_userns','/proc/sys/kernel/unprivileged_userns_clone','/proc/self/attr/current'])files[file]=await read(file,'utf8').then(s=>s.trim().slice(0,300)).catch(()=>null)
 const status=await read('/proc/self/status','utf8').catch(()=>'')
 const profiles={}
 for(const file of ['/usr/bin/bwrap','/etc/apparmor.d/bwrap-userns-restrict','/usr/share/apparmor/extra-profiles/bwrap-userns-restrict'])profiles[file]=await exists(file).then(()=>true).catch(()=>false)
 return {files,profiles,process:status.split('\n').filter(s=>/^(?:NoNewPrivs|Seccomp|CapEff|CapBnd):/.test(s)),path:await probe('/bin/sh',['-c','command -v bwrap']),bubblewrap:await probe('/usr/bin/bwrap',['--ro-bind','/','/','--unshare-user','--unshare-net','--','/bin/true']),codex:await probe(path.join(root,'node_modules/.bin/codex'),['sandbox','linux','-c','sandbox_mode="workspace-write"','--','/bin/sh','-c','printf "TERMINAL_SANDBOX_STARTED\\n"; probe_file=$(mktemp ./terminal-probe.XXXXXX) && printf test > "$probe_file" && test "$(cat "$probe_file")" = test && rm "$probe_file" && printf "WORKSPACE_WRITE_OK\\n"'])}
}
