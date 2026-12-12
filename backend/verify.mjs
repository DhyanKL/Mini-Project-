import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { diseases, fields, labels, fedAvg, validWeights } from './model.mjs';

const data = await mkdtemp(join(tmpdir(),'rarelink-verify-'));
const processes = new Map();
const ports = {coord:8100,cedar:8101,lakeside:8102,sunrise:8103};
const portOffset = 10000;
const localUrl = port => 'http://127.0.0.1:'+(port+portOffset);

async function hit(id,path,{cookies=[],fields}={}) {
  const headers = {cookie:cookies.join('; ')};
  if (fields) headers['content-type']='application/x-www-form-urlencoded';
  const response = await fetch(localUrl(ports[id])+path,{
    redirect:'manual',method:fields?'POST':'GET',headers,body:fields?new URLSearchParams(fields):undefined,
    signal:AbortSignal.timeout(12000),
  });
  return {status:response.status,html:await response.text(),location:response.headers.get('location'),
    cookies:response.headers.getSetCookie().map(c=>c.split(';')[0])};
}

async function start(id) {
  const child = spawn(process.execPath,[fileURLToPath(new URL('./server.mjs',import.meta.url)),id],{stdio:['ignore','ignore','inherit'],
    env:{...process.env,RARELINK_MODE:'local',RARELINK_DATA:data,RARELINK_PORT_OFFSET:String(portOffset)}});
  processes.set(id,child);
  for (let attempt=0;attempt<80;attempt++) {
    if (child.exitCode!==null) throw new Error(id+' exited during startup.');
    try {
      const health=await hit(id,'/health');
      if (health.status===200 && JSON.parse(health.html).service===id && child.exitCode===null) {
        await wait(125);
        if (child.exitCode===null) return;
      }
    } catch {}
    await wait(100);
  }
  throw new Error(id+' did not start.');
}
async function stop(id) {
  const child=processes.get(id);
  if (child.exitCode===null && child.signalCode===null) {
    const exit=once(child,'exit');
    child.kill();
    await exit;
  }
  processes.delete(id);
}

function csrf(html) {
  return html.match(/name="csrf" value="([a-f0-9]+)"/)[1];
}
async function login(id,username,password) {
  const loginPage=await hit(id,'/login');
  assert.equal(loginPage.status,200);
  const auth=await hit(id,'/login',{cookies:loginPage.cookies,fields:{csrf:csrf(loginPage.html),username,password}});
  assert.equal(auth.status,303);
  return {cookies:[auth.cookies[0]]};
}
function post(auth,token,fields={}) {
  return {...auth,fields:{csrf:token,...fields}};
}
const formPaths=diseases.map(d=>'/cases/'+d.slug);

try {
  await Promise.all(Object.keys(ports).map(start));
  console.log('PASS four independently running services');
  const admin=await login('coord','admin','admin-demo');
  const cedar1=await login('cedar','doctor1','doctor1-demo');
  const cedar2=await login('cedar','doctor2','doctor2-demo');
  const lake=await login('lakeside','doctor1','doctor1-demo');
  await login('sunrise','doctor2','doctor2-demo');
  console.log('PASS coordinator and individual doctors sign in across all hospitals');
  const doctorProfile=await hit('cedar','/profile',cedar1);
  assert.match(doctorProfile.html,/My profile/);
  assert.match(doctorProfile.html,/Cedar Grove Hospital/);
  assert.match((await hit('coord','/profile',admin)).html,/<p>Administrator<\/p>/);
  assert.equal((await hit('cedar','/profile')).location,'/login');
  assert.equal((await hit('cedar','/profile',{fields:{displayName:'Unauthenticated'}})).status,401);
  assert.equal((await hit('cedar','/profile',post(cedar1,'bad',{displayName:'Bad token'}))).status,403);
  assert.equal((await hit('cedar','/profile',post(cedar1,csrf(doctorProfile.html),{displayName:'x'.repeat(61)}))).status,422);
  assert.equal((await hit('cedar','/profile',post(cedar1,csrf(doctorProfile.html),{displayName:'Cedar Demo Doctor',username:'doctor2'}))).location,'/profile');
  assert.match((await hit('cedar','/profile',cedar1)).html,/Cedar Demo Doctor/);
  assert.doesNotMatch((await hit('cedar','/profile',cedar2)).html,/Cedar Demo Doctor/);
  assert.doesNotMatch((await hit('lakeside','/profile',lake)).html,/Cedar Demo Doctor/);
  const optionalProfile={displayName:'Cedar Demo Doctor',mobile:'+91 90000 00000',email:'demo@example.test',department:'Genetics',specialty:'Rare conditions',qualifications:'Demo qualification',registrationNumber:'DEMO-123',bio:'Fictional profile <example>'};
  assert.equal((await hit('cedar','/profile',post(cedar1,csrf(doctorProfile.html),optionalProfile))).status,303);
  const editedProfile=await hit('cedar','/profile',cedar1);
  assert.match(editedProfile.html,/\+91 90000 00000/);
  assert.match(editedProfile.html,/Fictional profile &lt;example&gt;/);
  assert.match(editedProfile.html,/action="\/logout"/);
  assert.doesNotMatch(editedProfile.html.split('</header>')[0],/action="\/logout"/);
  assert.doesNotMatch((await hit('cedar','/',cedar1)).html,/action="\/logout"/);
  assert.doesNotMatch((await hit('cedar','/profile',cedar2)).html,/90000 00000|DEMO-123/);
  assert.doesNotMatch((await hit('cedar','/references')).html,/90000 00000|DEMO-123/);
  assert.equal((await hit('cedar','/profile',post(cedar1,csrf(doctorProfile.html),{...optionalProfile,mobile:'invalid'}))).status,422);
  assert.equal((await hit('cedar','/profile',post(cedar1,csrf(doctorProfile.html),{...optionalProfile,email:'invalid'}))).status,422);
  assert.match((await hit('cedar','/profile',cedar1)).html,/\+91 90000 00000/);
  assert.equal((await hit('cedar','/profile',post(cedar1,csrf(doctorProfile.html),{displayName:'Cedar Demo Doctor',mobile:'',email:'',department:'',specialty:'',qualifications:'',registrationNumber:'',bio:''}))).status,303);
  assert.doesNotMatch((await hit('cedar','/profile',cedar1)).html,/90000 00000|DEMO-123/);
  console.log('PASS optional doctor details, validation, private storage, clearing fields and profile-only sign out');
  console.log('PASS private profile editing, account isolation and hospital isolation');
  assert.equal((await hit('lakeside','/records',cedar1)).status,303);
  assert.equal((await hit('cedar','/records',admin)).status,303);
  assert.equal((await hit('coord','/round',post(cedar1,'bad'))).status,401);
  assert.equal((await hit('cedar',formPaths[0],post(cedar1,'bad'))).status,403);
  assert.equal((await hit('cedar','/train')).status,303);
  assert.equal((await fetch(localUrl(8201)+'/status')).status,401);
  console.log('PASS foreign sessions rejected, CSRF enforced and federation requires authentication');
  const token=csrf((await hit('cedar','/profile',cedar1)).html);
  for (const id of ['cedar','lakeside','sunrise']) {
    const auth=id==='cedar'?cedar1:id==='lakeside'?lake:await login('sunrise','doctor1','doctor1-demo');
    for (const path of formPaths) {
      const page=await hit(id,path,auth);
      assert.equal(page.status,200);
      for (const group of ['Symptoms','Lab Findings','Known Outcome','Additional findings','Not measured']) assert.ok(page.html.includes(group));
      assert.doesNotMatch(page.html, /value="[0-3]" selected/);
    }
  }
  console.log('PASS all three forms on all three hospitals; outcomes start blank');
  const ambiguous=await hit('cedar',formPaths[0],post(cedar1,token,{action:'evaluate'}));
  assert.match(ambiguous.html,/Inconclusive · Model v0/);
  const fictional={age:'8',cough:'present',growth:'present',chloride:'present',weakness:'absent',gowers:'absent',ck:'unmeasured',pain:'absent',anemia:'absent',swelling:'absent'};
  const neutral=await hit('cedar','/evaluate',cedar1);
  assert.equal(neutral.status,200);
  assert.match(neutral.html,/Evaluate symptoms/);
  assert.doesNotMatch(neutral.html,/name="outcome"/);
  for (const key of Object.keys(fictional)) assert.ok(neutral.html.includes('name="'+key+'"'));
  const neutralToken=csrf(neutral.html);
  assert.equal((await hit('cedar','/evaluate')).location,'/login');
  assert.equal((await hit('cedar','/evaluate',{fields:fictional})).status,401);
  assert.equal((await hit('coord','/evaluate',admin)).status,404);
  assert.equal((await hit('cedar','/evaluate',post(cedar1,'bad',fictional))).status,403);
  assert.equal((await hit('cedar','/evaluate',post(cedar1,neutralToken,{age:'121'}))).status,422);
  const emptyPrediction=await hit('cedar','/evaluate',post(cedar1,neutralToken));
  assert.match(emptyPrediction.html,/Inconclusive · Model v0/);
  assert.match(emptyPrediction.html,/Enter at least two observed findings/);
  const detailedPrediction=await hit('cedar','/evaluate',post(cedar1,neutralToken,fictional));
  assert.match(detailedPrediction.html,/Simulated match: Cystic fibrosis · Model v0/);
  assert.match(detailedPrediction.html,/Machine learning prediction/);
  assert.match(detailedPrediction.html,/not validated probabilities/);
  const modelScores=[...detailedPrediction.html.matchAll(/<td>(\d+\.\d)%<\/td>/g)].map(m=>Number(m[1]));
  assert.equal(modelScores.length,4);
  assert.ok(Math.abs(modelScores.reduce((a,b)=>a+b,0)-100)<0.3);
  assert.ok(modelScores[0]>=68);
  const guesses=await Promise.all(formPaths.map(path=>hit('cedar',path,post(cedar1,token,{...fictional,action:'evaluate',outcome:'2'}))));
  for (const response of guesses) assert.match(response.html,/Simulated match: Cystic fibrosis · Model v0/);
  assert.match((await hit('cedar','/records',cedar2)).html,/144 fictional training records/);
  assert.equal((await hit('cedar',formPaths[0],post(cedar1,token,{...fictional,action:'save'}))).status,422);
  assert.equal((await hit('cedar',formPaths[0],post(cedar1,token,{...fictional,action:'save',outcome:'1',age:'122'}))).status,422);
  assert.equal((await hit('cedar',formPaths[0],post(cedar1,token,{...fictional,sex:'invalid',action:'save',outcome:'3'}))).status,422);
  const maleEvaluation=await hit('cedar',formPaths[0],post(cedar1,token,{...fictional,sex:'male',action:'evaluate'}));
  assert.match(maleEvaluation.html,/<option value="male" selected>Male/);
  assert.match(maleEvaluation.html,/<option value="present" selected>YES/);
  assert.match(maleEvaluation.html,/<option value="absent" selected>NO/);
  assert.equal((await hit('cedar',formPaths[0],post(cedar1,token,{...fictional,sex:'female',action:'save',outcome:'3'}))).status,303);
  const records=await hit('cedar','/records',cedar2);
  assert.match(records.html,/145 fictional training records/);
  assert.match(records.html,/None of these target conditions/);
  const reportPath=records.html.match(/action="(\/records\/\d+\/report)"/)[1];
  const reviewerToken=csrf(records.html);
  assert.equal((await hit('cedar',reportPath,post(cedar1,token,{reason:'outcome'}))).status,404);
  assert.equal((await hit('cedar',reportPath,post(cedar2,'bad',{reason:'outcome'}))).status,403);
  assert.equal((await hit('cedar',reportPath,post(cedar2,reviewerToken,{reason:'invalid'}))).status,422);
  assert.equal((await hit('lakeside',reportPath,post(cedar2,reviewerToken,{reason:'outcome'}))).status,401);
  assert.equal((await hit('cedar',reportPath,post(cedar2,reviewerToken,{reason:'outcome'}))).status,303);
  assert.equal((await hit('cedar',reportPath,post(cedar2,reviewerToken,{reason:'duplicate'}))).status,409);
  const flagged=await hit('cedar','/records',cedar1);
  assert.match(flagged.html,/Flagged for review/);
  assert.match(flagged.html,/Known outcome looks incorrect/);
  assert.doesNotMatch(flagged.html,/doctor2/);
  const referencePath=records.html.match(/href="(\/records\/\d+)">Case #/)[1];
  const reference=await hit('cedar',referencePath,cedar2);
  assert.equal(reference.status,200);
  assert.match(reference.html,/Fictional case reference/);
  assert.match(reference.html,/<dt>Sex<\/dt><dd>Female<\/dd>/);
  assert.match(reference.html,/Flagged for review/);
  assert.match(reference.html,/Persistent cough<\/dt><dd>YES/);
  const savedResult=await hit('cedar',referencePath,post(cedar2,csrf(reference.html)));
  assert.match(savedResult.html,/Simulated match: Cystic fibrosis · Model v0/);
  assert.equal((await hit('cedar',referencePath)).status,303);
  assert.equal((await hit('lakeside',referencePath,lake)).status,404);
  console.log('PASS colleagues can revisit a local case; other hospitals cannot access it');
  const sharedPath=referencePath.replace('/records/','/references/cedar/');
  const sunrise=await login('sunrise','doctor1','doctor1-demo');
  for (const [id,auth] of [['lakeside',lake],['sunrise',sunrise]]) {
    const directory=await hit(id,'/references',auth);
    assert.ok(directory.html.includes(sharedPath));
    assert.match(directory.html,/Cedar Grove Hospital/);
    const shared=await hit(id,sharedPath,auth);
    assert.equal(shared.status,200);
    assert.match(shared.html,/Persistent cough<\/dt><dd>YES/);
    assert.match(shared.html,/Flagged for review/);
    assert.doesNotMatch(shared.html.split('<main')[1],/doctor1|doctor2|Confirm delete|Submit report/);
    assert.equal((await hit(id,sharedPath,post(auth,csrf(shared.html)))).status,404);
  }
  for (const id of Object.keys(ports)) {
    const landing=await hit(id,'/');
    assert.equal(landing.status,200);
    assert.ok(landing.html.includes(sharedPath));
    assert.match(landing.html,/href="\/login"><strong>Sign in/);
    assert.doesNotMatch(landing.html,/Run federated round|Register a hospital|Register a viewer|Holdout evaluation|doctor1/);
    const publicCase=await hit(id,sharedPath);
    assert.equal(publicCase.status,200);
    assert.match(publicCase.html,/Persistent cough<\/dt><dd>YES/);
    assert.doesNotMatch(publicCase.html,/doctor1|doctor2|Confirm delete|Submit report|Evaluate saved fictional case/);
    assert.equal((await hit(id,sharedPath,{fields:{}})).status,401);
  }
  assert.equal((await hit('cedar',formPaths[0])).location,'/login');
  for (const action of ['save','evaluate']) {
    assert.equal((await hit('cedar',formPaths[0],{fields:{action}})).status,401);
  }
  assert.equal((await hit('cedar',referencePath,{fields:{}})).status,401);
  assert.equal((await hit('coord','/register-viewer',{fields:{}})).status,401);
  assert.equal((await hit('coord',sharedPath,admin)).status,200);
  const matches=await hit('coord','/references?q=Cedar+Grove&outcome=3');
  assert.ok(matches.html.includes(sharedPath));
  assert.match(matches.html,/1 case for “Cedar Grove”/);
  assert.doesNotMatch((await hit('coord','/references?q=Cedar+Grove&outcome=1')).html,new RegExp(sharedPath));
  const escapedSearch=await hit('coord','/references?q=%3Cscript%3E');
  assert.doesNotMatch(escapedSearch.html,/<script>/);
  assert.match(escapedSearch.html,/0 cases for “&lt;script&gt;”/);
  assert.ok((await hit('coord','/references?hospital=cedar')).html.includes(sharedPath));
  assert.ok(!(await hit('coord','/references?hospital=lakeside')).html.includes(sharedPath));
  assert.equal((await hit('lakeside','/saved')).location,'/login');
  assert.equal((await hit('lakeside','/saved',{fields:{hospital:'cedar',caseId:'145',action:'save'}})).status,401);
  const sourceCaseId=referencePath.split('/').at(-1);
  const browserLogin=await hit('lakeside','/login?next='+encodeURIComponent(sharedPath));
  const bookmarkedLogin=await hit('lakeside','/login',{cookies:browserLogin.cookies,fields:{
    username:'doctor1',password:'doctor1-demo',csrf:csrf(browserLogin.html),next:sharedPath,
  }});
  assert.equal(bookmarkedLogin.location,sharedPath);
  const bookmarkPage=await hit('lakeside',sharedPath,lake);
  const bookmark={hospital:'cedar',caseId:sourceCaseId,action:'save',returnTo:'case'};
  assert.equal((await hit('lakeside','/saved',post(lake,'bad',bookmark))).status,403);
  assert.equal((await hit('lakeside','/saved',post(lake,csrf(bookmarkPage.html),{...bookmark,caseId:1}))).status,404);
  const saveReference=()=>hit('lakeside','/saved',post(lake,csrf(bookmarkPage.html),bookmark));
  assert.equal((await saveReference()).location,sharedPath);
  assert.equal((await saveReference()).status,303);
  const savedList=await hit('lakeside','/saved',lake);
  assert.equal(savedList.html.split(sharedPath).length-1,1);
  assert.doesNotMatch((await hit('lakeside','/saved',await login('lakeside','doctor2','doctor2-demo'))).html,new RegExp(sharedPath));
  console.log('PASS private saved cases, direct sign-in return, hospital filters and safe duplicate saves');
  assert.equal((await hit('lakeside','/references/cedar/1',lake)).status,404);
  assert.equal((await fetch(localUrl(8201)+'/references')).status,401);
  assert.equal((await fetch(localUrl(8201)+'/references',{headers:{authorization:'Bearer local-federation-cedar'}})).status,401);
  console.log('PASS signed-out fictional case browsing, with predictions, changes, and administration gated');
  const initialDashboard=await hit('coord','/',admin);
  assert.match(initialDashboard.html,/Recent fictional cases/);
  assert.ok(initialDashboard.html.includes(sharedPath));
  assert.doesNotMatch(initialDashboard.html,/Register a viewer/);
  assert.equal((await hit('coord','/register-viewer',post(admin,csrf(initialDashboard.html),{
    username:'reviewer',password:'viewer-test-password',
  }))).status,404);
  assert.equal((await hit('coord','/hospital-directory')).location,'/login');
  const cedarContact='/hospital-directory/cedar';
  const editContact=await hit('coord',cedarContact,admin);
  const contact={phone:'+91 80 5555 0100',email:'cedar@example.org',address:'10 Demo Road',
    locality:'Bengaluru',region:'Karnataka',postalCode:'560001',country:'India',
    website:'https://example.org/cedar',department:'Genetics',contactName:'Demo Administrator'};
  const contactToken=csrf(editContact.html);
  assert.equal((await hit('coord',cedarContact,post(admin,contactToken,{...contact,website:'javascript:alert(1)'}))).status,422);
  assert.equal((await hit('coord',cedarContact,post(admin,contactToken,contact))).location,cedarContact);
  assert.match((await hit('coord',cedarContact,admin)).html,/Demo Administrator/);
  assert.doesNotMatch((await hit('coord',sharedPath)).html,/cedar@example.org|Demo Administrator/);
  console.log('PASS hospital contact validation, administrator-only edits and private directory access');
  console.log('PASS dashboard case browsing and saved-case inference');
  console.log('PASS local peer reports, self-report and duplicate rejection, reviewer privacy');
  assert.match((await hit('lakeside','/records',lake)).html,/192 fictional training records/);
  console.log('PASS ambiguous evaluation, page and outcome independence, no evaluation writes, validated local save');
  const adminToken=csrf((await hit('coord','/',admin)).html);
  const adminRound=()=>hit('coord','/round',post(admin,adminToken));
  const baseCheckpoint=await fetch(localUrl(8200)+'/model',{headers:{authorization:'Bearer local-federation-cedar'}}).then(r=>r.json());
  const localUpdates=await Promise.all(['cedar','lakeside','sunrise'].map(async (hospital,i)=>{
    const response=await fetch(localUrl(8201+i)+'/train',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer local-federation-'+hospital},
      body:JSON.stringify({round:'b'.repeat(64),base:baseCheckpoint})});
    assert.equal(response.status,200);
    const update=await response.json();
    assert.deepEqual(Object.keys(update).sort(),['count','id','round','version','weights']);
    assert.ok(validWeights(update.weights));
    assert.notDeepEqual(update.weights,baseCheckpoint.weights);
    return update;
  }));
  assert.notDeepEqual(localUpdates[0].weights,localUpdates[1].weights);
  assert.equal((await adminRound()).status,303);
  const aggregatedCheckpoint=await fetch(localUrl(8200)+'/model',{headers:{authorization:'Bearer local-federation-cedar'}}).then(r=>r.json());
  assert.deepEqual(aggregatedCheckpoint.weights,fedAvg(localUpdates));
  const about=await hit('cedar','/about');
  assert.equal(about.status,200);
  assert.match(about.html,/public case library is a separate/);
  assert.match(about.html,/differential privacy and secure aggregation are not implemented/);
  for (let disease=0;disease<3;disease++) {
    const sample={age:'8',...Object.fromEntries(Object.keys(fields).map(key=>[key,diseases[disease].keys.includes(key)?'present':'absent']))};
    const result=await hit('cedar','/evaluate',post(cedar1,neutralToken,sample));
    assert.equal(result.status,200);
    assert.ok(result.html.includes('Simulated match: '+labels[disease]+' · Model v1'));
    assert.match(result.html,/Not a medical diagnosis or validated risk estimate/);
    assert.equal((result.html.match(/<meter /g)||[]).length,4);
  }
  console.log('PASS poster objectives: local weight-only updates, exact FedAvg, three disease predictions, score bars and disclaimers');
  assert.match((await hit('coord','/',admin)).html,/Round 1 completed with 3 hospitals and 577 fictional records/);
  const modelResponse = await hit('cedar',formPaths[0],post(cedar1,token,{...fictional,action:'evaluate'}));
  assert.match(modelResponse.html,/Model v1/);
  console.log('PASS full FedAvg round and hospital refresh to model v1');
  await stop('sunrise');
  assert.match((await hit('lakeside','/references',lake)).html,/Hospital temporarily unavailable/);
  assert.equal((await hit('lakeside','/references/sunrise/1',lake)).status,503);
  const rounds=await Promise.all([adminRound(),adminRound()]);
  assert.ok(rounds.every(r=>r.status===303));
  let dashboard=(await hit('coord','/',admin)).html;
  assert.match(dashboard,/<tr><td>2<\/td><td>[^<]+<\/td><td>2 \/ 3<\/td><td>337<\/td>/);
  assert.doesNotMatch(dashboard,/<tr><td>3<\/td>/);
  await stop('lakeside');
  await adminRound();
  dashboard=(await hit('coord','/',admin)).html;
  assert.match(dashboard,/Round skipped/);
  assert.doesNotMatch(dashboard,/<tr><td>3<\/td>/);
  const global=await fetch(localUrl(8200)+'/model',{headers:{authorization:'Bearer local-federation-cedar'}}).then(r=>r.json());
  assert.equal(global.version,2);
  const refresh = await hit('cedar',formPaths[0],post(cedar1,token,{...fictional,action:'evaluate'}));
  assert.match(refresh.html,/Model v2/);
  const stale=await fetch(localUrl(8201)+'/train',{method:'POST',headers:{
    'content-type':'application/json',authorization:'Bearer local-federation-cedar'},
    body:JSON.stringify({round:'a'.repeat(64),base:{...global,version:1}})});
  assert.equal(stale.status,409);
  console.log('PASS concurrent triggers produce one round; two-site quorum, one-site skip and stale request rejection');
  await stop('coord');
  const fallback = await hit('cedar',formPaths[0],post(cedar1,token,{...fictional,action:'evaluate'}));
  assert.match(fallback.html,/Model v2 \(cached\)/);
  await stop('cedar');
  await Promise.all(Object.keys(ports).map(start));
  assert.equal((await hit('cedar','/records',cedar2)).status,303);
  const after=await login('cedar','doctor2','doctor2-demo');
  assert.match((await hit('cedar','/records',after)).html,/145 fictional training records/);
  const adminAfter=await login('coord','admin','admin-demo');
  assert.match((await hit('coord',cedarContact,adminAfter)).html,/cedar@example.org/);
  assert.match((await hit('coord','/',adminAfter)).html,/<tr><td>2<\/td><td>[^<]+<\/td><td>2 \/ 3<\/td><td>337<\/td>/);
  console.log('PASS cached inference during coordinator outage; local case and global checkpoint survive restart');
  const owned=await login('cedar','doctor1','doctor1-demo');
  const ownerPage=await hit('cedar','/records',owned);
  assert.match((await hit('cedar','/profile',owned)).html,/Cedar Demo Doctor/);
  assert.match(ownerPage.html,/Flagged for review/);
  const deletePath=ownerPage.html.match(/action="(\/records\/\d+\/delete)"/)[1];
  const ownerToken=csrf(ownerPage.html);
  const otherPage=await hit('cedar','/records',after);
  assert.doesNotMatch(otherPage.html,/Confirm delete/);
  assert.equal((await hit('cedar',deletePath,post(after,csrf((await hit('cedar','/profile',after)).html)))).status,404);
  assert.equal((await hit('cedar',deletePath,post(owned,'bad'))).status,403);
  assert.equal((await hit('lakeside',deletePath,post(owned,ownerToken))).status,401);
  assert.equal((await hit('cedar','/records/1/delete',post(owned,ownerToken))).status,404);
  assert.equal((await hit('cedar',deletePath,post(owned,ownerToken))).status,303);
  assert.equal((await hit('cedar',referencePath,after)).status,404);
  const lakeAfter=await login('lakeside','doctor1','doctor1-demo');
  assert.equal((await hit('lakeside',sharedPath,lakeAfter)).status,404);
  const staleBookmark=await hit('lakeside','/saved',lakeAfter);
  assert.match(staleBookmark.html,/This case is no longer available/);
  assert.equal((await hit('lakeside','/saved',post(lakeAfter,csrf(staleBookmark.html),{...bookmark,action:'remove',returnTo:'list'}))).location,'/saved');
  assert.match((await hit('lakeside','/saved',lakeAfter)).html,/No saved cases yet/);
  assert.equal((await hit('lakeside',sharedPath)).status,404);
  assert.equal((await hit('cedar',deletePath,post(owned,ownerToken))).status,404);
  const deletedPage=await hit('cedar','/records',owned);
  assert.match(deletedPage.html,/deleted from the active training set/);
  assert.match(deletedPage.html,/144 fictional training records/);
  assert.doesNotMatch(deletedPage.html,/Confirm delete/);
  const coordinatorPage=await hit('coord','/',adminAfter);
  assert.equal((await hit('coord','/round',post(adminAfter,csrf(coordinatorPage.html)))).status,303);
  assert.match((await hit('coord','/',adminAfter)).html,/Round 3 completed with 3 hospitals and 576 fictional records/);
  console.log('PASS only the saving doctor can delete a case, and future training excludes it');
  const finalDashboard=await hit('coord','/',adminAfter);
  assert.equal((await hit('coord','/register-hospital',post(adminAfter,csrf(finalDashboard.html),{
    name:'Valley Demo Hospital',password:'valley-test-password',phone:'+1 555 010 3232',
  }))).status,303);
  assert.match((await hit('coord','/',adminAfter)).html,/Valley Demo Hospital registered/);
  assert.match((await hit('coord','/hospital-directory/hospital1',adminAfter)).html,/\+1 555 010 3232/);
  ports.hospital1=8301;
  await start('hospital1');
  const valley=await login('hospital1','doctor1','valley-test-password');
  const valleyForm=await hit('hospital1',formPaths[0],valley);
  assert.equal((await hit('hospital1',formPaths[0],post(valley,csrf(valleyForm.html),{...fictional,action:'save',outcome:'0'}))).status,303);
  const enrolled=await hit('coord','/',adminAfter);
  assert.match(enrolled.html,/Valley Demo Hospital/);
  assert.match(enrolled.html,/href="\/references\/hospital1\/1"/);
  assert.equal((await hit('coord','/round',post(adminAfter,csrf(enrolled.html)))).status,303);
  assert.match((await hit('coord','/',adminAfter)).html,/Round 4 completed with 4 hospitals and 577 fictional records/);
  console.log('PASS hospital registration, independent login and case storage, shared references, four-hospital training');
  for (let i=0;i<12;i++) {
    assert.equal((await hit('hospital1',formPaths[0],post(valley,csrf(valleyForm.html),{...fictional,action:'save',outcome:'0'}))).status,303);
  }
  const newest=await hit('coord','/references?hospital=hospital1&sort=newest');
  assert.match(newest.html,/Page 1 of 2/);
  assert.ok(newest.html.includes('/references/hospital1/13"'));
  assert.ok(!newest.html.includes('/references/hospital1/1"'));
  const second=await hit('coord','/references?hospital=hospital1&sort=newest&page=2');
  assert.match(second.html,/Page 2 of 2/);
  assert.ok(second.html.includes('/references/hospital1/1"'));
  const oldest=await hit('coord','/references?hospital=hospital1&sort=oldest');
  assert.ok(oldest.html.includes('/references/hospital1/1"'));
  assert.ok(!oldest.html.includes('/references/hospital1/13"'));
  console.log('PASS catalog sorting and pagination preserve the hospital filter');
  const credentials={password:'HospDemo',confirmPassword:'HospDemo'};
  const hospitalDraft={...contact,...credentials,name:'Hilltop Demo Hospital'};
  const registration=await hit('coord','/register');
  assert.match(registration.html,/Register a hospital/);
  assert.match(registration.html,/name="phone"[^>]*required/);
  assert.match(registration.html,/href="\/login">Already registered\? Sign in/);
  const cedarRedirect=await hit('cedar','/register');
  assert.equal(cedarRedirect.location,localUrl(8100)+'/register');
  assert.equal((await hit('coord','/register',{fields:hospitalDraft})).status,403);
  const submitRequest=(page,draft)=>hit('coord','/register',{cookies:page.cookies,fields:{...draft,csrf:csrf(page.html)}});
  const incomplete=await submitRequest(registration,{...hospitalDraft,phone:''});
  assert.equal(incomplete.status,422);
  assert.match(incomplete.html,/Enter hospital phone/);
  assert.match(incomplete.html,/Hilltop Demo Hospital/);
  assert.ok(!incomplete.html.includes(credentials.password));
  const confirmation=await submitRequest(incomplete,hospitalDraft);
  assert.equal(confirmation.status,201);
  assert.match(confirmation.html,/Registration submitted/);
  const pendingDashboard=await hit('coord','/',adminAfter);
  assert.match(pendingDashboard.html,/Hospitals awaiting approval \(1\)/);
  assert.match(pendingDashboard.html,/Hilltop Demo Hospital/);
  assert.match(pendingDashboard.html,/Accept &amp; activate/);
  const pendingPicker=await hit('coord','/doctor-login');
  assert.match(pendingPicker.html,/Only approved hospitals appear below/);
  assert.doesNotMatch(pendingPicker.html,/<h2>Hilltop Demo Hospital<\/h2>/);
  const duplicate=await submitRequest(await hit('coord','/register'),hospitalDraft);
  assert.equal(duplicate.status,409);
  assert.equal((await hit('coord','/hospital-directory/hospital2',adminAfter)).status,404);
  assert.equal((await hit('coord','/hospital-requests')).location,'/login');
  const queue=await hit('coord','/hospital-requests',adminAfter);
  assert.match(queue.html,/Hilltop Demo Hospital/);
  assert.ok(!queue.html.includes(credentials.password));
  const requestId=queue.html.match(/name="requestId" value="(\d+)"/)[1];
  assert.equal((await hit('coord','/hospital-requests',post(adminAfter,csrf(queue.html),{requestId,action:'approve'}))).location,'/hospital-requests');
  const approved=await hit('coord','/hospital-requests',adminAfter);
  assert.match(approved.html,/No pending requests/);
  assert.match((await hit('coord','/doctor-login')).html,/<h2>Hilltop Demo Hospital<\/h2>/);
  assert.match((await hit('coord','/',adminAfter)).html,/Hilltop Demo Hospital/);
  assert.doesNotMatch((await hit('coord','/',adminAfter)).html,/Hospitals awaiting approval/);
  assert.match((await hit('coord','/hospital-directory/hospital2',adminAfter)).html,/Hilltop Demo Hospital/);
  ports.hospital2=8302;
  await start('hospital2');
  const hilltop=await login('hospital2','doctor1',credentials.password);
  assert.match((await hit('hospital2','/profile',hilltop)).html,/Hilltop Demo Hospital/);
  console.log('PASS separate public registration, required contacts, private approval, and approved hospital sign-in');
  const doctorChoice=await hit('coord','/register-doctor');
  assert.match(doctorChoice.html,/href="\/register\?as=doctor">My hospital isn’t listed/);
  assert.ok((await hit('coord','/doctor-login')).html.includes(localUrl(8101)+'/login'));
  assert.equal((await hit('cedar','/doctor-login')).location,localUrl(8100)+'/doctor-login');
  assert.ok(doctorChoice.html.includes(localUrl(8101)+'/register-doctor'));
  assert.ok(doctorChoice.html.includes(localUrl(8302)+'/register-doctor'));
  const signup=await hit('cedar','/register-doctor');
  assert.match(signup.html,/Submit doctor registration/);
  const doctorDraft={name:'Sample New Doctor',email:'newdoctor@example.org',department:'Genetics',username:'newdoctor',
    password:'DocDemoX',confirmPassword:'DocDemoX'};
  const submitDoctor=(page,draft)=>hit('cedar','/register-doctor',{cookies:page.cookies,fields:{...draft,csrf:csrf(page.html)}});
  const invalidDoctor=await submitDoctor(signup,{...doctorDraft,confirmPassword:'different'});
  assert.equal(invalidDoctor.status,422);
  assert.ok(!invalidDoctor.html.includes(doctorDraft.password));
  const shortDoctor=await submitDoctor(invalidDoctor,{...doctorDraft,password:'DocDemo',confirmPassword:'DocDemo'});
  assert.equal(shortDoctor.status,422);
  assert.match(shortDoctor.html,/8–200 characters/);
  const pendingDoctor=await submitDoctor(shortDoctor,doctorDraft);
  assert.equal(pendingDoctor.status,201);
  assert.equal((await submitDoctor(await hit('cedar','/register-doctor'),doctorDraft)).status,409);
  await assert.rejects(login('cedar',doctorDraft.username,doctorDraft.password));
  assert.equal((await hit('cedar','/doctor-requests',after)).status,403);
  assert.doesNotMatch((await hit('lakeside','/doctor-requests',lakeAfter)).html,/newdoctor@example\.org/);
  const doctorQueue=await hit('cedar','/doctor-requests',owned);
  assert.match(doctorQueue.html,/newdoctor@example\.org/);
  assert.ok(!doctorQueue.html.includes(doctorDraft.password));
  const doctorRequestId=doctorQueue.html.match(/name="requestId" value="(\d+)"/)[1];
  assert.equal((await hit('cedar','/doctor-requests',post(owned,csrf(doctorQueue.html),{requestId:doctorRequestId,action:'approve'}))).status,303);
  const newDoctor=await login('cedar','  NEWDOCTOR  ',doctorDraft.password);
  await assert.rejects(login('lakeside',doctorDraft.username,doctorDraft.password));
  const newProfile=await hit('cedar','/profile',newDoctor);
  assert.match(newProfile.html,/Sample New Doctor/);
  assert.match(newProfile.html,/newdoctor@example\.org/);
  const newForm=await hit('cedar',formPaths[0],newDoctor);
  assert.match((await hit('cedar',formPaths[0],post(newDoctor,csrf(newForm.html),{...fictional,action:'evaluate'}))).html,/Simulated match: Cystic fibrosis/);
  console.log('PASS hospital-scoped doctor registration, approval, profile and prediction');
  const jointForm=await hit('coord','/register?as=doctor');
  assert.match(jointForm.html,/Your doctor details/);
  assert.match(jointForm.html,/name="doctorEmail"[^>]*required/);
  const jointDraft={...contact,as:'doctor',name:'Meadow Demo Hospital',doctorName:'Example Founding Doctor',
    doctorEmail:'founder@example.org',doctorDepartment:'Rare disease research',password:'MeadowAA',confirmPassword:'MeadowAA'};
  const invalidJoint=await submitRequest(jointForm,{...jointDraft,doctorEmail:'invalid'});
  assert.equal(invalidJoint.status,422);
  assert.match(invalidJoint.html,/Enter a valid work email address/);
  assert.match(invalidJoint.html,/name="as" value="doctor"/);
  const jointConfirmation=await submitRequest(invalidJoint,jointDraft);
  assert.equal(jointConfirmation.status,201);
  assert.match(jointConfirmation.html,/review your doctor and hospital details together/);
  assert.match(jointConfirmation.html,/href="\/doctor-login">Find your hospital sign-in/);
  const jointQueue=await hit('coord','/hospital-requests',adminAfter);
  assert.match(jointQueue.html,/founder@example\.org/);
  assert.ok(!jointQueue.html.includes(jointDraft.password));
  assert.doesNotMatch((await hit('coord','/references')).html,/founder@example\.org/);
  const jointId=jointQueue.html.match(/name="requestId" value="(\d+)"/)[1];
  assert.equal((await hit('coord','/hospital-requests',post(adminAfter,csrf(jointQueue.html),{requestId:jointId,action:'approve'}))).status,303);
  ports.hospital3=8303;
  await start('hospital3');
  const founder=await login('hospital3','doctor1',jointDraft.password);
  const founderProfile=await hit('hospital3','/profile',founder);
  assert.match(founderProfile.html,/Example Founding Doctor/);
  assert.match(founderProfile.html,/founder@example\.org/);
  assert.match(founderProfile.html,/Rare disease research/);
  console.log('PASS combined registration for an unlisted hospital and initial doctor profile');
  ports.independent=8104;
  await start('independent');
  assert.ok((await hit('coord','/register-doctor')).html.includes(localUrl(8104)+'/register-doctor'));
  assert.ok((await hit('coord','/doctor-login')).html.includes(localUrl(8104)+'/login'));
  async function registerIndependent(username,name) {
    const registration=await hit('independent','/register-doctor');
    assert.match(registration.html,/Register as an independent doctor/);
    const password='SoloDoc8';
    const result=await hit('independent','/register-doctor',{cookies:registration.cookies,fields:{
      csrf:csrf(registration.html),name,username,email:username+'@example.org',password,confirmPassword:password,
    }});
    assert.equal(result.status,201);
    assert.match(result.html,/Your account is ready/);
    return login('independent',username,password);
  }
  const solo=await registerIndependent('solodoc','Example Independent Doctor');
  const otherSolo=await registerIndependent('otherdoc','Another Independent Doctor');
  await assert.rejects(login('cedar','solodoc','SoloDoc8'));
  assert.equal((await hit('independent',formPaths[0])).location,'/login');
  const soloForm=await hit('independent',formPaths[0],solo);
  assert.match((await hit('independent',formPaths[0],post(solo,csrf(soloForm.html),{...fictional,action:'evaluate'}))).html,
    /Simulated match: Cystic fibrosis · Model v4/);
  const soloNeutral=await hit('independent','/evaluate',solo);
  assert.match((await hit('independent','/evaluate',post(solo,csrf(soloNeutral.html),fictional))).html,
    /Simulated match: Cystic fibrosis · Model v4/);
  assert.match((await hit('independent','/records',solo)).html,/0 private fictional cases/);
  assert.equal((await hit('independent',formPaths[0],post(solo,csrf(soloForm.html),{...fictional,action:'save',outcome:'0'}))).status,303);
  assert.match((await hit('independent','/records',solo)).html,/1 private fictional cases/);
  assert.match((await hit('independent','/records',otherSolo)).html,/0 private fictional cases/);
  assert.equal((await hit('independent','/records/1',otherSolo)).status,404);
  assert.equal((await hit('coord','/references/independent/1')).status,404);
  const independentDashboard=await hit('coord','/',adminAfter);
  assert.doesNotMatch(independentDashboard.html,/Independent Doctor Workspace/);
  assert.equal((await fetch(localUrl(8200)+'/status',{headers:{authorization:'Bearer local-independent-model'}})).status,401);
  console.log('PASS independent signup, latest-model prediction, private case storage and exclusion from federation');

  // Private patient details & similar-symptom treating doctor details
  const cedarDoc1 = await login('cedar', 'doctor1', 'doctor1-demo');
  const cedarDoc2 = await login('cedar', 'doctor2', 'doctor2-demo');
  const lakeDoc1 = await login('lakeside', 'doctor1', 'doctor1-demo');
  const cedarFormPage = await hit('cedar', formPaths[0], cedarDoc1);
  const privateCase = {
    ...fictional,
    patient_name: 'Private Fictional Patient',
    patient_contact: '+91 98765 43210',
    outcome: '0',
    action: 'save',
  };
  assert.equal((await hit('cedar', formPaths[0], post(cedarDoc1, csrf(cedarFormPage.html), privateCase))).status, 303);
  const ownerRecords = await hit('cedar', '/records', cedarDoc1);
  assert.match(ownerRecords.html, /Private Fictional Patient/);
  assert.match(ownerRecords.html, /\+91 98765 43210/);
  const ownerCaseId = ownerRecords.html.match(/href="\/records\/(\d+)"/)?.[1];
  assert.ok(ownerCaseId);
  const ownerCaseView = await hit('cedar', '/records/' + ownerCaseId, cedarDoc1);
  assert.match(ownerCaseView.html, /Private Fictional Patient/);
  assert.match(ownerCaseView.html, /\+91 98765 43210/);

  const colleagueRecords = await hit('cedar', '/records', cedarDoc2);
  assert.doesNotMatch(colleagueRecords.html, /Private Fictional Patient|98765 43210/);
  const colleagueCaseView = await hit('cedar', '/records/' + ownerCaseId, cedarDoc2);
  assert.doesNotMatch(colleagueCaseView.html, /Private Fictional Patient|98765 43210/);
  const publicRefView = await hit('coord', '/references/cedar/' + ownerCaseId);
  assert.doesNotMatch(publicRefView.html, /Private Fictional Patient|98765 43210/);

  const lakeEvalPage = await hit('lakeside', '/evaluate', lakeDoc1);
  const lakeEvalResult = await hit('lakeside', '/evaluate', post(lakeDoc1, csrf(lakeEvalPage.html), {
    age: '5', cough: 'present', growth: 'present', chloride: 'unknown',
    weakness: 'unknown', gowers: 'unknown', ck: 'unknown', pain: 'unknown', anemia: 'unknown', swelling: 'unknown',
  }));
  assert.match(lakeEvalResult.html, /Doctors who treated similar symptoms/);
  assert.match(lakeEvalResult.html, /Cedar Demo Doctor|Cedar Grove Hospital/);
  assert.doesNotMatch(lakeEvalResult.html, /Private Fictional Patient|98765 43210/);
  console.log('PASS private patient details restricted to uploading doctor and similar-symptom treating doctor details shown');

  // Role-based login selector (Admin / Doctor only; Viewer removed) & public reference disclaimer
  const coordHome = await hit('coord', '/');
  assert.match(coordHome.html, /\/login\?role=admin/);
  assert.match(coordHome.html, /\/login\?role=doctor/);
  assert.doesNotMatch(coordHome.html, /\/login\?role=viewer/);
  assert.match(coordHome.html, /Reference disclaimer:/);
  assert.match(coordHome.html, /must consult a qualified doctor|Always consult a qualified doctor/);
  const coordLogin = await hit('coord', '/login');
  assert.match(coordLogin.html, /Choose how to sign in/);
  assert.match(coordLogin.html, /role-hidden/);
  assert.doesNotMatch(coordLogin.html, /\/login\?role=viewer/);
  const doctorChoiceLogin = await hit('coord', '/login?role=doctor');
  assert.match(doctorChoiceLogin.html, /Choose hospital to sign in/);
  assert.doesNotMatch(doctorChoiceLogin.html, /\/login\?role=viewer/);
  const adminChoiceLogin = await hit('coord', '/login?role=admin');
  assert.match(adminChoiceLogin.html, /Administrator sign in/);
  assert.doesNotMatch(adminChoiceLogin.html, /\/login\?role=viewer/);
  const hospitalLogin = await hit('cedar', '/login');
  assert.match(hospitalLogin.html, /Doctor sign in/);
  assert.doesNotMatch(hospitalLogin.html, /\/login\?role=viewer|role-hidden/);
  console.log('PASS viewer removed, public read-only case browsing with disclaimer, and Admin/Doctor login selector');

  // Hospital admin adds and deletes doctors; Coordinator admin removes a hospital
  const managePage = await hit('cedar', '/doctor-requests', cedarDoc1);
  assert.match(managePage.html, /Add a doctor/);
  assert.equal((await hit('cedar', '/doctor-requests', post(cedarDoc1, csrf(managePage.html), {
    action: 'add',
    username: 'dr_added',
    display_name: 'Dr. Added Demo',
    email: 'added@example.test',
    department: 'Pediatrics',
    password: 'AddedDoctor8',
  }))).status, 303);
  const addedLogin = await login('cedar', 'dr_added', 'AddedDoctor8');
  assert.match((await hit('cedar', '/profile', addedLogin)).html, /Dr\. Added Demo/);
  const manageAfterAdd = await hit('cedar', '/doctor-requests', cedarDoc1);
  assert.match(manageAfterAdd.html, /dr_added/);
  assert.equal((await hit('cedar', '/doctor-requests', post(cedarDoc1, csrf(manageAfterAdd.html), {
    action: 'delete',
    username: 'doctor1',
  }))).status, 403);
  assert.equal((await hit('cedar', '/doctor-requests', post(cedarDoc1, csrf(manageAfterAdd.html), {
    action: 'delete',
    username: 'dr_added',
  }))).status, 303);
  await assert.rejects(login('cedar', 'dr_added', 'AddedDoctor8'));

  const coordDash = await hit('coord', '/', adminAfter);
  assert.match(coordDash.html, /action="\/remove-hospital"/);
  assert.equal((await hit('coord', '/remove-hospital', {fields: {hospitalId: 'hospital3'}})).status, 401);
  assert.equal((await hit('coord', '/remove-hospital', post(adminAfter, csrf(coordDash.html), {
    hospitalId: 'hospital3',
  }))).status, 303);
  const coordDirAfter = await hit('coord', '/hospital-directory', adminAfter);
  assert.doesNotMatch(coordDirAfter.html, /\/hospital-directory\/hospital3/);
  const cedarDirPage = await hit('coord', '/hospital-directory/cedar', adminAfter);
  assert.match(cedarDirPage.html, /action="\/remove-hospital"/);
  assert.equal((await hit('coord', '/remove-hospital', post(adminAfter, csrf(cedarDirPage.html), {
    hospitalId: 'sunrise',
  }))).status, 303);
  const dashRemoved = await hit('coord', '/', adminAfter);
  assert.match(dashRemoved.html, /action="\/restore-hospital"/);
  assert.equal((await hit('coord', '/restore-hospital', post(adminAfter, csrf(dashRemoved.html), {
    hospitalId: 'sunrise',
  }))).status, 303);
  assert.doesNotMatch((await hit('coord', '/', adminAfter)).html, /action="\/restore-hospital"/);
  console.log('PASS coordinator admin can add/approve/remove/restore hospitals and hospital admin can add/delete doctors');
} finally {
  await Promise.all([...processes.keys()].map(stop));
  await rm(data,{recursive:true,force:true,maxRetries:4,retryDelay:150});
}

