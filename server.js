'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {spawn} = require('node:child_process');
const m = require('./model');
const sites = {
  aster:{name:'Aster Teaching Hospital',port:4101,count:420,seed:10,prevalence:.23,doctors:['asha','arun']},
  river:{name:'Riverbank Medical Centre',port:4102,count:300,seed:22,prevalence:.31,doctors:['meera','manoj']},
  cedar:{name:'Cedar Regional Hospital',port:4103,count:180,seed:34,prevalence:.39,doctors:['nisha','nikhil']}
};
const role = process.argv[2];
if (!role) {
  const keys = Object.keys(sites);
  const env = {...process.env};
  keys.forEach(id => env['RARELINK_KEY_' + id.toUpperCase()] = crypto.randomBytes(32).toString('hex'));
  const children = ['coordinator',...keys].map(id =>
    spawn(process.execPath,[__filename,id],{env,stdio:'inherit'}));
  let stopping = false;
  function stop(code) {
    if (stopping) return;
    stopping = true;
    children.forEach(child => child.kill());
    process.exitCode = code;
  }
  children.forEach(child => child.on('exit',() => stop(1)));
  process.on('SIGINT',() => stop(0));
  process.on('SIGTERM',() => stop(0));
} else {
  serve(role);
}
function serve(id) {
  const coordinator = id === 'coordinator';
  const site = sites[id];
  if (!coordinator && !Object.hasOwn(sites,id)) throw Error('Unknown hospital.');
  const keyName = siteId => 'RARELINK_KEY_' + siteId.toUpperCase();
  for (const siteId of coordinator ? Object.keys(sites) : [id]) {
    if ((process.env[keyName(siteId)] || '').length < 32) throw Error('Configure a federation key for ' + siteId);
  }
  const root = process.env.RARELINK_DATA_DIR || path.join(__dirname,'data');
  const folder = path.join(root,id);
  fs.mkdirSync(folder,{recursive:true});
  const file = path.join(folder,coordinator ? 'global-evidence.json' : 'local-evidence.json');
  const base = coordinator ? (process.env.RARELINK_FRESH === '1' ? {weights:m.initial(),history:[]} : require('./baseline.json')) :
    {records:[],weights:null,trainedOn:null};
  const saved = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file,'utf8')) : base;
  let state = saved, busy = false;
  const seedRecords = coordinator ? [] : m.generate(site.count,site.seed,site.prevalence);
  const validation = coordinator ? m.generate(800,400,.30) : [];
  const accounts = coordinator ? ['coordinator'] : site.doctors;
  const credentials = new Map(accounts.map(user => {
    const salt = crypto.randomBytes(16);
    const password = 'Demo-' + user + '-26!';
    return [user,{salt,hash:crypto.scryptSync(password,salt,64)}];
  }));
  const sessions = new Map();
  const cookieName = 'rarelink_' + id;
  const html = fs.readFileSync(path.join(__dirname,'portal.html'));
  const port = Number(process.env.RARELINK_PORT || (coordinator ? (process.env.PORT || 4100) : site.port));
  const host = process.env.RARELINK_HOST || (coordinator && process.env.PORT ?'0.0.0.0' : '127.0.0.1');
  
  function commit(next) {
    fs.writeFileSync(file + '.tmp',JSON.stringify(next),{mode:0o600});
    fs.renameSync(file + '.tmp',file);
    state = next;
  }
  function same(left,right) {
    const a = Buffer.from(left), b = Buffer.from(right);
    return a.length === b.length && crypto.timingSafeEqual(a,b);
  }
  function validWeights(weights) {
    return Array.isArray(weights) && weights.length === m.initial().length && weights.every(Number.isFinite);
  }
  async function round() {
    if (busy) throw fault(409,'A round is already running.');
    busy = true;
    try {
      const version = state.history.length;
      const updates = await Promise.allSettled(Object.entries(sites).map(async ([siteId,node]) => {
        const url = process.env['RARELINK_URL_' + siteId.toUpperCase()] || 'http://127.0.0.1:' + node.port;
        const response = await fetch(url + '/federation/train',{
          method:'POST', signal:AbortSignal.timeout(5000),
          headers:{'Content-Type':'application/json',Authorization:'Bearer ' + process.env[keyName(siteId)]},
          body:JSON.stringify({weights:state.weights,version})
        });
        if (!response.ok) throw Error(node.name);
        const update = await response.json();
        if (!validWeights(update.weights) || !Number.isSafeInteger(update.count) || update.count < 1 || update.version !== version) {
          throw Error(node.name);
        }
        return {siteId, count:update.count, weights:update.weights};
      }));
      const failed = updates.flatMap((result,i) => result.status === 'rejected' ? [Object.values(sites)[i].name] : []);
      if (failed.length) throw fault(503,'Round paused. Check these hospital services: ' + failed.join(', '));
      const contributions = updates.map(result => result.value);
      const weights = m.aggregate(contributions);
      const entry = {round:version+1, metrics:m.evaluate(weights,validation),
        hospitals:contributions.map(({siteId,count}) => ({name:sites[siteId].name,count}))};
      commit({weights,history:[...state.history,entry]});
      return entry;
    } finally { busy = false; }
  }
  http.createServer(async (req,res) => {
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('X-Frame-Options','DENY');
    const route = req.method + ' ' + req.url;
    try {
      if (route === 'GET /') {
        res.setHeader('Content-Type','text/html; charset=utf-8');
        return res.end(html);
      }
      if (route === 'GET /api/portal') return json(res,{coordinator,name:coordinator ? 'Federation Coordinator' : site.name,features:m.features,labels:m.labels,evidence:m.evidence});
      if (route === 'POST /federation/train' && !coordinator) {
        if (!same(req.headers.authorization || '', 'Bearer ' + process.env[keyName(id)])) throw fault(401,'Unauthorized hospital request.');
        const {weights,version} = await body(req);
        if (!validWeights(weights) || !Number.isSafeInteger(version) || version < 0) throw fault(400,'Invalid global model.');
        const records = [...seedRecords,...state.records];
        const localWeights = m.train(weights,records);
        commit({...state,weights:localWeights,trainedOn:version});
        return json(res,{weights:localWeights,count:records.length,version});
      }
      if (!req.url.startsWith('/api/')) throw fault(404,'Page unavailable.');
      if (req.method === 'POST' && req.headers['x-rarelink-request'] !== '1') throw fault(403,'Invalid browser request.');
      const sid = new RegExp('(?:^|; )' + cookieName + '=([a-f0-9]{64})(?:;|$)').exec(req.headers.cookie || '')?.[1];
      const session = sessions.get(sid);
      if (route === 'POST /api/login') {
        const {username,password} = await body(req);
        const account = credentials.get(username);
        if (!account || typeof password !== 'string' || password.length > 128 ||
            !crypto.timingSafeEqual(crypto.scryptSync(password,account.salt,64),account.hash)) {
          throw fault(401,'Check your username and password for this portal.');
        }
        const now = Date.now();
        for (const [token,active] of sessions) if (active.expires <= now) sessions.delete(token);
        sessions.delete(sid);
        const token = crypto.randomBytes(32).toString('hex');
        sessions.set(token,{username,expires:now+14400000});
        cookie(res,cookieName,token,14400);
        return json(res,{username});
      }
      if (!session || session.expires <= Date.now()) throw fault(401,'Sign in to continue.');
      if (route === 'POST /api/logout') {
        sessions.delete(sid);
        cookie(res,cookieName,'',0);
        return json(res,{});
      }
      if (route === 'GET /api/dashboard') {
        return json(res,coordinator ?
          {username:session.username,history:state.history,hospitals:Object.values(sites).map(node => node.name)} :
          {username:session.username,count:seedRecords.length+state.records.length,entered:state.records.length,trainedOn:state.trainedOn});
      }
      if (route === 'POST /api/record' && !coordinator) {
        const record = readRecord(await body(req));
        if (state.records.length >= 5000) throw fault(409,'This demo hospital has reached its record limit.');
        commit({...state,records:[...state.records,{...record,enteredBy:session.username}]});
        return json(res,{count:seedRecords.length+state.records.length,entered:state.records.length},201);
      }
      if (route === 'POST /api/score' && coordinator) {
        if (!state.history.length) throw fault(409,'Run a training round first.');
        return json(res,m.score(state.weights,readRecord(await body(req),false)));
      }
      if (route === 'POST /api/round' && coordinator) return json(res,await round());
      throw fault(404,'Action unavailable in this portal.');
    } catch (error) {
      if (!error.status) console.error(error);
      json(res,{error:error.status ? error.message : 'The server could not complete the request.'},error.status || 500);
    }
  }).listen(port,host,() => console.log((coordinator ? 'Coordinator' : site.name) + '  http://' + host + ':' + port));
}
function readRecord(input,withLabel=true) {
  if (!input || !Number.isInteger(input.age) || input.age < 0 || input.age > 120) throw fault(400,'Age must be a whole number from 0 to 120.');
  const record = {age:input.age};
  for (const key of m.features.map(([name]) => name)) {
    if (input[key] !== 0 && input[key] !== 1 && input[key] !== null) throw fault(400,'Choose present, absent, or unknown for every finding.');
    record[key] = input[key];
  }
  if (!withLabel) return record;
  if (!Number.isInteger(input.label) || input.label < 0 || input.label >= m.labels.length) throw fault(400,'Choose a valid known outcome.');
  return {...record,label:input.label};
}
function cookie(res,name,value,lifetime) {
  const secure = process.env.RARELINK_SECURE_COOKIE === '1' ? '; Secure' : '';
  res.setHeader('Set-Cookie',name + '=' + value + '; Path=/api; HttpOnly; SameSite=Strict; Max-Age=' + lifetime + secure);
}
function fault(status,message) { return Object.assign(Error(message),{status}); }
function json(res,value,status=200) {
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});
  res.end(JSON.stringify(value));
}
async function body(req) {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk.toString('utf8');
    if (raw.length > 12000) throw fault(413,'Request is too large.');
  }
  try {
    const value = JSON.parse(raw);
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error();
    return value;
  } catch { throw fault(400,'Expected a JSON object.'); }
}




