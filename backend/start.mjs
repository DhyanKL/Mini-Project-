import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';
import { allSites, independentPortal } from './registry.mjs';

const root = fileURLToPath(new URL('../',import.meta.url));
const directory = process.env.RARELINK_DATA ?? 'data';
process.chdir(root);
const children = new Map();
let stopping = false;

function stop(code=0) {
  if (stopping) return;
  stopping=true;
  process.exitCode=code;
  for (const child of children.values()) child.kill();
}

function spawnService(id) {
  if (stopping || children.has(id)) return null;
  const child = spawn(process.execPath,['backend/server.mjs',id],{
    cwd:root,stdio:'inherit',env:{...process.env,RARELINK_MODE:'local',RARELINK_DATA:directory,RARELINK_PORT_OFFSET:'0',RARELINK_MANAGED:'1'},
  });
  children.set(id, child);
  child.on('error',()=>{ if (children.get(id)===child) stop(1); });
  child.on('exit',()=>{ if (children.get(id)===child) stop(1); });
  return child;
}

function syncHospitals() {
  if (stopping) return;
  let activeIds;
  try {
    activeIds = new Set(['coord', ...allSites(directory).map(s=>s.id), independentPortal.id]);
  } catch {
    return;
  }
  for (const [id, child] of children) {
    if (!activeIds.has(id)) {
      children.delete(id);
      child.kill();
    }
  }
  for (const id of activeIds) {
    if (!children.has(id)) {
      spawnService(id);
      console.log('Started portal service: '+id);
    }
  }
}

const members=allSites(directory);
const endpoints=[{id:'coord',port:8100},...members,independentPortal];
for (const {id} of endpoints) spawnService(id);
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
    const timer = setInterval(syncHospitals, 400);
    timer.unref();
    break;
  }
  if (attempt===49) {
    console.error('RareLink startup timed out.');
    stop(1);
  }
  await wait(200);
}

