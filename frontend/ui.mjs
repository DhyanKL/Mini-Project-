import { diseases, fields, labels, labs } from '../backend/model.mjs';

export const esc = value => String(value ?? '').replace(/[&<>"']/g, c =>
  ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const csrf = token => '<input type="hidden" name="csrf" value="'+esc(token)+'">';
const summaries = ['Respiratory and growth findings', 'Muscle strength and movement findings', 'Pain, swelling and anemia findings'];
const glyphs = ['≈','↗','◈'];

export function page(site, title, content, session, current, search='') {
  return '<!doctype html><html lang="en" data-theme="'+site.color+'"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>'+esc(title)+' · RareLink</title><link rel="stylesheet" href="/style.css"></head><body>'+
    '<header class="site-header"><div class="shell top"><a class="brand" href="/"><b class="mark" aria-hidden="true">✚</b> RareLink</a>'+
    '<form class="header-search" method="get" action="/references" role="search"><input type="search" name="q" maxlength="100" aria-label="Search case references" placeholder="Search by condition, hospital, or case number" value="'+esc(search)+'"><button>Search</button></form>'+
    (session ? '<a class="account-link" '+(current==='profile'?'aria-current="page" ':'')+'href="/profile"><span>Signed in as '+esc(session.username)+'</span><strong>Profile</strong></a>' :
      '<div class="auth-links"><a class="account-link" href="/login"><strong>Sign in</strong></a>'+
      '<a class="register-link" href="/register-doctor">Register doctor</a><a class="register-link" href="'+esc(site.registrationUrl)+'">Register hospital</a></div>')+
    '</div><div class="portal-bar"><div class="shell portal-row"><span class="site">'+esc(site.name)+'</span><nav aria-label="Main">'+
    '<a '+(current==='references'?'aria-current="page" ':'')+'href="/references">Case references</a>'+
    (session ? '<a '+(current==='saved'?'aria-current="page" ':'')+'href="/saved">Saved cases</a>'+
      (site.id === 'coord' ? '<a href="/">Dashboard</a><a '+(current==='directory'?'aria-current="page" ':'')+'href="/hospital-directory">Hospital directory</a>' : '<a '+(current==='new'?'aria-current="page" ':'')+'href="/">New case</a><a '+(current==='evaluate'?'aria-current="page" ':'')+'href="/evaluate">Evaluate symptoms</a><a '+(current==='records'?'aria-current="page" ':'')+'href="/records">Local cases</a>'+
        (!site.independent && session.username==='doctor1'?'<a '+(current==='doctor-requests'?'aria-current="page" ':'')+'href="/doctor-requests">Manage doctors</a>':''))+
      '' : '')+
    '<a '+(current==='options'?'aria-current="page" ':'')+'href="/options">All options</a><a href="/about">About the model</a></nav></div></div></header><main class="shell">'+content+'</main><footer class="shell">RareLink · Federated learning academic demonstration <span>Fictional data only · Not a medical diagnosis</span></footer></body></html>';
}

export function allOptions(site,session) {
  const doctor=session?.role==='doctor';
  const coordinator=site.id==='coord';
  const admin=coordinator && session?.role==='admin';
  const link=(url,title,description)=>'<li><a href="'+esc(url)+'">'+esc(title)+'</a><p>'+esc(description)+'</p></li>';
  const section=(title,items)=>'<section class="panel section"><h2>'+title+'</h2><ul class="option-list">'+items+'</ul></section>';
  const browse=section('Browse and learn',
    link('/references','Case library','Read fictional cases across hospitals without signing in. Search, filter by hospital or outcome, sort and browse pages.')+
    link('/about','About the model','Learn how federated learning, model scores and privacy work.'));
  const accounts=section('Accounts and registration',
    link(site.doctorLoginUrl,'Doctor sign in / choose hospital','Choose the portal where your doctor account is registered.')+
    link('/register-doctor','Register as a doctor','Register with a listed hospital or choose My hospital is not listed.')+
    link(site.independentUrl,'Register without a registered hospital','Create an independent doctor account without waiting for hospital registration.')+
    link(site.registrationUrl,'Register a hospital','Submit hospital contact details and a registration request.')+
    (!session?link('/login',coordinator?'Coordinator sign in':'Sign in to this hospital','Use your existing account. Registration passwords require at least 8 characters.'):
      link('/profile','My profile','View your account details and change your display name.')+link('/saved','Saved cases','Return to reference cases saved to your personal list.')));
  const clinical=section('Doctor case tools',doctor?
    link('/','Add a case','Choose a condition, enter fictional findings and save a labeled case.')+
    link('/evaluate','Predict disease / Evaluate symptoms','Enter findings and view ranked model scores, score bars and the model version.')+
    link('/records','View, delete or report cases',site.independent?'Open your private cases. You can delete your own saved cases.':'Open a case to evaluate it, delete your own case, or report another doctor’s case at this hospital.')+
    link('/references','Save a reference to my list','Open a shared fictional case and select Save to my list.')+
    (!site.independent && session.username==='doctor1'?link('/doctor-requests','Review doctor requests','Approve pending doctor registrations for this hospital.'):''):
    link(site.doctorLoginUrl,'Sign in as a doctor to use case tools','Adding cases, disease predictions, deleting your cases and reporting colleagues’ local cases require a doctor account.'));
  const management=coordinator && session ? section('Coordinator tools',
    link('/','Coordinator dashboard','View hospitals, recent fictional cases, model metrics and round history.')+
    link('/hospital-directory','Hospital directory and contacts','View hospital details.'+(admin?' Open a hospital to edit its contacts.':''))+
    (admin?link('/#dashboard-registration','Register hospitals','Add or remove participating hospitals from the dashboard.')+
    link('/hospital-requests','Review hospital requests','Review and approve pending hospital registrations.')+
    link('/#dashboard-model','Federated training and results','Use Run federated round on the dashboard and review the updated global model.'):'') ):
    section('Coordinator access',link(site.registrationUrl.replace(/\/register$/,'/login'),'Coordinator sign in','Administrators manage hospitals and federated training.'));
  return page(site,'All options','<section class="hero compact"><h1>All options</h1><p>Your RareLink features in one place. Options that change cases or run predictions require the appropriate account.</p></section><div class="dashboard-columns">'+browse+accounts+clinical+management+'</div>',session,'options');
}

export function aboutModel(site,session) {
  return page(site,'About the model','<section class="hero compact"><h1>About the federated model</h1><p>Educational prototype using fictional data. Not a medical diagnosis or validated risk estimate.</p></section>'+
    '<section class="panel section"><h2>How the six project objectives work</h2><ol>'+
    '<li><strong>Local training:</strong> each hospital trains a classifier from its own SQLite case store.</li>'+
    '<li><strong>Three hospital clients:</strong> Cedar Grove, Lakeside and Sunrise run independent services with distinct synthetic datasets. Registered hospitals can also participate.</li>'+
    '<li><strong>One global model:</strong> the coordinator combines local weights using sample-weighted federated averaging (FedAvg).</li>'+
    '<li><strong>Three target diseases:</strong> doctor inputs produce scores for cystic fibrosis, Duchenne muscular dystrophy and sickle cell disease, plus a none-of-these class. Uncertain findings return Inconclusive.</li>'+
    '<li><strong>Interactive predictions:</strong> sign in as a doctor, open Evaluate symptoms, enter age and findings, and select Predict disease (demo).</li>'+
    '<li><strong>Educational results:</strong> predictions include a disclaimer, model version, scores and cached-model status.</li></ol></section>'+
    '<section class="panel section"><h2>Training privacy and the case library</h2><p>The training endpoint returns model weights, sample count and round metadata, not case records. Inference runs inside the hospital service using the global checkpoint.</p>'+
    '<p>The public case library is a separate, intentional sharing feature for fictional examples. Saved hospital cases can be viewed across hospitals and without login. Do not enter real patient records. Independent doctor cases remain private and are excluded from federated training.</p>'+
    '<p>This is not a formal privacy guarantee: differential privacy and secure aggregation are not implemented. The coordinator can see individual hospital updates.</p></section>'+
    '<section class="panel section"><h2>Implementation and evaluation</h2><p>RareLink uses Node.js, SQLite and multiclass logistic regression with age, symptoms and optional lab findings. It preserves the functional project objectives, but does not use the poster’s Python, TensorFlow or Streamlit stack or demographic-only inputs.</p>'+
    '<p>The bundled checkpoint was trained over five FedAvg rounds on 576 synthetic records. New coordinator rounds use participating hospitals’ current labeled fictional cases. The dashboard reports precision, recall and F1 on 400 separately generated synthetic records; these are not clinical validation results.</p>'+
    '<p>All four class scores sum to 100% before rounding. They are model outputs, not calibrated disease probabilities. Predictions do not save cases or automatically train the model.</p></section>',session,'about');
}

export function login(site, token, error='',next='',roleChoice='') {
  const coord = site.id === 'coord';
  const effectiveRole = coord ? roleChoice : 'doctor';
  const nextQuery = next ? '&next='+encodeURIComponent(next) : '';
  const roleUrl = r => '/login?role='+r+nextQuery;
  const roleCard = (r, title, desc) => {
    const active = effectiveRole === r;
    return '<a class="role-card'+(active?' active':'')+'" href="'+esc(roleUrl(r))+'" aria-pressed="'+(active?'true':'false')+'">'+
      '<span class="role-check" aria-hidden="true">'+(active?'✓':'')+'</span>'+
      '<div><strong>'+esc(title)+'</strong><span>'+esc(desc)+'</span></div></a>';
  };
  const showDoctorHospitalPicker = coord && effectiveRole === 'doctor';
  const showForm = !coord || Boolean(error) || (effectiveRole !== '' && !showDoctorHospitalPicker);
  const heading = effectiveRole === 'admin' ? 'Administrator sign in'
    : effectiveRole === 'doctor' ? 'Doctor sign in'
    : 'Choose how to sign in';
  const formHtml = '<form class="'+(showForm?'':'role-hidden')+'" method="post" action="/login">'+csrf(token)+
    (next?'<input type="hidden" name="next" value="'+esc(next)+'">':'')+
    (effectiveRole?'<input type="hidden" name="role" value="'+esc(effectiveRole)+'">':'')+
    '<label>Username<input name="username" autocomplete="username" required maxlength="80"></label>'+
    '<label>Password<input type="password" name="password" autocomplete="current-password" required maxlength="200"></label>'+
    '<button class="primary">Sign in</button></form>';
  const doctorPickerHtml = showDoctorHospitalPicker
    ? '<div class="actions"><a class="add-case" href="'+esc(site.doctorLoginUrl)+'">Choose hospital to sign in →</a></div><p class="muted">Doctors sign in at their registered hospital or independent workspace.</p>'
    : '';
  const rolePicker = !coord
    ? '<p>Use your doctor account for this portal.</p>'
    : effectiveRole === ''
      ? '<p>Select your role to continue.</p><div class="role-choices" role="group" aria-label="Choose your role">'+
        roleCard('admin','Admin','Manage hospitals and federated training rounds.')+
        roleCard('doctor','Doctor','Add fictional cases, evaluate symptoms, and see doctors with similar cases.')+
        '</div>'
      : '<p><a href="/login'+(next?'?next='+encodeURIComponent(next):'')+'">← Change role</a></p>';
  return page(site,'Sign in','<div class="login-layout"><section class="login-intro"><span class="tag">RareLink academic demo</span><h1>'+esc(site.name)+'</h1><p>'+ (coord ?
    'Manage model rounds and participating hospitals, or sign in as a doctor.' :
    'Open a fictional case, explore simulated matches and contribute to local model training.')+'</p><div class="motif" aria-hidden="true"><i>+</i><i>+</i><i>+</i></div></section>'+
    '<section class="panel login"><h2>'+esc(heading)+'</h2>'+
    rolePicker+
    (error ? '<p class="notice error" role="alert">'+esc(error)+'</p>' : '')+
    doctorPickerHtml+
    formHtml+
    '</section></div>');
}

export const doctorProfileFields=[
  {key:'mobile',label:'Mobile number',type:'tel',max:35,autocomplete:'tel'},
  {key:'email',label:'Work email',type:'email',max:120,autocomplete:'email'},
  {key:'department',label:'Department',max:80},
  {key:'specialty',label:'Specialty',max:100},
  {key:'qualifications',label:'Qualifications',max:160},
  {key:'registrationNumber',label:'Medical registration number (self-reported)',max:80},
  {key:'bio',label:'Short introduction',max:400},
];

export function accountProfile(site,session,displayName,{saved=false,error='',details=null}={}) {
  const roles={admin:'Administrator',viewer:'Read-only viewer',doctor:'Doctor'};
  const title=displayName || session.username;
  const initial=[...title][0]?.toUpperCase() ?? '';
  return page(site,'My profile','<section class="hero compact"><h1>My profile</h1></section>'+
    (saved?'<div class="notice result" role="status">Profile updated.</div>':'')+
    (error?'<div class="notice error" role="alert">'+esc(error)+'</div>':'')+
    '<div class="dashboard-columns"><section class="panel section"><div class="profile-identity"><span class="profile-initial" aria-hidden="true">'+esc(initial)+'</span>'+
    '<div><h2>'+esc(title)+'</h2><p>'+esc(roles[session.role])+'</p></div></div>'+
    '<dl class="reference-findings"><dt>Username</dt><dd>'+esc(session.username)+'</dd><dt>Portal</dt><dd>'+esc(site.name)+'</dd>'+
    (session.role==='doctor'?doctorProfileFields.filter(field=>details?.[field.key]).map(field=>'<dt>'+esc(field.label)+'</dt><dd>'+esc(details[field.key])+'</dd>').join(''):'')+'</dl>'+
    '<form method="post" action="/logout">'+csrf(session.token)+'<button class="secondary">Sign out</button></form></section>'+
    '<section class="panel section"><h2>Edit profile</h2><form class="management-form" method="post">'+csrf(session.token)+
    '<label>Display name<input name="displayName" value="'+esc(displayName)+'" maxlength="60" autocomplete="nickname" aria-describedby="display-name-hint"></label>'+
    '<p id="display-name-hint">Leave blank to use your username.</p>'+
    (session.role==='doctor'?'<fieldset><legend>Optional doctor details</legend><p>Share only what you want to keep in your private profile. These details are not shown in the public case library. Clear a field to remove it.</p>'+
      doctorProfileFields.map(field=>'<label>'+esc(field.label)+'<input name="'+field.key+'" type="'+(field.type??'text')+'" maxlength="'+field.max+'" value="'+esc(details?.[field.key])+'"'+(field.autocomplete?' autocomplete="'+field.autocomplete+'"':'')+'></label>').join('')+'</fieldset>':'')+
    '<button class="primary">Save profile</button></form></section></div>',session,'profile');
}

export const hospitalFields=[
  {key:'phone',label:'Hospital phone',type:'tel',max:35,autocomplete:'tel',required:true},
  {key:'email',label:'Hospital email',type:'email',max:120,autocomplete:'email',required:true},
  {key:'address',label:'Street address',max:140,autocomplete:'address-line1',required:true},
  {key:'locality',label:'City or locality',max:80,autocomplete:'address-level2',required:true},
  {key:'region',label:'State or region',max:80,autocomplete:'address-level1'},
  {key:'postalCode',label:'Postal code',max:20,autocomplete:'postal-code'},
  {key:'country',label:'Country',max:80,autocomplete:'country-name',required:true},
  {key:'website',label:'Hospital website',type:'url',max:250,autocomplete:'url'},
  {key:'department',label:'Department or specialty',max:100,required:true},
  {key:'contactName',label:'Administrative contact name',max:80,adminOnly:true,required:true},
];

function contactInputs(details={},registration=false) {
  return '<div class="form-grid contact-fields">'+hospitalFields.map(field=>'<label>'+field.label+
    (registration && !field.required?' <span class="muted">(optional)</span>':'')+
    '<input name="'+field.key+'" type="'+(field.type ?? 'text')+'" maxlength="'+field.max+'" value="'+esc(details[field.key])+'"'+
    (field.autocomplete?' autocomplete="'+field.autocomplete+'"':'')+(registration && field.required?' required':'')+'></label>').join('')+'</div>';
}

export function hospitalRegistration(site,token,{name='',details={},doctor=null}={},error='',submitted=false) {
  const title=doctor?'Register as a doctor at a new hospital':'Register a hospital';
  const content=submitted ? '<section class="hero compact"><h1>Registration submitted</h1><p>'+
    (doctor?'A RareLink administrator will review your doctor and hospital details together. When the hospital portal is online, sign in there as doctor1.':
      'A RareLink administrator will review the hospital details before activating access.')+'</p></section>'+
    '<a class="add-case" href="/doctor-login">Find your hospital sign-in</a>' :
    '<section class="hero compact dashboard-hero"><div><h1>'+title+'</h1><p>'+
    (doctor?'Submit one request for your hospital and your doctor account.':'Submit your institution’s details for coordinator approval.')+
    '</p></div><a class="add-case" href="/login">Already registered? Sign in</a></section>'+
    (error?'<div class="notice error" role="alert">'+esc(error)+'</div>':'')+
    '<form class="panel section management-form contact-form hospital-registration" method="post" action="/register">'+csrf(token)+
    (doctor?'<input type="hidden" name="as" value="doctor"><fieldset><legend>Your doctor details</legend><div class="form-grid">'+
      '<label>Full name<input name="doctorName" required maxlength="60" autocomplete="name" value="'+esc(doctor.name)+'"></label>'+
      '<label>Work email<input type="email" name="doctorEmail" required maxlength="120" autocomplete="email" value="'+esc(doctor.email)+'"></label>'+
      '<label>Department <span class="muted">(optional)</span><input name="doctorDepartment" maxlength="100" value="'+esc(doctor.department)+'"></label></div></fieldset>':'')+
    '<fieldset><legend>Hospital details</legend><label>Hospital name<input name="name" value="'+esc(name)+'" required minlength="3" maxlength="80" autocomplete="organization"></label>'+
    contactInputs(details,true)+'</fieldset>'+
    (site.hosted?'':'<fieldset><legend>Initial doctor account</legend><p>The first account uses the username <strong>doctor1</strong>.</p><div class="form-grid">'+
      '<label>Password<input type="password" name="password" required minlength="8" maxlength="200" autocomplete="new-password"></label>'+
      '<label>Confirm password<input type="password" name="confirmPassword" required minlength="8" maxlength="200" autocomplete="new-password"></label></div></fieldset>')+
    '<button class="primary">Submit registration</button></form>';
  return page(site,title,content,null);
}

export function chooseDoctorHospital(site,session,hospitals,signingIn=false) {
  const title=signingIn?'Doctor sign-in':'Register as a doctor';
  const hint=signingIn?'Choose the hospital where your doctor account is registered. A newly approved hospital can accept sign-ins once its service has started.':
    'Choose the hospital where you’ll save cases and run predictions.';
  return page(site,title,'<section class="hero compact dashboard-hero"><div><h1>'+title+'</h1><p>'+hint+'</p></div>'+
    '<div class="actions"><a class="add-case" href="'+esc(site.independentUrl)+'">Register independently</a><a class="add-case" href="/register?as=doctor">My hospital isn’t listed</a></div></section>'+
    '<p class="notice">Only approved hospitals appear below. If you submitted a hospital request, the coordinator administrator must approve it under Hospital requests before doctors can sign in or register there.</p>'+
    (signingIn?'':'<p class="notice">You can register independently without a participating hospital. Your saved fictional cases stay private to your account.</p>')+
    '<div class="grid">'+hospitals.map(hospital=>'<a class="panel card directory-card" href="'+esc(hospital.url)+'"><h2>'+esc(hospital.name)+'</h2><strong>'+
    (signingIn?'Sign in here →':'Register here →')+'</strong></a>').join('')+'</div>',session);
}

export function doctorRegistration(site,token,draft={},error='',submitted=false) {
  const form=submitted?'<a class="add-case" href="/login">'+(site.independent?'Sign in to your workspace':'Back to sign in')+'</a>':
    '<form class="panel section management-form contact-form hospital-registration" method="post" action="/register-doctor">'+csrf(token)+
    '<fieldset><legend>Doctor details</legend><div class="form-grid">'+
    '<label>Full name<input name="name" required maxlength="60" autocomplete="name" value="'+esc(draft.name)+'"></label>'+
    '<label>Work email<input type="email" name="email" required maxlength="120" autocomplete="email" value="'+esc(draft.email)+'"></label>'+
    '<label>Department <span class="muted">(optional)</span><input name="department" maxlength="100" value="'+esc(draft.department)+'"></label></div></fieldset>'+
    '<fieldset><legend>Sign-in details</legend><div class="form-grid">'+
    '<label>Username<input name="username" required minlength="3" maxlength="30" autocomplete="username" value="'+esc(draft.username)+'"></label>'+
    '<label>Password<input type="password" name="password" required minlength="8" maxlength="200" autocomplete="new-password"></label>'+
    '<label>Confirm password<input type="password" name="confirmPassword" required minlength="8" maxlength="200" autocomplete="new-password"></label></div></fieldset>'+
    '<button class="primary">Submit doctor registration</button></form>';
  const title=site.independent?(submitted?'Your account is ready':'Register as an independent doctor'):(submitted?'Registration submitted':'Register as a doctor');
  const description=site.independent?(submitted?'Sign in with the username and password you just chose.':'Save fictional cases to your own workspace and run simulated predictions without registering a hospital.'):
    site.name+(submitted?' will review your request before you can sign in.':' reviews doctor registrations before granting access.');
  return page(site,'Doctor registration','<section class="hero compact dashboard-hero"><div><h1>'+title+'</h1><p>'+esc(description)+
    '</p></div>'+(submitted?'':'<a class="add-case" href="/login">Already registered? Sign in</a>')+'</section>'+
    (error?'<div class="notice error" role="alert">'+esc(error)+'</div>':'')+form+
    (submitted || site.independent?'':'<div class="actions"><a class="back" href="'+esc(site.independentUrl)+'">Register independently</a><a class="back" href="'+esc(site.registrationUrl)+'?as=doctor">My hospital isn’t listed</a></div>'),null);
}

export function doctorRequests(site,session,requests,notice,doctors=[]) {
  const addForm='<section class="panel section"><h2>Add a doctor</h2><p>Create a doctor account directly for '+esc(site.name)+'.</p>'+
    '<form class="management-form" method="post">'+csrf(session.token)+'<input type="hidden" name="action" value="add">'+
    '<div class="form-grid">'+
    '<label>Username<input name="username" required minlength="3" maxlength="30" autocomplete="off" placeholder="e.g. dr_asha"></label>'+
    '<label>Display name<input name="display_name" maxlength="60" placeholder="e.g. Dr. Asha"></label>'+
    '<label>Work email<input name="email" type="email" maxlength="120"></label>'+
    '<label>Department<input name="department" maxlength="80"></label>'+
    '<label>Initial password<input name="password" type="password" required minlength="8" maxlength="200" autocomplete="new-password"></label>'+
    '</div><button class="primary">Add doctor</button></form></section>';
  const doctorRows=doctors.map(d=>{
    const removeAction=d.username==='doctor1'
      ? '<span class="pill online">Hospital admin</span>'
      : '<details class="delete-case"><summary aria-label="Delete doctor '+esc(d.username)+'">Delete</summary><form method="post">'+csrf(session.token)+
        '<input type="hidden" name="action" value="delete"><input type="hidden" name="username" value="'+esc(d.username)+'">'+
        '<p>Remove doctor '+esc(d.username)+'?</p><button class="secondary">Confirm delete</button></form></details>';
    return '<tr><td><strong>'+esc(d.display_name)+'</strong><br><span class="muted">'+esc(d.username)+'</span></td>'+
      '<td>'+esc(d.department || '—')+'</td><td>'+esc(d.email || '—')+'</td><td>'+removeAction+'</td></tr>';
  }).join('');
  const doctorList='<section class="panel section"><h2>Hospital doctors</h2>'+
    (doctors.length ? '<div class="table-scroll"><table><thead><tr><th scope="col">Doctor</th><th scope="col">Department</th><th scope="col">Email</th><th scope="col">Actions</th></tr></thead><tbody>'+doctorRows+'</tbody></table></div>'
      : '<p>No doctors registered.</p>')+'</section>';
  const cards=requests.map(request=>'<section class="panel section"><h2>'+esc(request.display_name)+'</h2>'+
    '<dl class="reference-findings contact-summary"><dt>Username</dt><dd>'+esc(request.username)+'</dd><dt>Work email</dt><dd>'+esc(request.email)+'</dd>'+
    (request.department?'<dt>Department</dt><dd>'+esc(request.department)+'</dd>':'')+'</dl>'+
    '<form class="actions" method="post">'+csrf(session.token)+'<input type="hidden" name="requestId" value="'+request.id+'">'+
    '<button class="primary" name="action" value="approve">Approve doctor</button><button class="secondary" name="action" value="reject">Reject request</button></form></section>').join('');
  return page(site,'Manage doctors','<section class="hero compact"><h1>Manage doctors</h1><p>Add or remove doctors and review registration requests for '+esc(site.name)+'.</p></section>'+
    (notice?'<div class="notice" role="status">'+esc(notice)+'</div>':'')+
    addForm+doctorList+
    '<section class="panel section"><h2>Pending doctor requests</h2>'+(cards || '<p>No pending doctor requests.</p>')+'</section>',session,'doctor-requests');
}

export function hospitalRequests(site,session,requests,notice) {
  const cards=requests.map(request=>{
    const details=JSON.parse(request.details);
    const applicant=request.founder?JSON.parse(request.founder):null;
    const rows=hospitalFields.filter(field=>details[field.key]).map(field=>'<dt>'+field.label+'</dt><dd>'+esc(details[field.key])+'</dd>').join('');
    return '<section class="panel section"><h2>'+esc(request.name)+'</h2><p>Received '+esc(request.created_at.slice(0,10))+'</p>'+
      (applicant?'<h3>Doctor applicant</h3><p>'+esc(applicant.name)+' · '+esc(applicant.email)+(applicant.department?' · '+esc(applicant.department):'')+'</p>':'')+
      '<dl class="reference-findings contact-summary">'+rows+'</dl><form class="actions" method="post">'+csrf(session.token)+
      '<input type="hidden" name="requestId" value="'+request.id+'"><button class="primary" name="action" value="approve">Approve hospital</button>'+
      '<button class="secondary" name="action" value="reject">Reject request</button></form></section>';
  }).join('');
  return page(site,'Hospital requests','<a class="back" href="/">← Dashboard</a><section class="hero compact"><h1>Hospital requests</h1></section>'+
    (notice?'<div class="notice" role="status">'+esc(notice)+'</div>':'')+(cards || '<section class="panel section"><h2>No pending requests</h2></section>'),session);
}

export function hospitalDirectory(site,session,hospitals) {
  const list=hospitals.map(hospital=>{
    const {locality,region,country,department}=hospital.contact;
    const place=[locality,region,country].filter(Boolean).join(', ');
    return '<a class="panel card directory-card" href="/hospital-directory/'+hospital.id+'"><h2>'+esc(hospital.name)+'</h2>'+
      (place?'<p>'+esc(place)+'</p>':'')+(department?'<p>'+esc(department)+'</p>':'')+'<strong>Contact details →</strong></a>';
  }).join('');
  return page(site,'Hospital directory','<section class="hero compact"><h1>Hospital directory</h1><p>Contact information for hospitals registered with RareLink.</p></section>'+
    '<div class="grid">'+list+'</div>',session,'directory');
}

export function hospitalContact(site,session,hospital,details,{saved=false,error=''}={}) {
  const admin=session.role==='admin';
  const rows=hospitalFields.filter(field=>details[field.key] && (admin || !field.adminOnly)).map(field=>{
    const value=details[field.key];
    const link=field.key==='phone'?'tel:'+value.replace(/[^+0-9]/g,''):
      field.key==='email'?'mailto:'+encodeURIComponent(value):field.key==='website' && !error ? value:'';
    return '<dt>'+field.label+'</dt><dd>'+(link?'<a href="'+esc(link)+'">'+esc(value)+'</a>':esc(value))+'</dd>';
  }).join('');
  return page(site,hospital.name,'<a class="back" href="/hospital-directory">← Hospital directory</a><section class="hero compact"><h1>'+esc(hospital.name)+'</h1></section>'+
    (saved?'<div class="notice result" role="status">Hospital contact details saved.</div>':'')+
    (error?'<div class="notice error" role="alert">'+esc(error)+'</div>':'')+
    '<div class="dashboard-columns"><section class="panel section"><h2>Contact details</h2>'+
    (rows?'<dl class="reference-findings contact-summary">'+rows+'</dl>':'<p>No contact information has been added.</p>')+'</section>'+
    (admin?'<section class="panel section"><h2>Edit contact details</h2><p>Use institutional phone and email contacts. The administrative contact name is visible to administrators.</p>'+
      '<form class="management-form contact-form" method="post">'+csrf(session.token)+contactInputs(details)+'<button class="primary">Save contact details</button></form>'+
      '<details class="delete-case"><summary>Remove hospital</summary><form method="post" action="/remove-hospital">'+csrf(session.token)+'<input type="hidden" name="hospitalId" value="'+esc(hospital.id)+'"><p>Remove '+esc(hospital.name)+' from active federation?</p><button class="secondary">Confirm remove</button></form></details></section>':'')+
    '</div>',session,'directory');
}

export function home(site, session) {
  return page(site,'New case','<section class="hero dashboard-hero"><div><span class="tag">Doctor portal</span><h1>New case</h1><p>Choose a condition to open its fictional case form.</p></div><a class="add-case" href="/evaluate">Evaluate symptoms instead</a></section>'+
    '<div class="grid">'+diseases.map((d,i)=>'<a class="panel card '+d.color+'" href="/cases/'+d.slug+'"><span class="glyph" aria-hidden="true">'+glyphs[i]+'</span><h2>'+labels[i]+'</h2><p>'+summaries[i]+'</p><strong>Open form <span aria-hidden="true">→</span></strong></a>').join('')+'</div>'+
    '<div class="notice">Use fictional cases only. Simulated matches are for this academic demonstration and have no clinical use.</div>',session,'new');
}

const options = (values, selected) => values.map(([v,label])=>
  '<option value="'+esc(v)+'"'+(v===selected?' selected':'')+'>'+esc(label)+'</option>').join('');
function finding(key, input) {
  const values = [['unknown','Unknown'],['present','YES'],['absent','NO']];
  if (labs.includes(key)) values.push(['unmeasured','Not measured']);
  return '<label>'+fields[key]+'<select name="'+key+'">'+options(values,input[key])+'</select></label>';
}

function ageInput(input) {
  return '<label>Age in years <span class="muted">(blank means unknown)</span><input type="number" name="age" min="0" max="120" step="1" value="'+esc(input.age)+'"></label>';
}

function similarDoctorsPanel(matches, {showEmpty=false, independent=false}={}) {
  if (!matches || !matches.length) {
    return showEmpty
      ? '<section class="panel section" aria-label="Doctors with similar cases"><h2>Doctors who treated similar symptoms</h2><p>No saved cases with matching symptoms were found yet.</p></section>'
      : '';
  }
  const rows = matches.map(m => {
    const doc = m.doctor ?? {};
    const details = [
      doc.hospital,
      doc.department,
      doc.specialty,
      doc.email,
      doc.mobile,
    ].filter(Boolean).map(esc).join(' · ');
    const caseHref = independent
      ? '/records/'+esc(m.caseId)
      : '/references/'+esc(doc.hospitalId)+'/'+esc(m.caseId);
    const symptoms = m.sharedSymptoms?.length
      ? m.sharedSymptoms.map(esc).join(', ')
      : esc(m.sharedCount)+' matching findings';
    return '<tr><td><strong>'+esc(doc.name || doc.username || 'Doctor')+'</strong>'+(details ? '<br><span class="muted">'+details+'</span>' : '')+
      '</td><td>'+esc(labels[m.label])+'</td><td>'+symptoms+'</td><td><a href="'+caseHref+'">Case #'+esc(m.caseId)+'</a></td></tr>';
  }).join('');
  return '<section class="panel section" aria-label="Doctors with similar cases"><h2>Doctors who treated similar symptoms</h2>'+
    '<p>Doctors who previously saved cases with matching or overlapping symptoms.</p>'+
    '<div class="table-scroll"><table><thead><tr><th scope="col">Treating doctor</th><th scope="col">Condition</th><th scope="col">Matching symptoms</th><th scope="col">Case</th></tr></thead><tbody>'+
    rows+'</tbody></table></div></section>';
}

export function symptomEvaluation(site,session,{input={},message='',error=false,result=null,similarDoctors=null}={}) {
  const symptoms=Object.keys(fields).filter(key=>!labs.includes(key));
  return page(site,'Evaluate symptoms','<section class="hero compact"><h1>Evaluate symptoms</h1><p>Enter fictional findings to check for a simulated disease match.</p></section>'+
    (message?'<div class="notice '+(error?'error':'result')+'" role="'+(error?'alert':'status')+'">'+esc(message)+'</div>':'')+
    (result?'<section class="panel section" aria-label="Machine learning prediction"><h2>Machine learning prediction</h2><p>'+esc(result.reason)+'</p>'+
      '<p>'+esc(result.observed)+' of 9 findings observed · Multiclass logistic regression · '+(result.offline?'Cached checkpoint':'Latest available federated checkpoint')+'</p>'+
      '<div class="table-scroll"><table><thead><tr><th scope="col">Model class</th><th scope="col">Model score</th><th scope="col">Score bar</th></tr></thead><tbody>'+
      result.rank.map(({label,score})=>'<tr><th scope="row">'+esc(labels[label])+'</th><td>'+esc((score*100).toFixed(1))+'%</td><td><meter class="model-score" min="0" max="1" value="'+esc(score)+'" aria-label="'+esc(labels[label])+' model score">'+esc((score*100).toFixed(1))+'%</meter></td></tr>').join('')+
      '</tbody></table></div><p>Scores compare the model’s four classes. They are not validated probabilities of disease or a diagnosis. This model was trained on synthetic cases.</p></section>'+
      similarDoctorsPanel(similarDoctors,{showEmpty:true,independent:site.independent}):'')+
    '<div class="form-layout"><form class="panel case-form" method="post" action="/evaluate">'+csrf(session.token)+
      '<fieldset><legend>Symptoms</legend><div class="form-grid">'+ageInput(input)+symptoms.map(key=>finding(key,input)).join('')+'</div></fieldset>'+
      '<fieldset><legend>Lab findings</legend><div class="form-grid">'+labs.map(key=>finding(key,input)).join('')+'</div></fieldset>'+
      '<div class="actions"><button class="primary">Predict disease (demo)</button><a class="back reset-evaluation" href="/evaluate">Clear findings</a></div>'+
    '</form><aside class="panel references"><h2>Federated model</h2><p>This workspace evaluates the findings locally using the latest model it can reach. Running a prediction creates no case record.</p>'+
    '<p>Possible matches include cystic fibrosis, Duchenne muscular dystrophy, and sickle cell disease. Uncertain results are shown as Inconclusive.</p><p>Hospital models learn locally from labeled fictional cases. The coordinator combines their weights using sample-weighted FedAvg; subsequent predictions use the updated checkpoint. A prediction alone does not train the model.</p></aside></div>',session,'evaluate');
}

export function casePage(site, session, index, {input={}, outcome='', message='', error=false, similarDoctors=null}={}) {
  const d = diseases[index];
  const extra = Object.keys(fields).filter(k => !d.keys.includes(k));
  return page(site, labels[index], '<a class="back" href="/">← New case</a><section class="hero compact"><span class="tag">Fictional case form</span><h1>'+labels[index]+'</h1><p>Use simulated findings only. All findings are optional for evaluation.</p></section>'+
    (message ? '<div class="notice '+(error?'error':'result')+'" role="'+(error?'alert':'status')+'">'+esc(message)+'</div>' : '')+
    (similarDoctors!==null ? similarDoctorsPanel(similarDoctors,{showEmpty:true,independent:site.independent}) : '')+
    '<div class="form-layout"><form method="post" class="panel case-form">'+csrf(session.token)+
    '<fieldset><legend>Patient details (private to you)</legend><div class="form-grid">'+
    '<label>Patient name (optional)<input name="patient_name" maxlength="120" value="'+esc(input.patient_name ?? '')+'" placeholder="Visible only to you"></label>'+
    '<label>Patient contact info (optional)<input name="patient_contact" maxlength="160" value="'+esc(input.patient_contact ?? '')+'" placeholder="Phone or email, visible only to you"></label>'+
    '</div><p class="muted">Only you (the uploading doctor) can see patient name and contact info. Other doctors and hospitals only see clinical findings.</p></fieldset>'+
    '<fieldset><legend>Symptoms</legend><div class="form-grid">'+ageInput(input)+
    '<label>Sex<select name="sex">'+options([['unknown','Not specified'],['male','Male'],['female','Female']],input.sex??'unknown')+'</select><span class="muted">Saved with the case; not used by the current prediction model.</span></label>'+
    d.keys.filter(k=>!labs.includes(k)).map(k=>finding(k,input)).join('')+'</div></fieldset>'+
    '<fieldset><legend>Lab Findings</legend><div class="form-grid">'+d.keys.filter(k=>labs.includes(k)).map(k=>finding(k,input)).join('')+'</div></fieldset>'+
    '<details'+(extra.some(k=>input[k] && input[k]!=='unknown')?' open':'')+'><summary>Additional findings</summary><div class="form-grid">'+extra.map(k=>finding(k,input)).join('')+'</div></details>'+
    '<fieldset><legend>Known Outcome</legend><label>Outcome required only to save a labeled case<select name="outcome">'+
    options([['','Select an outcome'],...labels.map((label,i)=>[String(i),label])],outcome)+'</select></label></fieldset>'+
    '<p class="save-disclosure">'+(site.independent?'Saved fictional cases are private to your account and excluded from federated training.':'Saved fictional cases can be read by anyone in the case library.')+'</p><div class="actions"><button class="primary" name="action" value="evaluate">Evaluate fictional case</button><button class="secondary" name="action" value="save">Save labeled case</button></div></form>'+
    '<aside class="panel references"><h2>Field references</h2><ul>'+d.refs.map(([name,url])=>'<li><a href="'+url+'">'+name+'</a></li>').join('')+'</ul><p>Evaluation runs '+(site.independent?'inside this workspace':'inside this hospital')+'. It uses the latest model this portal can reach and creates no case record.</p></aside></div>',session,'new');
}

export const reportReasons = {
  findings: 'Findings look inconsistent',
  outcome: 'Known outcome looks incorrect',
  duplicate: 'Possible duplicate',
  other: 'Other concern',
};

const sexLabel = value => ({male:'Male',female:'Female'})[value] ?? 'Not specified';
const findingValues = {present:'YES',absent:'NO',unknown:'Unknown',unmeasured:'Not measured'};
const reasonsFor = record => JSON.parse(record.report_reasons).map(reason=>reportReasons[reason]).filter(Boolean);

const caseLink=(hospital,caseId)=>'/references/'+hospital+'/'+caseId;
function catalogCard(source,record) {
  const date=String(record.created).slice(0,10);
  return '<a class="panel catalog-card '+(diseases[record.label]?.color ?? 'teal')+'" href="'+caseLink(source.id,esc(record.id))+'">'+
    '<div class="catalog-card-top"><span class="glyph" aria-hidden="true">'+(glyphs[record.label] ?? '＋')+'</span><span>Case #'+esc(record.id)+'</span></div>'+
    '<h3>'+esc(labels[record.label])+'</h3><p>'+esc(source.name)+'</p>'+
    '<time datetime="'+esc(date)+'">'+esc(date)+'</time><strong>View case →</strong></a>';
}

export function referenceDirectory(site,session,groups,{query='',outcome='',hospital='',sort='',pageNumber=1}={}) {
  const terms=query.toLowerCase().split(/\s+/).filter(Boolean);
  const selected=/^[0-3]$/.test(outcome)?outcome:'';
  const selectedHospital=groups.find(group=>group.source.id===hospital)?.source.id ?? '';
  const sortOrder=['oldest','outcome'].includes(sort)?sort:'newest';
  const visibleGroups=groups.filter(group=>!selectedHospital || group.source.id===selectedHospital);
  const results=visibleGroups.flatMap(({source,rows})=>(rows ?? []).filter(record=>{
    const search=(source.name+' '+labels[record.label]+' Case #'+record.id).toLowerCase();
    return (!selected || String(record.label)===selected) && terms.every(term=>search.includes(term));
  }).map(record=>({source,record})));
  results.sort((a,b)=>{
    const chronological=a.record.created.localeCompare(b.record.created) || a.record.id-b.record.id;
    if (sortOrder==='oldest') return chronological;
    if (sortOrder==='outcome') return labels[a.record.label].localeCompare(labels[b.record.label]) || -chronological;
    return -chronological;
  });
  const pageSize=12;
  const pages=Math.max(1,Math.ceil(results.length/pageSize));
  const index=Number.isSafeInteger(pageNumber)?Math.max(1,Math.min(pageNumber,pages)):1;
  const current=results.slice((index-1)*pageSize,index*pageSize);
  const filtering=Boolean(terms.length || selected || selectedHospital || sortOrder!=='newest');
  const link=(targetPage,targetHospital=selectedHospital)=>{
    const params=new URLSearchParams();
    for (const [key,value] of [['q',query],['outcome',selected],['hospital',targetHospital],['sort',sortOrder==='newest'?'':sortOrder],['page',targetPage>1?targetPage:'']]) {
      if (value) params.set(key,value);
    }
    return '/references'+(params.size?'?'+params.toString():'');
  };
  const hint=session?'':'<p>Sign in to a hospital portal to save a case or run a simulated prediction.</p>';
  const shortcuts=[['','All hospitals'],...groups.map(group=>[group.source.id,group.source.name])].map(([id,name])=>
    '<a '+(id===selectedHospital?'aria-current="true" ':'')+'href="'+esc(link(1,id))+'">'+esc(name)+'</a>').join('');
  const paging=pages>1?'<nav class="catalog-pagination" aria-label="Case results pages">'+
    (index>1?'<a href="'+esc(link(index-1))+'">← Previous</a>':'')+'<span>Page '+index+' of '+pages+'</span>'+
    (index<pages?'<a href="'+esc(link(index+1))+'">Next →</a>':'')+'</nav>':'';
  const outages=visibleGroups.filter(group=>group.offline).map(group=>'<p class="notice">'+esc(group.source.name)+' · Hospital temporarily unavailable.</p>').join('');
  const roleBanner = !session
    ? '<section class="panel role-banner" aria-label="Sign in by role"><div><strong>Sign in to RareLink</strong><p class="muted">Anyone can browse all cases below for reference. Sign in as an Admin or Doctor to manage hospitals or cases.</p></div>'+
      '<div class="role-banner-actions"><a href="/login?role=admin">Admin</a><a href="/login?role=doctor">Doctor</a></div></section>'+
      '<div class="disclaimer-box" role="note"><strong>Reference disclaimer:</strong> These cases are for <strong>educational and informational reference only</strong> and do not disclose any sensitive patient information. Always consult a qualified doctor for medical advice or diagnosis.</div>'
    : '';
  return page(site,'Case references','<section class="hero library-hero"><div><h1>Case references</h1><p>Browse saved fictional cases from participating hospitals.</p>'+hint+'</div>'+
    (session?'<a class="hero-link" href="/saved">Saved cases →</a>':'')+'</section>'+
    roleBanner+
    '<nav class="hospital-shortcuts" aria-label="Browse by hospital">'+shortcuts+'</nav>'+
    '<div class="catalog-layout"><aside class="panel catalog-filters"><h2>Filter cases</h2>'+
    '<form class="catalog-filter" method="get" action="/references">'+(query?'<input type="hidden" name="q" value="'+esc(query)+'">':'')+
    '<label>Hospital<select name="hospital">'+options([['','All hospitals'],...groups.map(group=>[group.source.id,group.source.name])],selectedHospital)+'</select></label>'+
    '<label>Outcome<select name="outcome">'+options([['','All outcomes'],...labels.map((label,i)=>[String(i),label])],selected)+'</select></label>'+
    '<label>Sort by<select name="sort">'+options([['newest','Newest first'],['oldest','Oldest first'],['outcome','Outcome A–Z']],sortOrder)+'</select></label>'+
    '<button class="primary">Apply filters</button>'+(filtering?'<a href="/references">Clear filters</a>':'')+'</form></aside>'+
    '<section class="catalog-results" aria-label="Case results"><div class="catalog-toolbar"><p role="status">'+results.length+' '+(results.length===1?'case':'cases')+(query?' for “'+esc(query)+'”':'')+'</p>'+
    (selected?'<span class="tag">'+esc(labels[Number(selected)])+'</span>':'')+'</div>'+outages+
    (current.length?'<div class="grid case-catalog">'+current.map(({source,record})=>catalogCard(source,record)).join('')+'</div>':
      '<div class="panel section"><h2>'+(filtering?'No matching cases':'No saved fictional cases yet')+'</h2>'+
      (filtering?'<p>Try a different search or <a href="/references">clear filters</a>.</p>':'')+'</div>')+
    paging+'</section></div>',session,'references',query);
}

function bookmarkForm(session,hospital,caseId,action,returnTo='list') {
  return '<form class="bookmark-form" method="post" action="/saved">'+csrf(session.token)+
    '<input type="hidden" name="hospital" value="'+esc(hospital)+'"><input type="hidden" name="caseId" value="'+esc(caseId)+'">'+
    '<input type="hidden" name="action" value="'+action+'"><input type="hidden" name="returnTo" value="'+returnTo+'">'+
    '<button class="'+(action==='save'?'primary':'secondary')+'">'+(action==='save'?'Save to my list':'Remove from saved cases')+'</button></form>';
}

export function savedCases(site,session,cases) {
  const content=cases.length?'<div class="grid case-catalog">'+cases.map(entry=>
    '<div class="saved-case">'+(entry.record?catalogCard(entry.source,entry.record):
      '<div class="panel catalog-card"><h3>Case #'+esc(entry.case_id)+'</h3><p>'+esc(entry.source?.name ?? entry.hospital)+'</p><p>'+
      (entry.offline?'Hospital temporarily unavailable.':'This case is no longer available.')+'</p></div>')+
    bookmarkForm(session,entry.hospital,entry.case_id,'remove')+'</div>').join('')+'</div>':
    '<section class="panel section"><h2>No saved cases yet</h2><p>Open a reference and choose Save to my list to find it here later.</p></section>';
  return page(site,'Saved cases','<section class="hero compact dashboard-hero"><div><h1>Saved cases</h1><p>Your private reading list</p></div><a class="add-case" href="/references">Browse cases</a></section>'+content,session,'saved');
}

export function caseReference(site,session,record,source,result='',saved=false,similarDoctors=[]) {
  const p=JSON.parse(record.profile);
  const reasons=reasonsFor(record);
  const findings=keys=>keys.map(key=>'<dt>'+fields[key]+'</dt><dd>'+findingValues[p[key] ?? 'unknown']+'</dd>').join('');
  const back=source ? '<a class="back" href="/references">← Case references</a>' : '<a class="back" href="/records">← Local cases</a>';
  const attribution=source ? source.name : 'Saved by '+record.doctor;
  const isOwner = !source && session && record.doctor === session.username;
  const privatePatient = isOwner && (record.patient_name || record.patient_contact)
    ? '<section class="panel section"><h2>Patient details (private to you)</h2><p>Visible only to you as the uploading doctor.</p><dl class="reference-findings">'+
      (record.patient_name ? '<dt>Patient name</dt><dd>'+esc(record.patient_name)+'</dd>' : '')+
      (record.patient_contact ? '<dt>Contact info</dt><dd>'+esc(record.patient_contact)+'</dd>' : '')+
      '</dl></section>'
    : '';
  const publicDisclaimer = !session
    ? '<div class="disclaimer-box" role="note"><strong>Reference disclaimer:</strong> This case record is for educational reference only and discloses no sensitive patient details. Always consult a qualified doctor for medical advice or diagnosis.</div>'
    : '';
  return page(site,'Case #'+record.id,back+
    '<section class="hero compact"><span class="tag">Fictional case reference</span><h1>Case #'+esc(record.id)+'</h1><p>'+esc(attribution)+' · '+esc(record.created)+'</p></section>'+
    publicDisclaimer+
    (reasons.length ? '<div class="notice" role="status"><strong>Flagged for review</strong><br>'+reasons.map(esc).join('<br>')+'</div>' : '')+
    (result ? '<div class="notice result" role="status">'+esc(result)+'</div>' : '')+
    privatePatient+
    '<div class="form-layout"><section class="panel section"><h2>Symptoms</h2><dl class="reference-findings"><dt>Age</dt><dd>'+esc(p.age===null?'Unknown':p.age+' years')+'</dd><dt>Sex</dt><dd>'+sexLabel(p.sex)+'</dd>'+
    findings(Object.keys(fields).filter(key=>!labs.includes(key)))+'</dl><h2>Lab findings</h2><dl class="reference-findings">'+findings(labs)+'</dl></section>'+
    '<aside class="panel section"><h2>Recorded outcome</h2><p>'+esc(labels[record.label])+'</p><p>Fictional record for academic reference.</p>'+
    (source?(session?bookmarkForm(session,source.id,record.id,saved?'remove':'save','case'):
      '<p><a href="/login?next='+encodeURIComponent(caseLink(source.id,record.id))+'">Sign in to save this case</a></p>'):
      '<form class="saved-evaluation" method="post">'+csrf(session.token)+'<button class="primary">Evaluate saved fictional case</button></form>')+
    '</aside></div>'+
    (session?.role==='doctor' ? similarDoctorsPanel(similarDoctors,{independent:site.independent}) : ''),session,source?'references':'records');
}

export function records(site,session,count,rows,notice) {
  return page(site,'Local cases','<section class="hero compact dashboard-hero"><div><span class="tag">'+(site.independent?'Private workspace':'Hospital records')+'</span><h1>Local cases</h1><p>'+count+(site.independent?' private fictional cases.':' fictional training records at '+esc(site.name)+'.')+'</p></div><a class="add-case" href="/">Add case</a></section>'+
    (notice?'<div class="notice result" role="status">'+esc(notice)+'</div>':'')+
    '<section class="panel section"><h2>Cases saved by doctors</h2>'+(rows.length ?
    '<div class="table-scroll"><table><thead><tr><th scope="col">Case</th><th scope="col">Recorded</th><th scope="col">Doctor</th><th scope="col">Known outcome</th><th scope="col">Recorded findings</th><th scope="col">Actions</th></tr></thead><tbody>'+
    rows.map(r=>{
      const p=JSON.parse(r.profile);
      const findings=Object.keys(fields).filter(k=>p[k]!=='unknown').map(k=>'<br>'+fields[k]+' · '+esc(findingValues[p[k]]??'Unknown')).join('');
      const flags=reasonsFor(r);
      const owner=r.doctor===session.username;
      const reportForm = '<details class="delete-case"><summary aria-label="Report case '+r.id+'">Report</summary><form method="post" action="/records/'+r.id+'/report">'+csrf(session.token)+
        '<label>Reason<select name="reason" required>'+options([['','Select a reason'],...Object.entries(reportReasons)],'')+'</select></label><button class="secondary">Submit report</button></form></details>';
      const action=owner
        ? '<details class="delete-case"><summary aria-label="Delete case '+r.id+'">Delete</summary><form method="post" action="/records/'+r.id+'/delete">'+csrf(session.token)+'<p>Remove case #'+r.id+' from future training?</p><button class="secondary">Confirm delete</button></form></details>'
        : r.reported_by_viewer ? '<span class="pill">You reported this</span>' : reportForm;
      const review=flags.length ? '<p><strong>Flagged for review</strong><br>'+flags.map(esc).join('<br>')+'</p>' : '';
      const privateInfo = owner && (r.patient_name || r.patient_contact)
        ? '<br><span class="muted">Private patient: '+[r.patient_name, r.patient_contact].filter(Boolean).map(esc).join(' · ')+'</span>'
        : '';
      return '<tr><td><a href="/records/'+r.id+'">Case #'+r.id+'</a>'+privateInfo+'</td><td>'+esc(r.created)+'</td><td>'+esc(r.doctor)+'</td><td>'+labels[r.label]+'</td><td>Age '+esc(p.age ?? 'unknown')+' · Sex: '+sexLabel(p.sex)+findings+'</td><td>'+review+action+'</td></tr>';
    }).join('')+
    '</tbody></table></div>' : '<p>'+(site.independent?'The fictional cases you save will appear here.':'Cases you and other doctors at this hospital save will appear here.')+'</p>')+'</section>',session,'records');
}

const percent = n => (100*n).toFixed(1)+'%';
export function dashboard(site,session,state,metric,history,status,message,hosted,groups,pendingHospitals=[],removedSites=[]) {
  const last = history[0];
  const isAdmin=session.role==='admin';
  const recent=groups.flatMap(({source,rows})=>(rows ?? []).map(record=>({source,record})))
    .sort((a,b)=>b.record.created.localeCompare(a.record.created)).slice(0,8);
  const cases='<section class="panel section anchor-section" id="dashboard-cases"><div class="section-heading"><h2>Recent fictional cases</h2><a href="/references">Browse all case references →</a></div>'+
    (recent.length ? '<div class="table-scroll"><table><thead><tr><th scope="col">Case</th><th scope="col">Hospital</th><th scope="col">Recorded outcome</th></tr></thead><tbody>'+
    recent.map(({source,record})=>'<tr><td><a href="/references/'+source.id+'/'+esc(record.id)+'">Case #'+esc(record.id)+'</a></td><td>'+esc(source.name)+'</td><td>'+esc(labels[record.label])+'</td></tr>').join('')+
    '</tbody></table></div>' : '<p>No fictional cases are currently available from online hospitals.</p>')+'</section>';
  const registrations=isAdmin ? '<section class="dashboard-section anchor-section" id="dashboard-registration"><div class="section-heading"><h2>Hospital management</h2><a href="/hospital-requests">Review hospital requests →</a></div>'+
    '<section class="panel section"><h3>Register a hospital</h3><p>'+(hosted?'Record a request for hosted provisioning.':'The hospital portal starts automatically after registration.')+'</p>'+
    '<form class="management-form contact-form" method="post" action="/register-hospital">'+csrf(session.token)+'<label>Hospital name<input name="name" required minlength="3" maxlength="80" autocomplete="organization"></label>'+
    (hosted?'':'<label>Initial doctor1 password<input type="password" name="password" required minlength="8" maxlength="200" autocomplete="new-password"></label>')+
    '<details class="registration-contacts"><summary>Contact details <span class="muted">(optional)</span></summary>'+contactInputs()+'</details>'+
    '<button class="primary">Register hospital</button></form></section></section>' : '';
  return page(site,'Federation dashboard','<div class="federation-dashboard"><section class="hero dashboard-hero"><div><span class="tag">'+(isAdmin?'Administrator':'Read-only viewer')+'</span><h1>Federation dashboard</h1><p>Fictional cases and synthetic model results</p></div>'+
    (isAdmin?'<form method="post" action="/round">'+csrf(session.token)+'<button class="primary">Run federated round</button></form>':'')+'</section>'+
    '<nav class="dashboard-links" aria-label="Dashboard sections"><a href="#dashboard-cases">Cases</a><a href="#dashboard-hospitals">Hospitals</a><a href="#dashboard-model">Model results</a>'+
    (isAdmin?'<a href="#dashboard-registration">Registration</a>':'')+'</nav>'+
    (message ? '<div class="notice" role="status">'+esc(message)+'</div>' : '')+
    '<div class="grid stats"><div class="panel"><span>Hospitals online</span><strong>'+status.filter(s=>s.online).length+' / '+status.length+'</strong></div><div class="panel"><span>Completed rounds</span><strong>'+state.version+'</strong></div><div class="panel"><span>Samples in last round</span><strong>'+(last?.count ?? '—')+'</strong></div></div>'+
    (isAdmin && pendingHospitals.length?'<section class="panel section" aria-label="Pending hospital requests"><div class="section-heading"><h2>Hospitals awaiting approval ('+pendingHospitals.length+')</h2><a href="/hospital-requests">View full details →</a></div><p>Accept a registration request below to activate the hospital portal and make it visible to everyone.</p><div class="table-scroll"><table><thead><tr><th scope="col">Hospital</th><th scope="col">Status</th><th scope="col">Actions</th></tr></thead><tbody>'+
      pendingHospitals.map(h=>'<tr><td><strong>'+esc(h.name)+'</strong></td><td><span class="pill">Pending approval</span></td><td><form class="actions" method="post" action="/hospital-requests">'+csrf(session.token)+'<input type="hidden" name="requestId" value="'+esc(h.id)+'"><input type="hidden" name="returnTo" value="dashboard"><button class="primary" name="action" value="approve">Accept &amp; activate</button><button class="secondary" name="action" value="reject">Reject</button></form></td></tr>').join('')+
      '</tbody></table></div></section>':'')+
    cases+
    '<section class="panel section anchor-section" id="dashboard-hospitals"><div class="section-heading"><h2>Participating hospitals</h2><a href="/hospital-directory">Hospital directory →</a></div><div class="table-scroll"><table><thead><tr><th scope="col">Hospital</th><th scope="col">Status</th><th scope="col">Local samples</th><th scope="col">Last round</th>'+(isAdmin?'<th scope="col">Actions</th>':'')+'</tr></thead><tbody>'+
    status.map(s=>{
      const removeCol=isAdmin?'<td><details class="delete-case"><summary aria-label="Remove '+esc(s.name)+'">Remove</summary><form method="post" action="/remove-hospital">'+csrf(session.token)+'<input type="hidden" name="hospitalId" value="'+esc(s.id)+'"><p>Remove '+esc(s.name)+' from active federation?</p><button class="secondary">Confirm remove</button></form></details></td>':'';
      return '<tr><td>'+esc(s.name)+(!hosted && s.port>8300?' <a href="http://127.0.0.1:'+s.port+'/login">Open portal</a>':'')+'</td><td><span class="pill '+(s.online?'online':'')+'">'+(s.online?'Online':s.pending?'Pending provisioning':'Unavailable')+'</span></td><td>'+(s.count ?? '—')+'</td><td>'+(last?.updates.find(u=>u.id===s.id)?.count ?? '—')+'</td>'+removeCol+'</tr>';
    }).join('')+'</tbody></table></div>'+
    (isAdmin && removedSites.length ? '<div class="actions" style="margin-top:14px">'+removedSites.map(s=>'<form method="post" action="/restore-hospital">'+csrf(session.token)+'<input type="hidden" name="hospitalId" value="'+esc(s.id)+'"><button class="secondary">Restore '+esc(s.name)+'</button></form>').join('')+'</div>' : '')+
    '</section>'+
    '<section class="dashboard-section anchor-section" id="dashboard-model"><h2>Model results</h2><div class="dashboard-columns model-columns"><section class="panel section"><h3>Synthetic holdout evaluation</h3><p>400 separately generated records. Inconclusive results count as misses for the true target class.</p><div class="table-scroll"><table><thead><tr><th scope="col">Disease</th><th scope="col">Support</th><th scope="col">Precision</th><th scope="col">Recall</th><th scope="col">F1</th></tr></thead><tbody>'+
    metric.map(m=>'<tr><td>'+m.label+'</td><td>'+m.support+'</td><td>'+percent(m.precision)+'</td><td>'+percent(m.recall)+'</td><td>'+percent(m.f1)+'</td></tr>').join('')+'</tbody></table></div></section>'+
    '<section class="panel section"><h3>Round history</h3><div class="table-scroll"><table><thead><tr><th scope="col">Version</th><th scope="col">Completed (UTC)</th><th scope="col">Hospitals</th><th scope="col">Samples</th></tr></thead><tbody>'+
    history.map(r=>'<tr><td>'+r.version+'</td><td>'+esc(r.time)+'</td><td>'+r.updates.length+' / '+(r.eligible ?? 3)+'</td><td>'+r.count+'</td></tr>').join('')+
    '<tr><td>0</td><td>Pretrained demo</td><td>3 / 3</td><td>576</td></tr></tbody></table></div></section></div></section>'+registrations+'</div>',session);
}

