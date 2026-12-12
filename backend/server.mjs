import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { readFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { sites, diseases, labels, profile, seedCases, train, fedAvg, predictionDetails, metrics, validWeights, similarCases } from './model.mjs';
import * as ui from '../frontend/ui.mjs';
import { allSites, independentPortal, localDoctor, localFederationKey, registeredHospitals, registrySchema, removedHospitalIds } from './registry.mjs';

const mode = process.env.RARELINK_MODE ?? 'local';
if (!['local','hosted'].includes(mode)) throw new Error('Set RARELINK_MODE to local or hosted.');
const hosted = mode === 'hosted';
const portOffset = hosted ? 0 : Number(process.env.RARELINK_PORT_OFFSET ?? 0);
if (!Number.isInteger(portOffset) || portOffset < 0 || portOffset > 57000) throw new Error('Invalid local port offset.');
const coordinator = {id:'coord', name:'Federation Coordinator', port:8100, color:'teal'};
const id = process.argv[2];
const dataRoot=process.env.RARELINK_DATA ?? 'data';
const members=()=>hosted ? sites : allSites(dataRoot);
const member = [coordinator,...sites,independentPortal].find(s => s.id===id) ?? members().find(s=>s.id===id);
if (!member) throw new Error('Specify coord, cedar, lakeside, sunrise, or a registered hospital ID.');
const isCoordinator = id === 'coord';
const isIndependent = member.independent===true;
const index = sites.indexOf(member);
const registrationUrl=isCoordinator?'/register':hosted?'https://'+process.env.COORD_HOST+'/register':
  'http://127.0.0.1:'+(8100+portOffset)+'/register';
const doctorLoginUrl=isCoordinator?'/doctor-login':registrationUrl.replace(/\/register$/,'/doctor-login');
const independentUrl=isIndependent ? '/register-doctor' :
  (hosted?'https://'+process.env.INDEPENDENT_HOST:'http://127.0.0.1:'+(independentPortal.port+portOffset))+'/register-doctor';
const site={...member,registrationUrl,doctorLoginUrl,independentUrl,hosted};
const demo = JSON.parse(readFileSync(new URL('./demo-checkpoint.json',import.meta.url)));
const css = readFileSync(new URL('../frontend/style.css',import.meta.url));
if (demo.version !== 0 || !validWeights(demo.weights)) throw new Error('Invalid bundled demo checkpoint.');
const data = resolve(dataRoot, id);
mkdirSync(data,{recursive:true});
const db = new DatabaseSync(resolve(data,'rarelink.sqlite'));
db.exec('PRAGMA busy_timeout=3000; PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;');
const tx = action => {
  db.exec('BEGIN IMMEDIATE');
  try { const result = action(); db.exec('COMMIT'); return result; }
  catch (error) { db.exec('ROLLBACK'); throw error; }
};
const siteKey = s => s.id.toUpperCase();
function secret(name, fallback, minimum=16) {
  if (!hosted) return fallback;
  const value = process.env[name];
  if (!value || value.length < minimum || /replace|demo|changeme/i.test(value)) {
    throw new Error('Set a generated value for '+name+' (minimum '+minimum+' characters).');
  }
  return value;
}
const keys = Object.fromEntries((isCoordinator ? sites : isIndependent ? [] : [site]).map(s =>
  [s.id,secret('FED_'+siteKey(s)+'_KEY',localFederationKey(s.id),32)]));
const peerKey = peer => keys[peer.id] ?? localFederationKey(peer.id);
const referenceKey = secret('CASE_REFERENCE_KEY','local-case-reference',32);
const independentModelKey = isCoordinator || isIndependent ? secret('INDEPENDENT_MODEL_KEY','local-independent-model',32) : '';
const passwords = isCoordinator
  ? [['admin',secret('COORD_PASSWORD','admin-demo')]]
  : index<0 ? [] : [['doctor1',secret(siteKey(site)+'_DOCTOR1_PASSWORD','doctor1-demo')],
    ['doctor2',secret(siteKey(site)+'_DOCTOR2_PASSWORD','doctor2-demo')]];
if (hosted && new Set(passwords.map(([,pw])=>pw)).size !== passwords.length) throw new Error('Generate distinct account passwords.');
const entropy = () => randomBytes(32).toString('hex');
const same = (a,b) => {
  const left = Buffer.from(a ?? '');
  const right = Buffer.from(b ?? '');
  return left.length === right.length && timingSafeEqual(left,right);
};
db.exec('CREATE TABLE IF NOT EXISTS accounts (username TEXT PRIMARY KEY, salt TEXT NOT NULL, hash TEXT NOT NULL);');
db.exec('CREATE TABLE IF NOT EXISTS user_profiles (username TEXT PRIMARY KEY, display_name TEXT NOT NULL);');
db.exec('CREATE TABLE IF NOT EXISTS optional_doctor_profiles (username TEXT PRIMARY KEY, details TEXT NOT NULL);');
db.exec(`CREATE TABLE IF NOT EXISTS saved_references (
  username TEXT NOT NULL,
  hospital TEXT NOT NULL,
  case_id INTEGER NOT NULL,
  saved_at TEXT NOT NULL,
  PRIMARY KEY (username,hospital,case_id)
);`);
for (const [username,password] of passwords) {
  const prior = db.prepare('SELECT salt,hash FROM accounts WHERE username=?').get(username);
  if (prior && same(prior.hash,scryptSync(password,prior.salt,64).toString('hex'))) continue;
  const salt = entropy();
  db.prepare('INSERT OR REPLACE INTO accounts VALUES (?,?,?)').run(username,salt,scryptSync(password,salt,64).toString('hex'));
}

if (isCoordinator) {
  db.exec('CREATE TABLE IF NOT EXISTS models (version INTEGER PRIMARY KEY, checkpoint TEXT NOT NULL, report TEXT);');
  db.exec(registrySchema);
  db.exec('CREATE TABLE IF NOT EXISTS hospital_contacts (hospital TEXT PRIMARY KEY, details TEXT NOT NULL);');
  db.exec(`CREATE TABLE IF NOT EXISTS hospital_requests (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL COLLATE NOCASE UNIQUE,
    details TEXT NOT NULL,
    salt TEXT NOT NULL,
    hash TEXT NOT NULL,
    created_at TEXT NOT NULL
  );`);
  for (const table of ['hospital_requests','hospitals']) {
    if (!db.prepare('PRAGMA table_info('+table+')').all().some(column=>column.name==='founder')) {
      db.exec('ALTER TABLE '+table+' ADD COLUMN founder TEXT');
    }
  }
  db.exec('CREATE TABLE IF NOT EXISTS viewers (username TEXT PRIMARY KEY, salt TEXT NOT NULL, hash TEXT NOT NULL);');
  db.prepare('INSERT OR IGNORE INTO models VALUES (0,?,NULL)').run(JSON.stringify(demo));
} else {
  db.exec(`CREATE TABLE IF NOT EXISTS doctor_requests (
    id INTEGER PRIMARY KEY,
    username TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL,
    email TEXT NOT NULL,
    department TEXT NOT NULL,
    salt TEXT NOT NULL,
    hash TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS doctor_details (
    username TEXT PRIMARY KEY REFERENCES accounts(username),
    email TEXT NOT NULL,
    department TEXT NOT NULL
  );`);
  if (index<0 && !isIndependent) {
    const {salt,hash,founder}=localDoctor(dataRoot,id);
    tx(()=>{
      const added=db.prepare("INSERT INTO accounts VALUES ('doctor1',?,?) ON CONFLICT(username) DO UPDATE SET salt=excluded.salt, hash=excluded.hash").run(salt,hash);
      if (added.changes && founder) {
        const {name,email,department}=JSON.parse(founder);
        db.prepare("INSERT INTO user_profiles VALUES ('doctor1',?)").run(name);
        db.prepare("INSERT INTO doctor_details VALUES ('doctor1',?,?)").run(email,department);
      }
    });
  }
  db.exec('CREATE TABLE IF NOT EXISTS cases (id INTEGER PRIMARY KEY, profile TEXT NOT NULL, label INTEGER NOT NULL CHECK(label BETWEEN 0 AND 3), doctor TEXT REFERENCES accounts(username), created TEXT NOT NULL, deleted_at TEXT, patient_name TEXT, patient_contact TEXT); CREATE TABLE IF NOT EXISTS cached (id INTEGER PRIMARY KEY CHECK(id=1), checkpoint TEXT NOT NULL);');
  db.exec(`CREATE TABLE IF NOT EXISTS case_reports (
    case_id INTEGER NOT NULL REFERENCES cases(id),
    reporter TEXT NOT NULL REFERENCES accounts(username),
    reason TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (case_id, reporter)
  );`);
  tx(() => {
    const columns = db.prepare('PRAGMA table_info(cases)').all().map(column => column.name);
    if (!columns.includes('deleted_at')) db.exec('ALTER TABLE cases ADD COLUMN deleted_at TEXT');
    if (!columns.includes('patient_name')) db.exec('ALTER TABLE cases ADD COLUMN patient_name TEXT');
    if (!columns.includes('patient_contact')) db.exec('ALTER TABLE cases ADD COLUMN patient_contact TEXT');
    const initial = db.prepare('INSERT OR IGNORE INTO cached VALUES (1,?)').run(JSON.stringify(demo));
    if (!initial.changes) return;
    const add = db.prepare('INSERT INTO cases (profile,label,created) VALUES (?,?,?)');
    if (index>=0) for (const {p,y} of seedCases(index)) add.run(JSON.stringify(p),y,'Synthetic seed');
  });
}

const latest = () => JSON.parse(db.prepare('SELECT checkpoint FROM models ORDER BY version DESC LIMIT 1').get().checkpoint);
const cached = () => JSON.parse(db.prepare('SELECT checkpoint FROM cached WHERE id=1').get().checkpoint);
const caseCount = () => db.prepare('SELECT count(*) AS count FROM cases WHERE deleted_at IS NULL').get().count;
const referenceList = () => db.prepare(`SELECT id,label,created FROM cases
  WHERE doctor IS NOT NULL AND deleted_at IS NULL ORDER BY id DESC`).all();
const referenceDetail = caseId => db.prepare(`SELECT id,label,created,profile,
  (SELECT json_group_array(DISTINCT reason) FROM case_reports WHERE case_id=cases.id) AS report_reasons
  FROM cases WHERE id=? AND doctor IS NOT NULL AND deleted_at IS NULL`).get(caseId);
async function referenceGroups(peers) {
  return Promise.all(peers.map(async source=>{
    if (source.id===id) return {source,rows:referenceList()};
    try {
      return {source,rows:await requestInternal(serviceUrl(source)+'/references',referenceKey)};
    } catch {
      return {source,offline:true};
    }
  }));
}
function referencedCase(source,caseId) {
  return source.id===id ? referenceDetail(caseId) :
    requestInternal(serviceUrl(source)+'/references/'+caseId,referenceKey);
}
function doctorSummary(username) {
  const profileRow = db.prepare('SELECT display_name FROM user_profiles WHERE username=?').get(username);
  const regRow = db.prepare('SELECT email,department FROM doctor_details WHERE username=?').get(username);
  const optRow = db.prepare('SELECT details FROM optional_doctor_profiles WHERE username=?').get(username);
  const opt = optRow ? JSON.parse(optRow.details) : {};
  return {
    username,
    name: profileRow?.display_name || username,
    hospital: site.name,
    hospitalId: id,
    department: opt.department || regRow?.department || '',
    specialty: opt.specialty || '',
    email: opt.email || regRow?.email || '',
    mobile: opt.mobile || '',
  };
}
function localSimilarDoctors(targetProfile, {excludeId=null, doctorOnly=null, limit=5}={}) {
  const rows = db.prepare(
    'SELECT id,profile,label,doctor,created FROM cases WHERE doctor IS NOT NULL AND deleted_at IS NULL AND (? IS NULL OR doctor=?)'
  ).all(doctorOnly, doctorOnly);
  return similarCases(targetProfile, rows, {excludeId, limit}).map(match => ({
    caseId: match.id,
    label: match.label,
    created: match.created,
    sharedSymptoms: match.sharedSymptoms,
    sharedCount: match.sharedCount,
    matchScore: match.matchScore,
    doctor: doctorSummary(match.doctor),
  }));
}
async function findSimilarDoctors(targetProfile, {excludeLocalId=null, excludeHospitalId=null, doctorOnly=null}={}) {
  if (isIndependent) return localSimilarDoctors(targetProfile, {excludeId: excludeLocalId, doctorOnly});
  const local = localSimilarDoctors(targetProfile, {excludeId: excludeHospitalId && excludeHospitalId !== id ? null : excludeLocalId});
  const peers = members().filter(peer => peer.id !== id);
  const remoteResults = await Promise.all(peers.map(async peer => {
    try {
      const items = await requestInternal(serviceUrl(peer)+'/similar-doctors', referenceKey, {profile: targetProfile});
      return excludeHospitalId === peer.id && excludeLocalId !== null
        ? items.filter(item => item.caseId !== excludeLocalId)
        : items;
    } catch {
      return [];
    }
  }));
  return [...local, ...remoteResults.flat()]
    .sort((a, b) => b.sharedCount - a.sharedCount || b.matchScore - a.matchScore || b.caseId - a.caseId)
    .slice(0, 6);
}
const allowedCount = n => Number.isSafeInteger(n) && n >= 1 && n <= 1000000;
const validModel = model => model && Number.isSafeInteger(model.version) && model.version >= 0 && validWeights(model.weights);
function cache(model) {
  if (validModel(model) && model.version > cached().version) {
    db.prepare('UPDATE cached SET checkpoint=? WHERE id=1').run(JSON.stringify(model));
  }
}
async function evaluate(p, detailed=false) {
  const coordUrl=hosted ? 'http://coord:8200' : 'http://127.0.0.1:'+(8200+portOffset);
  let offline=false;
  try { cache(await requestInternal(coordUrl+'/model',isIndependent?independentModelKey:keys[id])); }
  catch { offline=true; }
  const model=cached();
  const details=predictionDetails(model.weights,p);
  const guess=details.prediction;
  const message=(guess===null?'Inconclusive':'Simulated match: '+labels[guess])+
    ' · Model v'+model.version+(offline?' (cached)':'')+'. Academic demonstration only. Not a medical diagnosis or validated risk estimate.';
  return detailed ? {message,...details,version:model.version,offline} : message;
}
const serviceUrl = s => hosted ? 'http://'+s.id+':'+s.internal : 'http://127.0.0.1:'+(s.internal+portOffset);
async function requestInternal(url,key,payload) {
  const headers = {authorization:'Bearer '+key};
  const options = {headers,signal:AbortSignal.timeout(3500),redirect:'error'};
  if (payload) {
    headers['content-type']='application/json';
    Object.assign(options,{method:'POST',body:JSON.stringify(payload)});
  }
  const response = await fetch(url,options);
  if (!response.ok) throw new Error('Federation peer unavailable.');
  return response.json();
}

let runningRound = false;
async function runRound() {
  if (runningRound) return 'A round is already running.';
  runningRound = true;
  try {
    const base = latest();
    const round = entropy();
    const peers=members();
    const results = await Promise.allSettled(peers.map(async peer => {
      const result = await requestInternal(serviceUrl(peer)+'/train',peerKey(peer),{round,base});
      if (result.id !== peer.id || result.round !== round || result.version !== base.version ||
          !allowedCount(result.count) || !validWeights(result.weights)) throw new Error('Invalid update.');
      return result;
    }));
    // Each authenticated request slot can contribute at most one current update.
    const unique = new Map();
    for (const result of results) if (result.status === 'fulfilled') unique.set(result.value.id,result.value);
    const updates = [...unique.values()];
    if (updates.length < 2) return 'Round skipped. At least two hospitals must return valid updates.';
    const version = base.version + 1;
    const checkpoint = {version, weights:fedAvg(updates)};
    const report = {version, eligible:peers.length, time:new Date().toISOString(), count:updates.reduce((sum,u)=>sum+u.count,0),
      updates:updates.map(({id,count})=>({id,count}))};
    tx(() => {
      if (latest().version !== base.version) throw new Error('Round has been superseded.');
      db.prepare('INSERT INTO models VALUES (?,?,?)').run(version,JSON.stringify(checkpoint),JSON.stringify(report));
    });
    return 'Round '+version+' completed with '+updates.length+' hospitals and '+report.count+' fictional records.';
  } finally {
    runningRound = false;
  }
}

function send(res,status,body='',type='text/plain; charset=utf-8',headers={}) {
  res.writeHead(status,{'content-type':type,'cache-control':'no-store','x-content-type-options':'nosniff',
    'referrer-policy':'no-referrer','content-security-policy':"default-src 'none'; style-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",...headers});
  res.end(body);
}
const html = (res,status,body,headers) => send(res,status,body,'text/html; charset=utf-8',headers);
const json = (res,status,body) => send(res,status,JSON.stringify(body),'application/json; charset=utf-8');
const redirect = (res,location,headers) => send(res,303,'','text/plain',{location,...headers});
class RequestError extends Error {
  constructor(status,message) { super(message); this.status=status; }
}
async function body(req,type) {
  if (req.headers['content-type']?.split(';')[0] !== type) throw new RequestError(415,'Unsupported request format.');
  let size=0;
  const buffers=[];
  for await (const chunk of req) {
    size+=chunk.length;
    if (size > 32000) throw new RequestError(413,'Request too large.');
    buffers.push(chunk);
  }
  return Buffer.concat(buffers).toString('utf8');
}
async function form(req) {
  const params = new URLSearchParams(await body(req,'application/x-www-form-urlencoded'));
  if (params.size !== new Set(params.keys()).size) throw new RequestError(400,'Duplicate form field.');
  return Object.fromEntries(params);
}

const sessionCookie = (hosted?'__Host-':'')+'rarelink_'+id;
const loginCookie = sessionCookie+'_login';
const registerCookie = sessionCookie+'_register';
const cookie = (name,value,seconds) => name+'='+value+'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+seconds+(hosted?'; Secure':'');
function readCookie(req,name) {
  return (req.headers.cookie ?? '').split(/;\s*/).find(c=>c.startsWith(name+'='))?.slice(name.length+1);
}
const sessions = new Map();
const attempts = new Map();
const registrationAttempts = new Map();
const loginTokens = new Map();
const duration=8*3600;
setInterval(() => {
  for (const map of [sessions,attempts,registrationAttempts,loginTokens]) {
    for (const [key,value] of map) if (value.expires <= Date.now()) map.delete(key);
  }
},60000).unref();

const loginDestination=value=>/^\/references\/[a-z][a-z0-9]*\/[1-9]\d{0,15}$/.test(value ?? '') ? value : '/';

function showLogin(res,error='',code=200,next='',roleChoice='') {
  if (loginTokens.size >= 5000) return send(res,503,'Try again shortly.');
  const token = entropy();
  loginTokens.set(token,{expires:Date.now()+600000});
  return html(res,code,ui.login(site,token,error,next,roleChoice),{'set-cookie':cookie(loginCookie,token,600)});
}

function showRegistration(res,draft={},error='',status=200) {
  if (loginTokens.size>=5000) return send(res,503,'Try again shortly.');
  const token=entropy();
  loginTokens.set(token,{expires:Date.now()+600000,registration:true});
  const view=isCoordinator?ui.hospitalRegistration:ui.doctorRegistration;
  return html(res,status,view(site,token,draft,error),{'set-cookie':cookie(registerCookie,token,600)});
}

async function dashboard(res,session,message='',status=200) {
  const reachability = await Promise.all(members().map(async s => {
    try {
      const {count} = await requestInternal(serviceUrl(s)+'/status',peerKey(s));
      return {...s,online:true,count:count===0 || allowedCount(count)?count:null};
    } catch { return {...s,online:false}; }
  }));
  if (hosted) for (const s of registeredHospitals(db)) reachability.push({...s,pending:true});
  const state = latest();
  const history = db.prepare('SELECT report FROM models WHERE report IS NOT NULL ORDER BY version DESC').all().map(r=>JSON.parse(r.report));
  const groups=await referenceGroups(reachability.filter(peer=>peer.online));
  const pendingHospitals=db.prepare('SELECT id,name FROM hospital_requests ORDER BY id').all();
  const removed=removedHospitalIds(db);
  const removedSites=sites.filter(s=>removed.has(s.id));
  return html(res,status,ui.dashboard(site,session,state,metrics(state.weights),history,reachability,message,hosted,groups,pendingHospitals,removedSites));
}

function readContact(hospital) {
  const row=db.prepare('SELECT details FROM hospital_contacts WHERE hospital=?').get(hospital);
  return row ? JSON.parse(row.details) : {};
}

function contactDetails(input) {
  const details=Object.fromEntries(ui.hospitalFields.map(field=>[field.key,(input[field.key] ?? '').trim()]));
  for (const field of ui.hospitalFields) {
    if (details[field.key].length>field.max || /[\u0000-\u001f\u007f]/.test(details[field.key])) {
      return {details,error:field.label+' must be '+field.max+' characters or fewer and fit on one line.'};
    }
  }
  const {phone,email,website}=details;
  if (phone && (!/^\+?[0-9 ()-]+$/.test(phone) || !/^\d{6,18}$/.test(phone.replace(/\D/g,'')))) {
    return {details,error:'Enter a hospital phone number with 6–18 digits. An international prefix is optional.'};
  }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return {details,error:'Enter a valid hospital email address.'};
  }
  if (website) {
    let link;
    try { link=new URL(website); }
    catch { return {details,error:'Enter a complete hospital website URL starting with https:// or http://.'}; }
    if (!['https:','http:'].includes(link.protocol) || link.username || link.password) {
      return {details,error:'Enter a hospital website URL starting with https:// or http:// without credentials.'};
    }
    details.website=link.href;
  }
  return {details};
}

function saveContact(hospital,details) {
  db.prepare(`INSERT INTO hospital_contacts VALUES (?,?)
    ON CONFLICT(hospital) DO UPDATE SET details=excluded.details`).run(hospital,JSON.stringify(details));
}

const validHospitalName=name=>name.length>=3 && name.length<=80 && !/[\x00-\x1f\x7f]/.test(name);
async function waitForHospital(name) {
  if (hosted || process.env.RARELINK_MANAGED !== '1') return;
  const target = activeHospitals().find(h => h.name.toLowerCase() === name.toLowerCase());
  if (!target) return;
  for (let i = 0; i < 20; i++) {
    try {
      await requestInternal(serviceUrl(target) + '/status', peerKey(target));
      return;
    } catch {
      await wait(200);
    }
  }
}
const activeHospitals=()=>[...sites.filter(s=>!removedHospitalIds(db).has(s.id)),...registeredHospitals(db)];
const hospitalExists=name=>activeHospitals().some(peer=>peer.name.toLowerCase()===name.toLowerCase());

function createHospital(name,details,salt,hash,founder=null) {
  const slot=db.prepare('SELECT coalesce(max(slot),0)+1 AS slot FROM hospitals').get().slot;
  if (slot>15) return 'This demonstration supports up to 15 additional hospitals.';
  const code='hospital'+slot;
  db.prepare('INSERT INTO hospitals (slot,id,name,salt,doctor_hash,founder) VALUES (?,?,?,?,?,?)').run(slot,code,name,salt,hash,founder);
  saveContact(code,details);
  return null;
}

async function requestRegistration(req,res) {
  const input=await form(req);
  const token=readCookie(req,registerCookie);
  const nonce=loginTokens.get(token);
  if (!nonce?.registration || nonce.expires<=Date.now() || !same(token,input.csrf)) return send(res,403,'Reopen the registration page and try again.');
  loginTokens.delete(token);
  const client=hosted ? (req.headers['x-rarelink-client'] ?? req.socket.remoteAddress) : req.socket.remoteAddress;
  let rate=registrationAttempts.get(client);
  if (!rate || rate.expires<=Date.now()) {
    if (!rate && registrationAttempts.size>=5000) return send(res,503,'Try again shortly.');
    rate={expires:Date.now()+600000,count:0};
    registrationAttempts.set(client,rate);
  }
  if (++rate.count>8) return send(res,429,'Too many registration attempts. Try again in ten minutes.');
  if (!isCoordinator) return createDoctorRequest(res,input);
  const name=(input.name ?? '').trim();
  const {details,error}=contactDetails(input);
  const doctor=input.as==='doctor' ? {
    name:(input.doctorName ?? '').trim(),
    email:(input.doctorEmail ?? '').trim(),
    department:(input.doctorDepartment ?? '').trim(),
  } : null;
  const draft={name,details,doctor};
  if (!validHospitalName(name)) return showRegistration(res,draft,'Enter a hospital name of 3–80 characters.',422);
  if (error) return showRegistration(res,draft,error,422);
  const missing=ui.hospitalFields.find(field=>field.required && !details[field.key]);
  if (missing) return showRegistration(res,draft,'Enter '+missing.label.toLowerCase()+'.',422);
  const applicantError=doctor && doctorApplicantError(doctor);
  if (applicantError) return showRegistration(res,draft,applicantError,422);
  if (!hosted && ((input.password ?? '').length<8 || input.password.length>200 || input.password!==input.confirmPassword)) {
    return showRegistration(res,draft,'Use a password of 8–200 characters and enter it again to confirm.',422);
  }
  if (hospitalExists(name) || db.prepare('SELECT 1 FROM hospital_requests WHERE name=?').get(name)) {
    return showRegistration(res,draft,'This hospital name is already registered or awaiting review.',409);
  }
  if (db.prepare('SELECT count(*) AS count FROM hospital_requests').get().count>=50) {
    return showRegistration(res,draft,'The registration queue is full. Try again later.',503);
  }
  const salt=hosted?'':entropy();
  const hash=salt?scryptSync(input.password,salt,64).toString('hex'):'';
  db.prepare('INSERT INTO hospital_requests (name,details,salt,hash,created_at,founder) VALUES (?,?,?,?,?,?)')
    .run(name,JSON.stringify(details),salt,hash,new Date().toISOString(),doctor?JSON.stringify(doctor):null);
  return html(res,201,ui.hospitalRegistration(site,'',draft,'',true));
}

function doctorApplicantError({name,email,department}) {
  if (!name || name.length>60 || /[\x00-\x1f\x7f]/.test(name)) return 'Enter a doctor name of up to 60 characters.';
  if (email.length>120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return 'Enter a valid work email address.';
  if (department.length>100 || /[\x00-\x1f\x7f]/.test(department)) return 'Enter a department of up to 100 characters.';
}

function createDoctorRequest(res,input) {
  const draft={
    name:(input.name ?? '').trim(),
    email:(input.email ?? '').trim(),
    department:(input.department ?? '').trim(),
    username:(input.username ?? '').trim().toLowerCase(),
  };
  const {name,email,department,username}=draft;
  const invalid=doctorApplicantError(draft);
  if (invalid) return showRegistration(res,draft,invalid,422);
  if (!/^[a-z][a-z0-9_-]{2,29}$/.test(username)) return showRegistration(res,draft,'Choose a username of 3–30 letters, numbers, underscores or hyphens.',422);
  const password=input.password ?? '';
  if (password.length<8 || password.length>200 || password!==input.confirmPassword) {
    return showRegistration(res,draft,'Use a password of 8–200 characters and enter it again to confirm.',422);
  }
  if (db.prepare('SELECT 1 FROM accounts WHERE username=?').get(username) ||
      db.prepare('SELECT 1 FROM doctor_requests WHERE username=?').get(username)) {
    return showRegistration(res,draft,'That username is already registered or awaiting review at this hospital.',409);
  }
  if (!isIndependent && db.prepare('SELECT count(*) AS count FROM doctor_requests').get().count>=50) {
    return showRegistration(res,draft,'The registration queue is full. Try again later.',503);
  }
  const salt=entropy();
  const hash=scryptSync(password,salt,64).toString('hex');
  if (isIndependent) {
    tx(()=>{
      db.prepare('INSERT INTO accounts VALUES (?,?,?)').run(username,salt,hash);
      db.prepare('INSERT INTO user_profiles VALUES (?,?)').run(username,name);
      db.prepare('INSERT INTO doctor_details VALUES (?,?,?)').run(username,email,department);
    });
    return html(res,201,ui.doctorRegistration(site,'',{},'',true));
  }
  db.prepare('INSERT INTO doctor_requests (username,display_name,email,department,salt,hash) VALUES (?,?,?,?,?,?)')
    .run(username,name,email,department,salt,hash);
  return html(res,201,ui.doctorRegistration(site,'',{},'',true));
}

function register(path,input) {
  const name=(input.name ?? '').trim();
  const password=input.password ?? '';
  if (!validHospitalName(name)) return 'Enter a hospital name of 3–80 characters.';
  if (!hosted && (password.length<8 || password.length>200)) return 'Choose a password of 8–200 characters.';
  if (hospitalExists(name)) return 'That hospital name already exists.';
  if (db.prepare('SELECT 1 FROM hospital_requests WHERE name=?').get(name)) return 'Review the pending request for that hospital.';
  const contact=contactDetails(input);
  if (contact?.error) return contact.error;
  const salt=hosted ? '' : entropy();
  const hash=salt ? scryptSync(password,salt,64).toString('hex') : '';
  const failure=tx(()=>createHospital(name,contact.details,salt,hash));
  if (failure) return failure;
  return hosted ? name+' registered as pending. Hosted provisioning is required.' :
    name+' registered. Its portal is starting up and can be opened from Participating hospitals as doctor1.';
}

async function portal(req,res) {
  const url = new URL(req.url,'http://rarelink.local');
  const path = url.pathname;
  if (req.method==='GET' && path==='/style.css') return send(res,200,css,'text/css; charset=utf-8');
  if (req.method==='GET' && path==='/health') return json(res,200,{status:'ok',service:id});
  const sid = readCookie(req,sessionCookie);
  const session = sessions.get(sid);
  const authenticated = session && session.expires > Date.now();
  if (req.method==='GET' && path==='/options') return html(res,200,ui.allOptions(site,authenticated?session:null));
  if (req.method==='GET' && path==='/about') return html(res,200,ui.aboutModel(site,authenticated?session:null));
  if (path==='/register') {
    if (!isCoordinator) return req.method==='GET' ? redirect(res,site.registrationUrl) : send(res,405,'Method not allowed.');
    if (req.method==='GET') return showRegistration(res,{doctor:url.searchParams.get('as')==='doctor'?{}:null});
    if (req.method==='POST') return requestRegistration(req,res);
    return send(res,405,'Method not allowed.');
  }
  if (path==='/register-doctor' || path==='/doctor-login') {
    const signingIn=path==='/doctor-login';
    if (isCoordinator) {
      if (req.method!=='GET') return send(res,405,'Method not allowed.');
      const hospitals=members().map(peer=>({
        ...peer,url:(hosted?'https://'+process.env[siteKey(peer)+'_HOST']:
          'http://127.0.0.1:'+(peer.port+portOffset))+(signingIn?'/login':'/register-doctor'),
      }));
      if (signingIn) hospitals.push({...independentPortal,url:(hosted?'https://'+process.env.INDEPENDENT_HOST:
        'http://127.0.0.1:'+(independentPortal.port+portOffset))+'/login'});
      return html(res,200,ui.chooseDoctorHospital(site,authenticated?session:null,hospitals,signingIn));
    }
    if (signingIn) return req.method==='GET'?redirect(res,site.doctorLoginUrl):send(res,405,'Method not allowed.');
    if (req.method==='GET') return showRegistration(res);
    if (req.method==='POST') return requestRegistration(req,res);
    return send(res,405,'Method not allowed.');
  }
  if (path==='/login' && req.method==='GET') {
    const next=loginDestination(url.searchParams.get('next'));
    const roleParam=url.searchParams.get('role') ?? '';
    const roleChoice=['admin','doctor'].includes(roleParam) ? roleParam : '';
    return authenticated ? redirect(res,next) : showLogin(res,'',200,next==='/'?'':next,roleChoice);
  }
  if (path==='/login' && req.method==='POST') {
    const input = await form(req);
    const token = readCookie(req,loginCookie);
    const nonce = loginTokens.get(token);
    if (!nonce || nonce.registration || nonce.expires <= Date.now() || !same(token,input.csrf)) return send(res,403,'Reopen the login page and try again.');
    loginTokens.delete(token);
    const client = hosted ? (req.headers['x-rarelink-client'] ?? req.socket.remoteAddress) : req.socket.remoteAddress;
    if (attempts.size >= 5000 && !attempts.has(client)) return send(res,503,'Try again shortly.');
    let rate = attempts.get(client);
    if (!rate || rate.expires <= Date.now()) {
      rate = {count:0,expires:Date.now()+60000};
      attempts.set(client,rate);
    }
    if (++rate.count > 12) return send(res,429,'Too many sign-in attempts. Try again in one minute.');
    const username=(input.username ?? '').trim().toLowerCase();
    let account = db.prepare('SELECT * FROM accounts WHERE username=?').get(username);
    const role=isCoordinator ? 'admin' : 'doctor';
    const password = input.password ?? '';
    const hash = scryptSync(password,account?.salt ?? 'rarelink-invalid-account',64).toString('hex');
    const next=loginDestination(input.next);
    const roleChoice=['admin','doctor'].includes(input.role) ? input.role : '';
    if (!account || !same(account.hash,hash)) {
      const error=isCoordinator?'Username or password is incorrect. Doctors sign in at their hospital or independent workspace.':
        isIndependent?'Username or password is incorrect for the independent workspace.':
        'Username or password is incorrect for this hospital. A new doctor account must be approved before it can sign in.';
      return showLogin(res,error,401,next==='/'?'':next,roleChoice);
    }
    attempts.delete(client);
    sessions.delete(sid);
    const newId = entropy();
    sessions.set(newId,{username:account.username,role,token:entropy(),expires:Date.now()+duration*1000});
    return redirect(res,next,{'set-cookie':[cookie(sessionCookie,newId,duration),cookie(loginCookie,'',0)]});
  }
  if (req.method==='GET' && (path==='/references' || (path==='/' && !authenticated))) {
    const groups=await referenceGroups(members());
    const query=(url.searchParams.get('q') ?? '').trim().slice(0,100);
    const outcome=url.searchParams.get('outcome') ?? '';
    return html(res,200,ui.referenceDirectory(site,authenticated ? session : null,groups,{
      query,outcome,hospital:url.searchParams.get('hospital') ?? '',
      sort:url.searchParams.get('sort') ?? '',pageNumber:Number(url.searchParams.get('page') ?? 1),
    }));
  }
  const sharedCase=path.match(/^\/references\/([a-z][a-z0-9]*)\/(\d+)$/);
  if (sharedCase && req.method==='GET') {
    const source=members().find(peer=>peer.id===sharedCase[1]);
    const caseId=Number(sharedCase[2]);
    if (!source || !Number.isSafeInteger(caseId) || caseId<1) return send(res,404,'Case not found.');
    let record;
    try {
      record=await referencedCase(source,caseId);
    } catch {
      return send(res,503,'This hospital is temporarily unavailable. Try again later.');
    }
    if (!record) return send(res,404,'Case not found.');
    const saved=authenticated && Boolean(db.prepare(
      'SELECT 1 FROM saved_references WHERE username=? AND hospital=? AND case_id=?'
    ).get(session.username,source.id,caseId));
    const similarDoctors = authenticated && session.role === 'doctor'
      ? await findSimilarDoctors(JSON.parse(record.profile), {excludeLocalId: caseId, excludeHospitalId: source.id, doctorOnly: isIndependent ? session.username : null})
      : [];
    return html(res,200,ui.caseReference(site,authenticated ? session : null,record,source,'',saved,similarDoctors));
  }
  if (!authenticated) return req.method==='GET' ? redirect(res,'/login') : send(res,401,'Sign in to this portal.');
  const input = req.method==='POST' ? await form(req) : {};
  if (req.method==='POST' && !same(session.token,input.csrf)) return send(res,403,'Invalid form session. Reload the page.');
  if (path==='/logout' && req.method==='POST') {
    sessions.delete(sid);
    return redirect(res,'/login',{'set-cookie':cookie(sessionCookie,'',0)});
  }
  if (path==='/saved') {
    if (req.method==='GET') {
      const saved=db.prepare('SELECT hospital,case_id FROM saved_references WHERE username=? ORDER BY saved_at DESC').all(session.username);
      const peers=members();
      const groups=await referenceGroups(peers.filter(peer=>saved.some(row=>row.hospital===peer.id)));
      const cases=saved.map(row=>{
        const group=groups.find(candidate=>candidate.source.id===row.hospital);
        return {
          ...row,source:group?.source,offline:group?.offline,
          record:group?.rows?.find(record=>record.id===row.case_id),
        };
      });
      return html(res,200,ui.savedCases(site,session,cases));
    }
    if (req.method!=='POST') return send(res,405,'Method not allowed.');
    const caseId=Number(input.caseId);
    const source=members().find(peer=>peer.id===input.hospital);
    if (!/^[a-z][a-z0-9]*$/.test(input.hospital ?? '') || !Number.isSafeInteger(caseId) || caseId<1) return send(res,404,'Case not found.');
    if (input.action==='save' && source) {
      let record;
      try { record=await referencedCase(source,caseId); }
      catch { return send(res,503,'This hospital is temporarily unavailable. Try again later.'); }
      if (!record) return send(res,404,'Case not found.');
      db.prepare('INSERT OR IGNORE INTO saved_references VALUES (?,?,?,?)')
        .run(session.username,source.id,caseId,new Date().toISOString());
    } else if (input.action==='remove') {
      db.prepare('DELETE FROM saved_references WHERE username=? AND hospital=? AND case_id=?')
        .run(session.username,input.hospital,caseId);
    } else {
      return send(res,404,'Case not found.');
    }
    return redirect(res,input.returnTo==='case' && source ? '/references/'+source.id+'/'+caseId : '/saved');
  }
  if (path==='/profile') {
    const existingDetails=isCoordinator?null:{
      ...db.prepare('SELECT email,department FROM doctor_details WHERE username=?').get(session.username),
      ...JSON.parse(db.prepare('SELECT details FROM optional_doctor_profiles WHERE username=?').get(session.username)?.details ?? '{}'),
    };
    if (req.method==='GET') {
      const record=db.prepare('SELECT display_name FROM user_profiles WHERE username=?').get(session.username);
      const saved=session.profileSaved;
      delete session.profileSaved;
      return html(res,200,ui.accountProfile(site,session,record?.display_name ?? '',{saved,details:existingDetails}));
    }
    if (req.method!=='POST') return send(res,405,'Method not allowed.');
    const displayName=(input.displayName ?? '').trim();
    const details=isCoordinator?null:Object.fromEntries(ui.doctorProfileFields.map(field=>[field.key,(input[field.key] ?? existingDetails[field.key] ?? '').trim()]));
    if ([...displayName].length>60 || /[\u0000-\u001f\u007f]/.test(displayName)) {
      return html(res,422,ui.accountProfile(site,session,displayName,{details,error:'Use up to 60 characters without line breaks.'}));
    }
    if (details) {
      let error='';
      for (const field of ui.doctorProfileFields) {
        if ([...details[field.key]].length>field.max || /[\u0000-\u001f\u007f]/.test(details[field.key])) { error=field.label+' must be at most '+field.max+' characters without line breaks.'; break; }
      }
      if (!error && details.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(details.email)) error='Enter a valid work email or leave it blank.';
      if (!error && details.mobile && (!/^[+\d\s().-]+$/.test(details.mobile) || details.mobile.replace(/\D/g,'').length<7 || details.mobile.replace(/\D/g,'').length>15)) error='Enter a mobile number with 7 to 15 digits, or leave it blank.';
      if (error) return html(res,422,ui.accountProfile(site,session,displayName,{details,error}));
    }
    tx(()=>{
      db.prepare(`INSERT INTO user_profiles (username,display_name) VALUES (?,?)
        ON CONFLICT(username) DO UPDATE SET display_name=excluded.display_name`).run(session.username,displayName);
      if (details) {
        db.prepare(`INSERT INTO optional_doctor_profiles VALUES (?,?) ON CONFLICT(username) DO UPDATE SET details=excluded.details`).run(session.username,JSON.stringify(details));
        db.prepare(`INSERT INTO doctor_details VALUES (?,?,?) ON CONFLICT(username) DO UPDATE SET email=excluded.email,department=excluded.department`).run(session.username,details.email,details.department);
      }
    });
    session.profileSaved=true;
    return redirect(res,'/profile');
  }
  if (isCoordinator) {
    if (path==='/hospital-requests') {
      if (session.role!=='admin') return send(res,403,'Administrator access required.');
      if (req.method==='GET') {
        const requests=db.prepare('SELECT id,name,details,created_at,founder FROM hospital_requests ORDER BY id').all();
        const notice=session.requestNotice;
        delete session.requestNotice;
        return html(res,200,ui.hospitalRequests(site,session,requests,notice));
      }
      if (req.method!=='POST') return send(res,405,'Method not allowed.');
      const requestId=Number(input.requestId);
      if (!Number.isSafeInteger(requestId) || requestId<1) return send(res,404,'Request not found.');
      const request=db.prepare('SELECT * FROM hospital_requests WHERE id=?').get(requestId);
      if (!request || !['approve','reject'].includes(input.action)) return send(res,404,'Request not found.');
      session.requestNotice=tx(()=>{
        if (input.action==='approve') {
          if (hospitalExists(request.name)) return 'This hospital is already registered.';
          const failure=createHospital(request.name,JSON.parse(request.details),request.salt,request.hash,request.founder);
          if (failure) return failure;
        }
        db.prepare('DELETE FROM hospital_requests WHERE id=?').run(requestId);
        if (input.action==='reject') return 'Request rejected.';
        return hosted?'Hospital approved for hosted provisioning.':'Hospital approved. Its portal is starting up and will appear online shortly.';
      });
      if (input.action==='approve') await waitForHospital(request.name);
      if (input.returnTo==='dashboard') {
        session.notice=session.requestNotice;
        delete session.requestNotice;
        return redirect(res,'/');
      }
      return redirect(res,'/hospital-requests');
    }
    if (path==='/hospital-directory' && req.method==='GET') {
      const hospitals=activeHospitals().map(hospital=>({...hospital,contact:readContact(hospital.id)}));
      return html(res,200,ui.hospitalDirectory(site,session,hospitals));
    }
    const hospitalContact=path.match(/^\/hospital-directory\/([a-z][a-z0-9]*)$/);
    if (hospitalContact && ['GET','POST'].includes(req.method)) {
      const hospital=activeHospitals().find(peer=>peer.id===hospitalContact[1]);
      if (!hospital) return send(res,404,'Hospital not found.');
      if (req.method==='GET') {
        const saved=session.hospitalContactSaved===hospital.id;
        delete session.hospitalContactSaved;
        return html(res,200,ui.hospitalContact(site,session,hospital,readContact(hospital.id),{saved}));
      }
      if (session.role!=='admin') return send(res,403,'Administrator access required.');
      const {details,error}=contactDetails(input);
      if (error) return html(res,422,ui.hospitalContact(site,session,hospital,details,{error}));
      saveContact(hospital.id,details);
      session.hospitalContactSaved=hospital.id;
      return redirect(res,path);
    }
    if (path==='/' && req.method==='GET') {
      const notice = session.notice;
      delete session.notice;
      return dashboard(res,session,notice);
    }
    if (req.method==='POST' && path==='/remove-hospital') {
      if (session.role!=='admin') return send(res,403,'Administrator access required.');
      const hospitalId=(input.hospitalId ?? '').trim();
      const target=activeHospitals().find(h=>h.id===hospitalId);
      if (!target) return send(res,404,'Hospital not found.');
      tx(()=>{
        if (sites.some(s=>s.id===hospitalId)) {
          db.prepare('INSERT OR IGNORE INTO removed_hospitals VALUES (?)').run(hospitalId);
        } else {
          db.prepare('DELETE FROM hospitals WHERE id=?').run(hospitalId);
        }
        db.prepare('DELETE FROM hospital_contacts WHERE hospital=?').run(hospitalId);
      });
      session.notice='Hospital '+target.name+' removed.';
      return redirect(res,'/');
    }
    if (req.method==='POST' && path==='/restore-hospital') {
      if (session.role!=='admin') return send(res,403,'Administrator access required.');
      const hospitalId=(input.hospitalId ?? '').trim();
      const target=sites.find(s=>s.id===hospitalId);
      if (!target) return send(res,404,'Hospital not found.');
      db.prepare('DELETE FROM removed_hospitals WHERE id=?').run(hospitalId);
      await waitForHospital(target.name);
      session.notice='Hospital '+target.name+' restored.';
      return redirect(res,'/');
    }
    if (req.method==='POST' && ['/round','/register-hospital'].includes(path)) {
      if (session.role!=='admin') return send(res,403,'Administrator access required.');
      session.notice=path==='/round' ? await runRound() : register(path,input);
      if (path==='/register-hospital' && input.name) await waitForHospital(input.name.trim());
      return redirect(res,'/');
    }
    return send(res,404,'Page not found.');
  }
  if (path==='/' && req.method==='GET') return html(res,200,ui.home(site,session));
  if (path==='/evaluate') {
    if (req.method==='GET') return html(res,200,ui.symptomEvaluation(site,session));
    if (req.method!=='POST') return send(res,405,'Method not allowed.');
    let p;
    try { p=profile(input); }
    catch (error) {
      return html(res,422,ui.symptomEvaluation(site,session,{input,message:error.message,error:true}));
    }
    const result=await evaluate(p,true);
    const similarDoctors=await findSimilarDoctors(p, {doctorOnly: isIndependent ? session.username : null});
    return html(res,200,ui.symptomEvaluation(site,session,{input,message:result.message,result,similarDoctors}));
  }
  if (path==='/doctor-requests') {
    if (isIndependent) return send(res,404,'Page not found.');
    if (session.username!=='doctor1') return send(res,403,'Hospital registration reviewer access required.');
    if (req.method==='GET') {
      const requests=db.prepare('SELECT id,username,display_name,email,department FROM doctor_requests ORDER BY id').all();
      const doctors=db.prepare(`SELECT accounts.username,
        coalesce(user_profiles.display_name, accounts.username) AS display_name,
        coalesce(doctor_details.email, '') AS email,
        coalesce(doctor_details.department, '') AS department
        FROM accounts
        LEFT JOIN user_profiles ON user_profiles.username=accounts.username
        LEFT JOIN doctor_details ON doctor_details.username=accounts.username
        ORDER BY accounts.username`).all();
      const notice=session.doctorRequestNotice;
      delete session.doctorRequestNotice;
      return html(res,200,ui.doctorRequests(site,session,requests,notice,doctors));
    }
    if (req.method!=='POST') return send(res,405,'Method not allowed.');
    if (input.action==='add') {
      const username=(input.username ?? '').trim().toLowerCase();
      const displayName=(input.display_name ?? '').trim();
      const email=(input.email ?? '').trim();
      const department=(input.department ?? '').trim();
      const password=input.password ?? '';
      let error='';
      if (!/^[a-z][a-z0-9_-]{2,29}$/.test(username)) error='Choose a doctor username of 3–30 letters, numbers, underscores or hyphens.';
      else if (password.length<8 || password.length>200) error='Choose a password of 8–200 characters.';
      else if (displayName.length>60 || /[\u0000-\u001f\u007f]/.test(displayName)) error='Display name must be 60 characters or fewer.';
      else if (email && (email.length>120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) error='Enter a valid work email address.';
      else if (department.length>80 || /[\u0000-\u001f\u007f]/.test(department)) error='Department must be 80 characters or fewer.';
      else if (db.prepare('SELECT 1 FROM accounts WHERE username=?').get(username) ||
        db.prepare('SELECT 1 FROM doctor_requests WHERE username=?').get(username)) error='That doctor username already exists.';
      if (error) {
        session.doctorRequestNotice=error;
        return redirect(res,'/doctor-requests');
      }
      const salt=entropy();
      const hash=scryptSync(password,salt,64).toString('hex');
      tx(()=>{
        db.prepare('INSERT INTO accounts VALUES (?,?,?)').run(username,salt,hash);
        if (displayName) db.prepare('INSERT INTO user_profiles VALUES (?,?)').run(username,displayName);
        if (email || department) db.prepare('INSERT INTO doctor_details VALUES (?,?,?)').run(username,email,department);
      });
      session.doctorRequestNotice='Doctor '+username+' added.';
      return redirect(res,'/doctor-requests');
    }
    if (input.action==='delete') {
      const targetUsername=(input.username ?? '').trim().toLowerCase();
      if (!targetUsername || targetUsername==='doctor1') return send(res,403,'Cannot delete the hospital administrator account.');
      const existing=db.prepare('SELECT 1 FROM accounts WHERE username=?').get(targetUsername);
      if (!existing) return send(res,404,'Doctor not found.');
      tx(()=>{
        db.prepare('UPDATE cases SET doctor=NULL WHERE doctor=?').run(targetUsername);
        db.prepare('DELETE FROM case_reports WHERE reporter=?').run(targetUsername);
        db.prepare('DELETE FROM saved_references WHERE username=?').run(targetUsername);
        db.prepare('DELETE FROM optional_doctor_profiles WHERE username=?').run(targetUsername);
        db.prepare('DELETE FROM doctor_details WHERE username=?').run(targetUsername);
        db.prepare('DELETE FROM user_profiles WHERE username=?').run(targetUsername);
        db.prepare('DELETE FROM accounts WHERE username=?').run(targetUsername);
      });
      for (const [token,s] of sessions) if (s.username===targetUsername) sessions.delete(token);
      session.doctorRequestNotice='Doctor '+targetUsername+' removed.';
      return redirect(res,'/doctor-requests');
    }
    const requestId=Number(input.requestId);
    if (!Number.isSafeInteger(requestId) || requestId<1 || !['approve','reject'].includes(input.action)) return send(res,404,'Request not found.');
    const request=db.prepare('SELECT * FROM doctor_requests WHERE id=?').get(requestId);
    if (!request) return send(res,404,'Request not found.');
    tx(()=>{
      if (input.action==='approve') {
        db.prepare('INSERT INTO accounts VALUES (?,?,?)').run(request.username,request.salt,request.hash);
        db.prepare('INSERT INTO user_profiles VALUES (?,?)').run(request.username,request.display_name);
        db.prepare('INSERT INTO doctor_details VALUES (?,?,?)').run(request.username,request.email,request.department);
      }
      db.prepare('DELETE FROM doctor_requests WHERE id=?').run(requestId);
    });
    session.doctorRequestNotice=input.action==='approve'?'Doctor approved. They can now sign in to this hospital.':'Request rejected.';
    return redirect(res,'/doctor-requests');
  }
  if (path==='/records' && req.method==='GET') {
    const rows=db.prepare(`SELECT cases.*,
      (SELECT json_group_array(DISTINCT reason) FROM case_reports WHERE case_id=cases.id) AS report_reasons,
      EXISTS(SELECT 1 FROM case_reports WHERE case_id=cases.id AND reporter=?) AS reported_by_viewer
      FROM cases WHERE doctor IS NOT NULL AND deleted_at IS NULL AND (?=0 OR doctor=?) ORDER BY id DESC`)
      .all(session.username,Number(isIndependent),session.username)
      .map(row => row.doctor === session.username ? row : {...row, patient_name: null, patient_contact: null});
    const notice=session.caseNotice;
    delete session.caseNotice;
    return html(res,200,ui.records(site,session,isIndependent?rows.length:caseCount(),rows,notice));
  }
  const viewCase = path.match(/^\/records\/(\d+)$/);
  if (viewCase && ['GET','POST'].includes(req.method)) {
    const caseId=Number(viewCase[1]);
    if (!Number.isSafeInteger(caseId) || caseId < 1) return send(res,404,'Case not found.');
    const rawRecord=db.prepare(`SELECT cases.*,
      (SELECT json_group_array(DISTINCT reason) FROM case_reports WHERE case_id=cases.id) AS report_reasons
      FROM cases WHERE id=? AND doctor IS NOT NULL AND deleted_at IS NULL AND (?=0 OR doctor=?)`)
      .get(caseId,Number(isIndependent),session.username);
    if (!rawRecord) return send(res,404,'Case not found.');
    const record=rawRecord.doctor === session.username ? rawRecord : {...rawRecord, patient_name: null, patient_contact: null};
    const parsedProfile=JSON.parse(record.profile);
    const result=req.method==='POST' ? await evaluate(parsedProfile) : '';
    const similarDoctors=await findSimilarDoctors(parsedProfile, {excludeLocalId: caseId, excludeHospitalId: id, doctorOnly: isIndependent ? session.username : null});
    return html(res,200,ui.caseReference(site,session,record,undefined,result,false,similarDoctors));
  }
  const deleteCase = path.match(/^\/records\/(\d+)\/delete$/);
  const reportCase = path.match(/^\/records\/(\d+)\/report$/);
  if (reportCase && req.method==='POST') {
    if (isIndependent) return send(res,404,'Case not found.');
    const caseId=Number(reportCase[1]);
    if (!Number.isSafeInteger(caseId) || caseId < 1) return send(res,404,'Case not found.');
    if (!Object.hasOwn(ui.reportReasons,input.reason)) return send(res,422,'Select a reason for the report.');
    const result=db.prepare(`INSERT INTO case_reports (case_id, reporter, reason, created_at)
      SELECT id, ?, ?, ? FROM cases WHERE id=? AND doctor IS NOT NULL AND doctor<>? AND deleted_at IS NULL
      ON CONFLICT(case_id, reporter) DO NOTHING`)
      .run(session.username,input.reason,new Date().toISOString(),caseId,session.username);
    if (!result.changes) {
      const existing=db.prepare(`SELECT 1 FROM case_reports JOIN cases ON cases.id=case_reports.case_id
        WHERE case_id=? AND reporter=? AND deleted_at IS NULL`).get(caseId,session.username);
      return existing ? send(res,409,'You already reported this case.') : send(res,404,'Case not found.');
    }
    session.caseNotice='Report submitted. The case is flagged for review.';
    return redirect(res,'/records');
  }
  if (deleteCase && req.method==='POST') {
    const caseId = Number(deleteCase[1]);
    if (!Number.isSafeInteger(caseId) || caseId < 1) return send(res,404,'Case not found.');
    const result = db.prepare('UPDATE cases SET deleted_at=? WHERE id=? AND doctor=? AND deleted_at IS NULL')
      .run(new Date().toISOString(),caseId,session.username);
    if (!result.changes) return send(res,404,'Case not found.');
    session.caseNotice=isIndependent?'Fictional case deleted.':'Fictional case deleted from the active training set.';
    return redirect(res,'/records');
  }
  const disease = diseases.findIndex(d=>path==='/cases/'+d.slug);
  if (disease===-1) return send(res,404,'Page not found.');
  if (req.method==='GET') return html(res,200,ui.casePage(site,session,disease));
  if (req.method!=='POST') return send(res,405,'Method not allowed.');
  let p;
  const patientName = (input.patient_name ?? '').trim();
  const patientContact = (input.patient_contact ?? '').trim();
  try {
    p=profile(input);
    if (patientName.length > 120) throw new Error('Patient name must be 120 characters or fewer.');
    if (patientContact.length > 160) throw new Error('Patient contact info must be 160 characters or fewer.');
    if (input.action==='save' && !/^[0-3]$/.test(input.outcome ?? '')) throw new Error('Select a known outcome before saving.');
    if (!['save','evaluate'].includes(input.action)) throw new Error('Choose an available action.');
  } catch (error) {
    return html(res,422,ui.casePage(site,session,disease,{input,outcome:input.outcome,error:true,message:error.message}));
  }
  if (input.action==='save') {
    db.prepare('INSERT INTO cases (profile,label,doctor,created,patient_name,patient_contact) VALUES (?,?,?,?,?,?)')
      .run(JSON.stringify(p),Number(input.outcome),session.username,new Date().toISOString(),patientName || null,patientContact || null);
    session.caseNotice='Fictional case saved.';
    return redirect(res,'/records');
  }
  const message=await evaluate(p);
  const similarDoctors=await findSimilarDoctors(p, {doctorOnly: isIndependent ? session.username : null});
  return html(res,200,ui.casePage(site,session,disease,{input,outcome:input.outcome,message,similarDoctors}));
}

async function federation(req,res) {
  const token=req.headers.authorization;
  if (isCoordinator && req.method==='GET' && req.url==='/model' && same(token,'Bearer '+independentModelKey)) {
    return json(res,200,latest());
  }
  if (!isCoordinator && req.url==='/similar-doctors') {
    if (!same(token,'Bearer '+referenceKey)) return send(res,401,'Unauthorized.');
    if (req.method!=='POST') return send(res,405,'Method not allowed.');
    let payload;
    const raw = await body(req,'application/json');
    try { payload=JSON.parse(raw); } catch { return send(res,400,'Invalid JSON.'); }
    if (!payload?.profile || typeof payload.profile !== 'object' || Array.isArray(payload.profile)) {
      return send(res,400,'Invalid profile.');
    }
    return json(res,200,localSimilarDoctors(payload.profile));
  }
  if (!isCoordinator && (req.url==='/references' || req.url.startsWith('/references/'))) {
    if (!same(token,'Bearer '+referenceKey)) return send(res,401,'Unauthorized.');
    if (req.method!=='GET') return send(res,405,'Method not allowed.');
    if (req.url==='/references') return json(res,200,referenceList());
    const match=req.url.match(/^\/references\/(\d+)$/);
    const caseId=Number(match?.[1]);
    if (!Number.isSafeInteger(caseId) || caseId<1) return send(res,404,'Case not found.');
    return json(res,200,referenceDetail(caseId) ?? null);
  }
  const allowedKeys=isCoordinator ? members().map(peerKey) : Object.values(keys);
  if (!allowedKeys.some(key=>same(token,'Bearer '+key))) return send(res,401,'Unauthorized.');
  if (isCoordinator) {
    if (req.method==='GET' && req.url==='/model') return json(res,200,latest());
    return send(res,404,'Not found.');
  }
  if (req.method==='GET' && req.url==='/status') return json(res,200,{count:caseCount()});
  if (req.method!=='POST' || req.url!=='/train') return send(res,404,'Not found.');
  let payload;
  const raw = await body(req,'application/json');
  try { payload=JSON.parse(raw); } catch { return send(res,400,'Invalid JSON.'); }
  const {round,base} = payload ?? {};
  if (typeof round !== 'string' || !/^[a-f0-9]{64}$/.test(round) || !validModel(base)) return send(res,422,'Invalid round.');
  if (base.version < cached().version) return send(res,409,'Stale round.');
  cache(base);
  const records=db.prepare('SELECT profile,label FROM cases WHERE deleted_at IS NULL ORDER BY id').all().map(r=>({p:JSON.parse(r.profile),y:r.label}));
  if (!allowedCount(records.length)) return send(res,422,'Invalid training sample count.');
  return json(res,200,{id,round,version:base.version,count:records.length,weights:train(base.weights,records)});
}

function serve(handler,port,description) {
  createServer({requestTimeout:15000,headersTimeout:10000},(req,res)=>{
    handler(req,res).catch(error=>{
      if (!error.status) console.error(id+' '+description+' request failed:',error.code ?? error.name);
      if (!res.headersSent && !res.destroyed) send(res,error.status ?? 500,error.status ? error.message : 'The request could not be completed.');
    });
  }).listen(port,hosted?'0.0.0.0':'127.0.0.1',()=>console.log(id+' '+description+' listening on '+port));
}
serve(portal,site.port+portOffset,'portal');
if (!isIndependent) serve(federation,(isCoordinator?8200:site.internal)+portOffset,'federation');

