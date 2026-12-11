import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';
import { allSites, independentPortal } from './registry.mjs';

const root = fileURLToPath(new URL('.',import.meta.url));
const directory = process.env.RARELINK_DATA ?? 'data';
process.chdir(root);
const members=allSites(directory);
const endpoints=[{id:'coord',port:8100},...members,independentPortal];
const serviceIds = endpoints.map(s=>s.id);
const children = serviceIds.map(id=>spawn(process.execPath,['server.mjs',id],{
  cwd:root,stdio:'inherit',env:{...process.env,RARELINK_MODE:'local',RARELINK_DATA:directory,RARELINK_PORT_OFFSET:'0'},
}));
let stopping = false;
function stop(code=0) {
  if (stopping) return;
  stopping=true;
  process.exitCode=code;
  for (const child of children) child.kill();
}
for (const child of children) {
  child.on('error',()=>stop(1));
  child.on('exit',()=>stop(1));
}
process.on('SIGINT',()=>stop());
process.on('SIGTERM',()=>stop());
for (let attempt=0; attempt<50 && !stopping; attempt++) {
  const checks = await Promise.all(endpoints.map(async ({id,port})=>{
    try {
      const response=await fetch('http://127.0.0.1:'+port+'/health',{signal:AbortSignal.timeout(500)});
      return response.ok && (await response.json()).service===id;
    } catch { return false; }
  }));
  if (checks.every(Boolean)) {
    console.log('RareLink ready. Coordinator http://127.0.0.1:8100');
    for (const s of members) console.log(s.name+' http://127.0.0.1:'+s.port);
    console.log(independentPortal.name+' http://127.0.0.1:'+independentPortal.port);
    break;
  }
  if (attempt===49) {
    console.error('RareLink startup timed out.');
    stop(1);
  }
  await wait(200);
}

