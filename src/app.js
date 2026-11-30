import { seedData } from './data.js';
import { generateRoster, validateRoster, rosterSummary, applyAssignmentEdit, removeAssignment, monthDates } from './engine.js';
import { supabase } from './supabase.js';

const cloudStateId = 'primary-workspace';
let authenticatedUser = null;
let authenticatedProfile = null;
let cloudSaveTimer = null;
let cloudSaveInFlight = false;
let cloudSaveQueued = false;
let cloudHydrated = false;

const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
function setAuthMessage(message,isError=true){
  const el=$('#authMessage');if(!el)return;
  el.textContent=message;el.hidden=!message;el.classList.toggle('error',isError);
}
function setAuthBusy(busy){
  const button=$('#loginButton');if(button){button.disabled=busy;button.textContent=busy?'Signing in…':'Sign in';}
}
async function establishSession(session){
  if(!session?.user) throw new Error('No active authentication session.');
  authenticatedUser=session.user;
  const {data:profile,error}=await supabase.from('profiles')
    .select('id,full_name,role,pod_id')
    .eq('id',session.user.id)
    .maybeSingle();
  if(error) throw error;
  if(!profile) throw new Error('Your account has no Orbit profile. Ask the workspace administrator to provision your profile.');
  if(profile.role!=='MANAGER') throw new Error('Access denied. This Orbit workspace currently requires the MANAGER role.');
  authenticatedProfile=profile;
  await loadWorkspaceState();
  $('#authScreen').hidden=true;
  $('.app-shell').hidden=false;
  const displayName=profile.full_name||session.user.email||'Manager';
  const avatar=initials(displayName);
  $$('.profile b').forEach(el=>el.textContent=displayName);
  $$('.avatar').forEach(el=>el.textContent=avatar);
  $('#userEmail').textContent=session.user.email||'';
  $('#syncStatus').textContent='Connected · cloud workspace';
  $('#syncStatus').dataset.state='saved';
  ensureRoster();save();render();
}
async function signIn(event){
  event.preventDefault();setAuthMessage('');setAuthBusy(true);
  const email=$('#loginEmail').value.trim();
  const password=$('#loginPassword').value;
  try{
    const {data,error}=await supabase.auth.signInWithPassword({email,password});
    if(error) throw error;
    await establishSession(data.session);
  }catch(error){
    console.error('Orbit sign-in failed:',error);
    await supabase.auth.signOut().catch(()=>{});
    authenticatedUser=null;authenticatedProfile=null;cloudHydrated=false;
    setAuthMessage(error.message||'Unable to sign in. Please try again.');
  }finally{setAuthBusy(false);}
}
async function signOut(){
  const {error}=await supabase.auth.signOut();
  if(error){showToast(`Sign out failed: ${error.message}`);return;}
  authenticatedUser=null;authenticatedProfile=null;cloudHydrated=false;
  $('.app-shell').hidden=true;$('#authScreen').hidden=false;
  $('#loginPassword').value='';setAuthMessage('You have been signed out.',false);
}
async function bootOrbit(){
  $('#loginForm').addEventListener('submit',signIn);
  $('#signOutButton').addEventListener('click',signOut);
  try{
    const {data,error}=await supabase.auth.getSession();
    if(error) throw error;
    if(data.session) await establishSession(data.session);
  }catch(error){
    console.error('Orbit session bootstrap failed:',error);
    setAuthMessage(error.message||'Unable to restore your session.');
    await supabase.auth.signOut().catch(()=>{});
  }
  supabase.auth.onAuthStateChange((event,session)=>{
    if(event==='SIGNED_OUT'){
      authenticatedUser=null;authenticatedProfile=null;cloudHydrated=false;
      $('.app-shell').hidden=true;$('#authScreen').hidden=false;
    }
  });
}

const monthNow=()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`};
const clone=x=>structuredClone(x);
const storeKey='orbit-smart-roster-v1';
let state=loadState(), currentView='overview', filters={pod:'all',brand:'all',process:'all',employee:'all'};
function loadState(){try{const raw=localStorage.getItem(storeKey);if(raw){const parsed=JSON.parse(raw);if(parsed.data&&parsed.month){parsed.versions ||= [];parsed.overrides ||= [];parsed.data.absences ||= [];parsed.data.requirements ||= [];parsed.auditLog ||= [];return parsed;}}}catch{}return {data:clone(seedData),month:monthNow(),roster:null,overrides:[],activeVersion:null,auditLog:[]};}
function save(){
  localStorage.setItem(storeKey,JSON.stringify(state));
  if (authenticatedUser && cloudHydrated) scheduleCloudSave();
}
function scheduleCloudSave(){
  clearTimeout(cloudSaveTimer);
  cloudSaveTimer=setTimeout(()=>persistWorkspaceState(),650);
}
async function persistWorkspaceState(){
  if(!authenticatedUser || !cloudHydrated) return;
  if(cloudSaveInFlight){cloudSaveQueued=true;return;}
  cloudSaveInFlight=true;
  try{
    const {error}=await supabase.from('workspace_state').upsert({
      id:cloudStateId,
      payload:state,
      updated_by:authenticatedUser.id,
      updated_at:new Date().toISOString()
    },{onConflict:'id'});
    if(error) throw error;
    const status=$('#syncStatus');
    if(status){status.textContent='All changes saved';status.dataset.state='saved';}
  }catch(error){
    console.error('Workspace cloud save failed:',error);
    const status=$('#syncStatus');
    if(status){status.textContent='Cloud save failed';status.dataset.state='error';}
    showToast(`Cloud save failed: ${error.message}`);
  }finally{
    cloudSaveInFlight=false;
    if(cloudSaveQueued){cloudSaveQueued=false;persistWorkspaceState();}
  }
}
async function loadWorkspaceState(){
  const {data,error}=await supabase.from('workspace_state').select('payload').eq('id',cloudStateId).maybeSingle();
  if(error) throw error;
  if(data?.payload && typeof data.payload==='object'){
    const remote=data.payload;
    if(remote.data && remote.month){
      remote.versions ||= [];
      remote.overrides ||= [];
      remote.data.absences ||= [];
      remote.data.requirements ||= [];
      remote.auditLog ||= [];
      state=remote;
    }
  }else{
    // First authenticated session: seed the workspace from the existing browser data.
    // The initial state is uploaded once; subsequent sessions load the server copy.
    state=loadState();
    cloudHydrated=true;
    const {error:seedError}=await supabase.from('workspace_state').upsert({
      id:cloudStateId,payload:state,updated_by:authenticatedUser.id
    },{onConflict:'id'});
    if(seedError) throw seedError;
  }
  localStorage.setItem(storeKey,JSON.stringify(state));
  cloudHydrated=true;
}

function audit(action,detail){state.auditLog ||= [];state.auditLog.unshift({id:`evt-${Date.now()}-${Math.random().toString(16).slice(2,7)}`,at:new Date().toISOString(),action,detail});state.auditLog=state.auditLog.slice(0,250);}
function esc(v=''){return String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function initials(name){return name.split(' ').map(x=>x[0]).slice(0,2).join('').toUpperCase();}
function getEmployee(id){return state.data.employees.find(e=>e.id===id);}
function getBrand(id){return state.data.brands.find(b=>b.id===id);}
function getBundle(id){return state.data.bundles.find(b=>b.id===id);}
function getPod(id){return state.data.pods.find(p=>p.id===id);}
function processName(id){return state.data.processCatalog.find(p=>p.id===id)?.name??id;}
function processShort(id){return state.data.processCatalog.find(p=>p.id===id)?.short??id.toUpperCase();}
function showToast(message){const el=$('#toast');el.textContent=message;el.classList.add('show');clearTimeout(showToast.t);showToast.t=setTimeout(()=>el.classList.remove('show'),2600);}
function ensureRoster(){if(!state.roster||state.roster.month!==state.month){state.roster=generateRoster({month:state.month,data:state.data,overrides:state.overrides});save();}return state.roster;}
function archivePublishedRoster(){state.versions ||= [];if(state.roster?.status==='PUBLISHED'&&!state.versions.some(v=>v.id===state.roster.id)){state.versions.push(clone(state.roster));}}
function statusLabel(status){return ({WEEKLY_OFF:'OFF',LEAVE:'LEAVE',UNAVAILABLE:'UNAVAIL.',COMP_OFF:'COMP',EXITED:'—',NOT_JOINED:'—'})[status]??status;}
function statusClass(status){return ({WEEKLY_OFF:'off',LEAVE:'leave',UNAVAILABLE:'gap',COMP_OFF:'comp'})[status]??'off';}
function metric(label,value,note,icon,good=false){return `<div class="card metric"><div class="metric-top">${label}<span class="metric-icon">${icon}</span></div><div class="metric-value">${value}</div><div class="metric-note ${good?'good':''}">${note}</div></div>`;}
function panelHead(title,sub='',action=''){return `<div class="panel-head"><div><h3>${title}</h3>${sub?`<p>${sub}</p>`:''}</div>${action}</div>`;}
function viewHeading(view){const m={overview:['Roster overview','A clear view of staffing health across your brands, pods and processes.','OPERATIONS CONTROL CENTER'],roster:['Monthly roster','Review daily assignments, weekly offs and employee availability.','SCHEDULE MANAGEMENT'],coverage:['Coverage intelligence','Track required staffing against assigned capacity across the month.','SERVICE LEVEL MONITORING'],team:['Team & allocation','Your workforce, reporting pods and process-level eligibility.','WORKFORCE DIRECTORY'],changes:['Changes & validation','Review conflicts, record availability changes and protect roster quality.','CONTROL & GOVERNANCE']};return m[view];}
function setHeading(){const [title,sub,eyebrow]=viewHeading(currentView);$('#pageTitle').textContent=title;$('#pageSubtitle').textContent=sub;$('#eyebrow').textContent=eyebrow;$('#crumb').textContent=title;}
function render(){setHeading();$('#monthPicker').value=state.month;$$('.nav-item').forEach(b=>b.classList.toggle('active',b.dataset.view===currentView));const root=$('#viewRoot');root.innerHTML=({overview:renderOverview,roster:renderRoster,coverage:renderCoverage,team:renderTeam,changes:renderChanges})[currentView]();bindViewActions();}
function renderOverview(){const r=ensureRoster(),s=rosterSummary(r),brands=state.data.brands.filter(b=>b.isActive),pods=state.data.pods;
  const coverage=brands.map(b=>{const rows=r.demandRows.filter(x=>x.brandId===b.id);const req=rows.reduce((a,x)=>a+x.demand,0),got=rows.reduce((a,x)=>a+Math.min(x.assigned,x.demand),0);return {brand:b,req,got,pct:req?Math.round(got/req*100):100};}).sort((a,b)=>a.pct-b.pct).slice(0,7);
  const issueList=r.issues.slice(0,4);
  return `<div class="grid metrics">${metric('ROSTERED EMPLOYEES',state.data.employees.filter(e=>e.isRostered).length,'Across 3 operational pods','♙')}${metric('ACTIVE BRANDS',brands.length,'16 single-resource · 4 multi-resource','◈')}${metric('COVERAGE RATE',`${s.required?Math.round(s.covered/s.required*100):100}%`,`${s.covered} of ${s.required} required assignments`,'◫',s.gaps===0)}${metric('HARD CONFLICTS',s.hardIssues,s.hardIssues?'Must be resolved before publishing':'No mandatory issues detected','! ',s.hardIssues===0)}</div>
  <div class="grid overview-grid"><section class="panel">${panelHead('Brand coverage health','Lowest coverage brands for the selected month','<button class="text-link" data-goto="coverage">View coverage →</button>')}<div class="coverage-bars">${coverage.map(x=>`<div class="bar-row"><div class="bar-name">${esc(x.brand.name)}</div><div class="bar-track"><div class="bar-fill ${x.pct<90?'bad':x.pct<100?'warn':''}" style="width:${x.pct}%"></div></div><div class="bar-value">${x.pct}%</div></div>`).join('')}</div></section>
  <section class="panel">${panelHead('Roster health','Live validation summary')}<div class="activity-list"><div class="activity-item"><span class="activity-mark ${s.gaps?'amber':'green'}">${s.gaps?'!':'✓'}</span><div><b>${s.gaps?`${s.gaps} coverage gaps detected`:'All demand rows covered'}</b><small>${s.gaps?'Review the affected brand and date before publishing.':'Every operating process meets its minimum staffing target.'}</small></div></div><div class="activity-item"><span class="activity-mark blue">↻</span><div><b>${r.assignments.length} dated assignments generated</b><small>Full-shift capacity · one bundle per employee per day.</small></div></div><div class="activity-item"><span class="activity-mark ${r.status==='PUBLISHED'?'green':'blue'}">▣</span><div><b>${r.status==='PUBLISHED'?'Published version':'Draft version'}</b><small>${r.status==='PUBLISHED'?'This version is read-only.':'Changes are editable until published.'}</small></div></div></div>${issueList.length?`<div style="margin-top:15px"><button class="text-link" data-goto="changes">Review ${r.issues.length} validation issue(s) →</button></div>`:''}</section></div>
  <div class="grid section-grid"><section class="panel">${panelHead('Quick actions','Common roster operations')}<div class="quick-actions"><button class="quick-action" data-action="generate"><span class="qa-icon">✦</span><strong>Generate roster</strong><small>Build a fresh monthly draft</small></button><button class="quick-action" data-action="absence"><span class="qa-icon">＋</span><strong>Record absence</strong><small>Test a schedule change</small></button><button class="quick-action" data-goto="team"><span class="qa-icon">♙</span><strong>View workforce</strong><small>Review employee allocation</small></button></div></section><section class="panel">${panelHead('Pod distribution','Rostered employees by operational lead')}<div class="coverage-bars">${pods.map(p=>{const n=state.data.employees.filter(e=>e.podId===p.id&&e.isRostered).length;return `<div class="bar-row"><div class="bar-name">${esc(p.name)}</div><div class="bar-track"><div class="bar-fill" style="width:${n/33*100}%"></div></div><div class="bar-value">${n}</div></div>`}).join('')}</div></section></div>`;
}
function filteredEmployees(){return state.data.employees.filter(e=>e.isRostered&&(filters.pod==='all'||e.podId===filters.pod)&&(filters.employee==='all'||e.id===filters.employee));}
function renderRoster(){const r=ensureRoster(),dates=monthDates(state.month),employees=filteredEmployees();
  const filtered=employees.filter(e=>filters.brand==='all'||r.assignments.some(a=>a.employeeId===e.id&&a.brandId===filters.brand));
  const processFiltered=filters.process==='all'?filtered:filtered.filter(e=>r.assignments.some(a=>a.employeeId===e.id&&a.processIds.includes(filters.process)));
  const days=dates.map(d=>`<th><span class="day-head">${new Date(`${d}T12:00:00`).toLocaleDateString('en',{weekday:'short'}).slice(0,1)}</span><span class="day-num">${Number(d.slice(-2))}</span></th>`).join('');
  const rows=processFiltered.map(e=>{const cells=dates.map(date=>{const assignment=r.assignments.find(a=>a.employeeId===e.id&&a.date===date);const mark=r.dayMarks.find(m=>m.employeeId===e.id&&m.date===date);let label='·',cls='off',title='Available / not allocated';if(assignment){label=assignment.processIds.length>1?'W':processShort(assignment.processIds[0]);cls='work';title=`${getBrand(assignment.brandId)?.name} · ${assignment.processIds.map(processName).join(', ')} · ${assignment.source} · Click to remove in draft`;}else if(mark){label=statusLabel(mark.status);cls=statusClass(mark.status);title=mark.status;}return `<td><button class="day-cell ${cls}" title="${esc(title)}" data-cell-date="${date}" data-cell-employee="${e.id}" ${assignment?`data-cell-assignment="${assignment.id}"`:''} ${mark||r.status==='PUBLISHED'?'disabled':''}>${esc(label)}</button></td>`;}).join('');return `<tr><td><div class="person"><span class="avatar">${initials(e.name)}</span><div><b>${esc(e.name)}</b><small>${e.code} · ${esc(getPod(e.podId)?.name??'')}</small></div></div></td>${cells}</tr>`;}).join('');
  const summary=rosterSummary(r);
  return `<div class="panel"><div class="roster-toolbar"><div class="filters"><select id="podFilter"><option value="all">All pods</option>${state.data.pods.map(p=>`<option value="${p.id}" ${filters.pod===p.id?'selected':''}>${esc(p.name)}</option>`).join('')}</select><select id="brandFilter"><option value="all">All brands</option>${state.data.brands.map(b=>`<option value="${b.id}" ${filters.brand===b.id?'selected':''}>${esc(b.name)}</option>`).join('')}</select><select id="processFilter"><option value="all">All processes</option>${state.data.processCatalog.map(p=>`<option value="${p.id}" ${filters.process===p.id?'selected':''}>${esc(p.name)}</option>`).join('')}</select><select id="employeeFilter"><option value="all">All employees</option>${state.data.employees.map(e=>`<option value="${e.id}" ${filters.employee===e.id?'selected':''}>${esc(e.name)}</option>`).join('')}</select></div><div class="roster-legend"><span class="legend-item"><i class="legend-dot" style="background:#cdebd9"></i>Working</span><span class="legend-item"><i class="legend-dot" style="background:#e6e9ef"></i>Off</span><span class="legend-item"><i class="legend-dot" style="background:#ffe4bd"></i>Leave</span></div></div>
  <div class="roster-toolbar"><div class="team-stats"><span><b>${summary.assignments}</b> assignments</span><span><b>${summary.required}</b> required</span><span><b>${summary.gaps}</b> coverage gaps</span></div><div style="display:flex;gap:7px"><button class="secondary-button" data-action="export">Export CSV</button>${r.status==='PUBLISHED'?'<span class="pill ok">PUBLISHED · READ ONLY</span>':`<button class="${r.validation.valid?'primary-button':'secondary-button'}" data-action="publish" ${r.validation.valid?'':'disabled'}>${r.validation.valid?'Publish roster':'Resolve issues to publish'}</button>`}</div></div>
  <div class="table-wrap"><table class="data-table roster-table"><thead><tr><th>EMPLOYEE / POD</th>${days}</tr></thead><tbody>${rows||'<tr><td colspan="40" class="empty-state">No employees match these filters.</td></tr>'}</tbody></table></div><div class="table-note">W = bundled work covering multiple processes · Click an empty cell to add a validated manual assignment · A dash/dot indicates available but unallocated.</div></div>`;
}
function renderCoverage(){const r=ensureRoster();const cards=state.data.brands.map(brand=>{const rows=r.demandRows.filter(x=>x.brandId===brand.id);const req=rows.reduce((s,x)=>s+x.demand,0),got=rows.reduce((s,x)=>s+Math.min(x.assigned,x.demand),0),pct=req?Math.round(got/req*100):100;return {brand,req,got,pct,gaps:rows.filter(x=>x.assigned<x.demand).length};});
  const gapRows=r.demandRows.filter(x=>x.assigned<x.demand).slice(0,30);
  return `<div class="grid coverage-cards">${metric('REQUIRED STAFF-DAYS',r.demandRows.reduce((s,x)=>s+x.demand,0),'Across operating process-days','▦')}${metric('COVERED STAFF-DAYS',r.demandRows.reduce((s,x)=>s+Math.min(x.assigned,x.demand),0),'Assigned against minimum demand','✓',r.validation.valid)}${metric('UNCOVERED PROCESS-DAYS',gapRows.length,'Each gap blocks publication','!',gapRows.length===0)}</div><div class="panel" style="margin-top:15px">${panelHead('Brand-level monthly coverage','Coverage is measured per operating process-day, not by employee headcount.') }<div class="table-wrap"><table class="data-table"><thead><tr><th>BRAND</th><th>POD</th><th>REQUIRED</th><th>COVERED</th><th>RATE</th><th>GAPS</th><th>STATUS</th><th>ACTION</th></tr></thead><tbody>${cards.map(x=>`<tr><td><b>${esc(x.brand.name)}</b></td><td>${esc(getPod(x.brand.podId)?.name??'')}</td><td>${x.req}</td><td>${x.got}</td><td><b>${x.pct}%</b></td><td>${x.gaps}</td><td><span class="pill ${x.gaps?'bad':'ok'}">${x.gaps?'ATTENTION':'COVERED'}</span></td></tr>`).join('')}</tbody></table></div></div>
  <div class="panel" style="margin-top:15px">${panelHead('Uncovered demand','Specific dates and process bundles requiring manager attention')}<div class="issue-list">${gapRows.length?gapRows.map(x=>`<div class="issue"><span class="issue-icon">!</span><div><b>${esc(getBrand(x.brandId)?.name)} · ${x.date}</b><small>${x.processIds.map(processName).join(', ')} — ${x.assigned}/${x.demand} assigned</small></div></div>`).join(''):'<div class="empty-state">No coverage gaps. All operating demand is covered.</div>'}</div></div>`;
}
function renderTeam(){const rows=state.data.employees.map(e=>{const assigned=state.data.eligibility.filter(x=>x.employeeId===e.id);const unique=[...new Set(assigned.map(x=>x.bundleId))];const tier=assigned.some(x=>x.tier==='PRIMARY')?'Primary + relief':'Relief pool';return `<tr><td><div class="person"><span class="avatar">${initials(e.name)}</span><div><b>${esc(e.name)}</b><small>${e.code}</small></div></div></td><td>${esc(getPod(e.podId)?.name??'')}</td><td>${unique.length} bundles</td><td>${tier}</td><td><select class="select-small" data-weekly-off="${e.id}">${['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map((d,i)=>`<option value="${i}" ${e.weeklyOffDay===i?'selected':''}>${d}</option>`).join('')}</select></td><td><span class="pill ${e.isRostered?'ok':'neutral'}">${e.isRostered?'ROSTERED':'SUPERVISORY'}</span></td><td><button class="text-link" data-edit-employee="${e.id}">Edit</button></td></tr>`;}).join('');
  const alloc=state.data.brands.map(b=>{const emps=[...new Set(state.data.eligibility.filter(e=>state.data.bundles.find(x=>x.id===e.bundleId)?.brandId===b.id&&e.tier==='PRIMARY').map(e=>e.employeeId))];return `<tr><td><b>${esc(b.name)}</b></td><td>${esc(getPod(b.podId)?.name??'')}</td><td>${b.calendar.replaceAll('_',' ')}</td><td>${emps.length}</td><td>${state.data.bundles.filter(x=>x.brandId===b.id).length>1?'Multi-resource':'Single-resource'}</td><td><button class="text-link" data-edit-brand="${b.id}">Edit</button></td></tr>`;}).join('');
  const primaryAllocations=state.data.eligibility.filter(x=>x.tier==='PRIMARY').map(x=>({employee:getEmployee(x.employeeId),bundle:getBundle(x.bundleId),process:x.processId})).filter(x=>x.employee&&x.bundle).map(x=>`<tr><td>${esc(x.employee.name)}</td><td>${esc(getBrand(x.bundle.brandId)?.name??'')}</td><td>${esc(x.bundle.name)}</td><td>${esc(processName(x.process))}</td><td><span class="pill blue">PRIMARY</span></td><td><button class="text-link" data-remove-allocation="${x.employee.id}|${x.bundle.id}">Remove</button></td></tr>`).join('');
  return `<div class="grid metrics">${metric('ROSTERED TEAM',state.data.employees.filter(e=>e.isRostered).length,'Full-shift eligible workforce','♙')}${metric('PODS',state.data.pods.length,'Each pod has an assigned lead','⌂')}${metric('BRANDS',state.data.brands.length,'Configurable operating calendars','◈')}${metric('PROCESS TYPES',state.data.processCatalog.length,'Brand-specific process allocation','▤')}</div><div class="panel">${panelHead('Employee directory','Manage rostered employees and supervisory resources',`<div class="inline-actions"><button class="secondary-button" data-action="add-pod">＋ Add pod</button><button class="secondary-button" data-action="add-brand">＋ Add brand</button><button class="primary-button" data-action="add-employee">＋ Add employee</button></div>`)}<div class="table-wrap"><table class="data-table"><thead><tr><th>EMPLOYEE</th><th>POD</th><th>ELIGIBILITY</th><th>ROLE</th><th>WEEKLY OFF</th><th>STATUS</th><th>ACTION</th></tr></thead><tbody>${rows}</tbody></table></div></div><div class="panel" style="margin-top:15px">${panelHead('Brand resource model','16 single-resource brands and 4 multi-resource brands')}<div class="table-wrap"><table class="data-table"><thead><tr><th>BRAND</th><th>POD</th><th>OPERATING CALENDAR</th><th>PRIMARY RESOURCES</th><th>MODEL</th><th>ACTION</th></tr></thead><tbody>${alloc}</tbody></table></div></div><div class="panel" style="margin-top:15px">${panelHead('Process eligibility','Manage employee-to-bundle assignments',`<button class="primary-button" data-action="allocation">＋ Add allocation</button>`)}<div class="table-wrap"><table class="data-table"><thead><tr><th>EMPLOYEE</th><th>BRAND</th><th>BUNDLE</th><th>PROCESS</th><th>TIER</th><th>ACTION</th></tr></thead><tbody>${primaryAllocations}</tbody></table></div><div class="readonly-note">Removing an eligibility rule may create coverage gaps. Generate and validate a fresh draft after changing allocations.</div></div><div class="panel" style="margin-top:15px">${panelHead('Process operating rules','Edit each process calendar and its minimum staffing requirement',`<button class="primary-button" data-action="add-process">＋ Add process</button>`)}<div class="table-wrap"><table class="data-table"><thead><tr><th>BRAND</th><th>PROCESS</th><th>OPERATING CALENDAR</th><th>MINIMUM STAFF</th></tr></thead><tbody>${state.data.requirements.map(req=>`<tr><td>${esc(getBrand(req.brandId)?.name??'')}</td><td>${esc(processName(req.processId))}</td><td><select class="select-small" data-rule-calendar="${req.id}"><option value="365" ${req.calendar==='365'?'selected':''}>365 days</option><option value="no_sundays" ${req.calendar==='no_sundays'?'selected':''}>No Sundays</option><option value="no_public_holidays" ${req.calendar==='no_public_holidays'?'selected':''}>No public holidays</option><option value="no_sundays_holidays" ${req.calendar==='no_sundays_holidays'?'selected':''}>No Sundays / holidays</option></select></td><td><input class="select-small" style="width:65px" type="number" min="1" max="10" value="${req.minStaff}" data-rule-min="${req.id}"></td></tr>`).join('')}</tbody></table></div><div class="readonly-note">A change to a calendar or minimum staffing value regenerates the draft and runs validation.</div></div>`;
}
function renderChanges(){const r=ensureRoster(),issues=r.issues||[];const abs=state.data.absences.slice().sort((a,b)=>b.date.localeCompare(a.date));
  return `<div class="grid metrics">${metric('VALIDATION STATUS',r.validation.valid?'PASS':'BLOCKED',r.validation.valid?'No hard constraints violated':'Hard issues must be resolved','✓',r.validation.valid)}${metric('HARD ISSUES',r.validation.hardCount,'Coverage and assignment constraints','!',r.validation.hardCount===0)}${metric('RECORDED CHANGES',state.data.absences.length,'Approved absences / availability events','↻')}${metric('ROSTER VERSION',`v${r.version}`,r.status==='PUBLISHED'?'Immutable published snapshot':'Editable draft','▣')}</div><div class="split"><section class="panel">${panelHead('Validation findings','Independent checks against current roster data',r.status==='PUBLISHED'?'<span class="pill ok">PUBLISHED · READ ONLY</span>':`<button class="secondary-button" data-action="revalidate">Revalidate</button>`)}<div class="issue-list">${issues.length?issues.slice(0,50).map(i=>`<div class="issue"><span class="issue-icon">!</span><div><b>${esc(i.message)}</b><small>${i.code.replaceAll('_',' ')} · ${i.date??'General'}</small></div></div>`).join(''):'<div class="empty-state">No mandatory validation findings.</div>'}</div></section><section class="panel">${panelHead('Operational changes','Record a change and regenerate to evaluate its impact',`<button class="primary-button" data-action="absence">＋ Record absence</button>`)}<div class="issue-list">${abs.length?abs.map(a=>`<div class="issue"><span class="activity-mark amber">↻</span><div><b>${esc(getEmployee(a.employeeId)?.name??a.employeeId)} · ${a.date}</b><small>${a.type.replaceAll('_',' ')} · ${esc(a.reason)}</small></div></div>`).join(''):'<div class="empty-state">No changes recorded. Try adding an absence to demonstrate impact analysis.</div>'}</div><div style="margin-top:16px;display:flex;gap:8px;flex-wrap:wrap"><button class="secondary-button" data-action="generate">Regenerate roster</button><button class="secondary-button" data-action="export">Export roster CSV</button></div></section></div><div class="panel" style="margin-top:15px">${panelHead('Published version history','Archived read-only snapshots in this browser')}<div class="issue-list">${state.versions?.length?state.versions.slice().reverse().map(v=>`<div class="issue"><span class="activity-mark green">▣</span><div><b>${esc(v.month)} · ${esc(v.id)}</b><small>Published ${v.publishedAt?new Date(v.publishedAt).toLocaleString():'—'} · ${v.assignments.length} assignments</small></div></div>`).join(''):'<div class="empty-state">No previous published versions in this browser.</div>'}</div></div><div class="panel" style="margin-top:15px">${panelHead('Activity audit trail','Recent changes recorded in this browser session')}<div class="issue-list">${(state.auditLog||[]).slice(0,30).map(x=>`<div class="issue"><span class="activity-mark blue">↻</span><div><b>${esc(x.action)}</b><small>${esc(x.detail)} · ${new Date(x.at).toLocaleString()}</small></div></div>`).join('')||'<div class="empty-state">No activity recorded yet.</div>'}</div></div>`;
}
function bindViewActions(){
  $$('[data-goto]').forEach(b=>b.addEventListener('click',()=>navigate(b.dataset.goto)));
  $$('[data-action]').forEach(b=>b.addEventListener('click',()=>action(b.dataset.action)));
  $$('[data-remove-allocation]').forEach(b=>b.addEventListener('click',()=>removeAllocation(b.dataset.removeAllocation)));
  $$('[data-edit-employee]').forEach(b=>b.addEventListener('click',()=>openMasterDialog('employee',b.dataset.editEmployee)));
  $$('[data-edit-brand]').forEach(b=>b.addEventListener('click',()=>openMasterDialog('brand',b.dataset.editBrand)));
  $$('[data-weekly-off]').forEach(el=>el.addEventListener('change',()=>{const employee=getEmployee(el.dataset.weeklyOff);employee.weeklyOffDay=Number(el.value);audit('Weekly-off rule changed',`${employee.name} · ${['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][employee.weeklyOffDay]}`);refreshAfterConfiguration('Weekly-off rule updated.');}));
  $$('[data-rule-calendar]').forEach(el=>el.addEventListener('change',()=>{const req=state.data.requirements.find(r=>r.id===el.dataset.ruleCalendar);req.calendar=el.value;audit('Operating calendar changed',`${getBrand(req.brandId)?.name} · ${processName(req.processId)} · ${req.calendar}`);refreshAfterConfiguration('Process calendar updated.');}));
  $$('[data-rule-min]').forEach(el=>el.addEventListener('change',()=>{const req=state.data.requirements.find(r=>r.id===el.dataset.ruleMin);req.minStaff=Math.max(1,Math.min(10,Number(el.value)||1));audit('Minimum staffing changed',`${getBrand(req.brandId)?.name} · ${processName(req.processId)} · ${req.minStaff}`);refreshAfterConfiguration('Minimum staffing requirement updated.');}));
  ['pod','brand','process','employee'].forEach(k=>{const el=$(`#${k}Filter`);if(el)el.addEventListener('change',()=>{filters[k]=el.value;render();});});
  $$('[data-cell-date]').forEach(b=>b.addEventListener('click',()=>{if(b.dataset.cellAssignment)removeRosterAssignment(b.dataset.cellAssignment);else openAssignment(b.dataset.cellDate,b.dataset.cellEmployee);}));
}
function navigate(view){currentView=view;render();}
function refreshAfterConfiguration(message){archivePublishedRoster();state.roster=null;ensureRoster();save();render();showToast(message);}
function removeRosterAssignment(id){if(!confirm('Remove this assignment? Coverage will be recalculated and may block publication.'))return;try{state.roster=removeAssignment(state.roster,id,state.data);audit('Roster assignment removed',`Assignment ${id}`);save();render();showToast('Assignment removed and roster revalidated.');}catch(err){showToast(err.message);}}
function action(name){if(name==='generate')generate();if(name==='absence')openAbsence();if(name==='publish')publish();if(name==='export')exportCsv();if(name==='revalidate')revalidate();if(name==='allocation')openAllocation();if(name==='add-employee')openMasterDialog('employee');if(name==='add-brand')openMasterDialog('brand');if(name==='add-pod')openMasterDialog('pod');if(name==='add-process')openMasterDialog('process');}
function generate(){archivePublishedRoster();audit('Roster generated',`Draft generated for ${state.month}`);state.roster=generateRoster({month:state.month,data:state.data,overrides:state.overrides});state.activeVersion=state.roster.id;save();render();showToast(`Draft generated · ${state.roster.validation.hardCount} hard issue(s)`);}
function revalidate(){const r=ensureRoster();if(r.status==='PUBLISHED'){showToast('Published version is immutable. Generate a new draft to validate changes.');return;}r.validation=validateRoster(r,state.data);r.issues=r.validation.issues;r.demandRows=r.validation.demandRows;save();render();showToast(r.validation.valid?'Validation passed':'Validation complete · issues found');}
function publish(){const r=ensureRoster();revalidate();if(!r.validation.valid){showToast('Publishing blocked: resolve all hard issues first.');return;}r.status='PUBLISHED';audit('Roster published',`Published ${r.month} with ${r.assignments.length} assignments`);r.publishedAt=new Date().toISOString();r.snapshot=clone({data:state.data,roster:r});save();render();showToast('Roster published and locked.');}
function openAllocation(){const employee=$('#allocationEmployee');employee.innerHTML=state.data.employees.filter(e=>e.isRostered).map(e=>`<option value="${e.id}">${esc(e.name)} · ${e.code}</option>`).join('');const bundle=$('#allocationBundle');bundle.innerHTML=state.data.bundles.map(b=>`<option value="${b.id}">${esc(getBrand(b.brandId)?.name)} · ${esc(b.name)}</option>`).join('');$('#allocationDialog').showModal();}
function removeAllocation(key){const [employeeId,bundleId]=key.split('|');if(!confirm('Remove this employee from the selected process bundle?'))return;state.data.eligibility=state.data.eligibility.filter(e=>!(e.employeeId===employeeId&&e.bundleId===bundleId));audit('Allocation removed',`${getEmployee(employeeId)?.name??employeeId} removed from ${getBundle(bundleId)?.name??bundleId}`);refreshAfterConfiguration('Allocation removed. New draft generated and validated.');}
function openAbsence(){const select=$('#absenceEmployee');select.innerHTML=state.data.employees.filter(e=>e.isRostered).map(e=>`<option value="${e.id}">${esc(e.name)} · ${e.code}</option>`).join('');$('#absenceDate').value=`${state.month}-15`;$('#absenceDate').min=`${state.month}-01`;$('#absenceDate').max=`${state.month}-${String(new Date(Number(state.month.slice(0,4)),Number(state.month.slice(5,7)),0).getDate()).padStart(2,'0')}`;$('#changeDialog').showModal();}
function openAssignment(date,employeeId){if(!state.roster||state.roster.status==='PUBLISHED'){showToast('Published rosters are read-only. Generate a new draft first.');return;}const employee=$('#assignEmployee');employee.innerHTML=state.data.employees.filter(e=>e.isRostered).map(e=>`<option value="${e.id}" ${e.id===employeeId?'selected':''}>${esc(e.name)} · ${e.code}</option>`).join('');const bundle=$('#assignBundle');bundle.innerHTML=state.data.bundles.map(b=>`<option value="${b.id}">${esc(getBrand(b.brandId)?.name)} · ${esc(b.name)}</option>`).join('');$('#assignDate').value=date;$('#assignDate').min=`${state.month}-01`;$('#assignDate').max=`${state.month}-${String(monthDates(state.month).length).padStart(2,'0')}`;$('#assignmentDialog').showModal();}
$('#changeForm').addEventListener('submit',e=>{e.preventDefault();const date=$('#absenceDate').value;if(!date.startsWith(state.month)){showToast('Choose a date inside the selected roster month.');return;}const item={id:`absence-${Date.now()}`,employeeId:$('#absenceEmployee').value,date,type:$('#absenceType').value,reason:$('#absenceReason').value.trim()};if(!item.reason){showToast('Add a reason for this change.');return;}state.data.absences.push(item);audit('Availability changed',`${getEmployee(item.employeeId)?.name??item.employeeId} · ${item.type} · ${item.date}`);$('#changeDialog').close();if(state.roster?.status==='PUBLISHED'){showToast('Change recorded. Published version remains immutable; generate a new draft to apply it.');}else{revalidate();showToast('Absence recorded. Current roster revalidated; regenerate to find a replacement.');}save();render();});
$('#allocationForm').addEventListener('submit',e=>{e.preventDefault();const employeeId=$('#allocationEmployee').value,bundleId=$('#allocationBundle').value,tier=$('#allocationTier').value,bundle=getBundle(bundleId);if(!bundle)return;for(const processId of bundle.processIds){const existing=state.data.eligibility.find(x=>x.employeeId===employeeId&&x.bundleId===bundleId&&x.processId===processId);if(existing)existing.tier=tier;else state.data.eligibility.push({employeeId,bundleId,processId,tier});}audit('Allocation added',`${getEmployee(employeeId)?.name} · ${getBundle(bundleId)?.name} · ${tier}`);$('#allocationDialog').close();state.roster=null;ensureRoster();save();render();showToast('Process eligibility saved. Roster regenerated.');});
$('#assignmentForm').addEventListener('submit',e=>{e.preventDefault();try{state.roster=applyAssignmentEdit(state.roster,{date:$('#assignDate').value,employeeId:$('#assignEmployee').value,bundleId:$('#assignBundle').value,data:state.data});audit('Manual assignment added',`${getEmployee($('#assignEmployee').value)?.name} · ${$('#assignDate').value}`);$('#assignmentDialog').close();save();render();showToast('Manual assignment added and roster revalidated.');}catch(err){showToast(err.message);}});
function openMasterDialog(kind,id=null){
  const form=$('#masterForm'),title=$('#masterTitle'),sub=$('#masterSubtitle'),fields=$('#masterFields');
  const record=kind==='employee'?getEmployee(id):kind==='brand'?getBrand(id):null;
  title.textContent=(id?'Edit ':'Add ')+({employee:'employee',brand:'brand',pod:'operational pod',process:'brand process'}[kind]);
  sub.textContent='Changes are saved to this demo workspace and the roster is regenerated for validation.';
  let html='';
  if(kind==='employee') html=`<label>Full name<input name="name" required maxlength="70" value="${esc(record?.name||'')}"></label><div class="form-grid"><label>Employee code<input name="code" required maxlength="20" value="${esc(record?.code||'')}"></label><label>Pod<select name="podId">${state.data.pods.map(p=>`<option value="${p.id}" ${record?.podId===p.id?'selected':''}>${esc(p.name)}</option>`).join('')}</select></label></div><div class="form-grid"><label>Weekly off<select name="weeklyOffDay">${['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'].map((d,i)=>`<option value="${i}" ${(record?.weeklyOffDay??1)===i?'selected':''}>${d}</option>`).join('')}</select></label><label>Roster status<select name="isRostered"><option value="true" ${record?.isRostered!==false?'selected':''}>Rostered</option><option value="false" ${record?.isRostered===false?'selected':''}>Non-rostered</option></select></label></div>`;
  if(kind==='brand') html=`<label>Brand name<input name="name" required maxlength="70" value="${esc(record?.name||'')}"></label><div class="form-grid"><label>Pod<select name="podId">${state.data.pods.map(p=>`<option value="${p.id}" ${record?.podId===p.id?'selected':''}>${esc(p.name)}</option>`).join('')}</select></label><label>Default calendar<select name="calendar">${[['365','365 days'],['no_sundays','No Sundays'],['no_public_holidays','No public holidays'],['no_sundays_holidays','No Sundays / holidays']].map(([v,l])=>`<option value="${v}" ${(record?.calendar||'365')===v?'selected':''}>${l}</option>`).join('')}</select></label></div><label>Active status<select name="isActive"><option value="true" ${record?.isActive!==false?'selected':''}>Active</option><option value="false" ${record?.isActive===false?'selected':''}>Inactive</option></select></label>`;
  if(kind==='process') html=`<label>Brand<select name="brandId">${state.data.brands.filter(b=>b.isActive).map(b=>`<option value="${b.id}">${esc(b.name)}</option>`).join('')}</select></label><label>Process type<select name="processId">${state.data.processCatalog.map(p=>`<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></label><div class="form-grid"><label>Operating calendar<select name="calendar"><option value="365">365 days</option><option value="no_sundays">No Sundays</option><option value="no_public_holidays">No public holidays</option><option value="no_sundays_holidays">No Sundays / holidays</option></select></label><label>Minimum staff<input name="minStaff" type="number" min="1" max="10" value="1" required></label></div>`;
  if(kind==='pod') html=`<label>Pod name<input name="name" required maxlength="60" placeholder="e.g. West Pod"></label><label>Pod lead name<input name="leadName" required maxlength="70" placeholder="e.g. Aditi Sharma"></label>`;
  fields.innerHTML=html;form.dataset.kind=kind;form.dataset.id=id||'';$('#masterDialog').showModal();
}
$('#masterForm').addEventListener('submit',e=>{e.preventDefault();const f=new FormData(e.currentTarget),kind=e.currentTarget.dataset.kind,id=e.currentTarget.dataset.id;
  try{
    if(kind==='employee'){
      const code=String(f.get('code')).trim().toUpperCase();if(state.data.employees.some(x=>x.code.toUpperCase()===code&&x.id!==id))throw new Error('Employee code already exists.');
      const values={name:String(f.get('name')).trim(),code,podId:String(f.get('podId')),weeklyOffDay:Number(f.get('weeklyOffDay')),isRostered:f.get('isRostered')==='true'};
      if(id)Object.assign(getEmployee(id),values);else state.data.employees.push({id:`emp-${crypto.randomUUID()}`,shiftId:'shift-general',joinedOn:new Date().toISOString().slice(0,10),exitedOn:null,...values});
      audit(id?'Employee updated':'Employee created',`${values.name} · ${values.code}`);
    } else if(kind==='brand'){
      const values={name:String(f.get('name')).trim(),podId:String(f.get('podId')),calendar:String(f.get('calendar')),isActive:f.get('isActive')==='true'};
      if(id){Object.assign(getBrand(id),values);for(const req of state.data.requirements.filter(x=>x.brandId===id&&x.processId==='cs'))req.calendar=values.calendar;}
      else {const brandId=`brand-${crypto.randomUUID()}`,bundleId=`bundle-${crypto.randomUUID()}`;state.data.brands.push({id:brandId,...values});state.data.bundles.push({id:bundleId,brandId,name:'Core operations',processIds:['cs'],defaultMinStaff:1,sharedStaffing:true});state.data.requirements.push({id:`req-${crypto.randomUUID()}`,brandId,bundleId,processId:'cs',minStaff:1,calendar:values.calendar});}
      audit(id?'Brand updated':'Brand created',values.name);
    } else if(kind==='process'){
      const brandId=String(f.get('brandId')),processId=String(f.get('processId'));if(state.data.requirements.some(x=>x.brandId===brandId&&x.processId===processId))throw new Error('This process already exists for the selected brand.');const bundleId=`bundle-${crypto.randomUUID()}`;state.data.bundles.push({id:bundleId,brandId,name:`${processName(processId)} desk`,processIds:[processId],defaultMinStaff:Math.max(1,Math.min(10,Number(f.get('minStaff'))||1)),sharedStaffing:false});state.data.requirements.push({id:`req-${crypto.randomUUID()}`,brandId,bundleId,processId,minStaff:Math.max(1,Math.min(10,Number(f.get('minStaff'))||1)),calendar:String(f.get('calendar'))});audit('Process created',`${getBrand(brandId)?.name} · ${processName(processId)}`);
    } else if(kind==='pod'){
      const podId=`pod-${crypto.randomUUID()}`,leadId=`lead-${crypto.randomUUID()}`;state.data.podLeads.push({id:leadId,code:`PL-${String(state.data.podLeads.length+1).padStart(3,'0')}`,name:String(f.get('leadName')).trim(),podId});state.data.pods.push({id:podId,name:String(f.get('name')).trim(),leadId});audit('Pod created',`${String(f.get('name')).trim()} · ${String(f.get('leadName')).trim()}`);
    }
    $('#masterDialog').close();refreshAfterConfiguration('Master data saved. Draft regenerated and validated.');
  }catch(err){showToast(err.message);}
});
function exportCsv(){const r=ensureRoster();const lines=[['Date','Employee code','Employee','Pod','Brand','Processes','Assignment source','Locked']];for(const a of r.assignments){const e=getEmployee(a.employeeId);lines.push([a.date,e?.code??'',e?.name??'',getPod(e?.podId)?.name??'',getBrand(a.brandId)?.name??'',a.processIds.map(processName).join('; '),a.source,a.locked?'Yes':'No']);}for(const m of r.dayMarks){const e=getEmployee(m.employeeId);lines.push([m.date,e?.code??'',e?.name??'',getPod(e?.podId)?.name??'','','',m.status,'']);}const csv=lines.map(row=>row.map(v=>`"${String(v).replaceAll('"','""')}"`).join(',')).join('\r\n');const blob=new Blob([csv],{type:'text/csv;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=`smart-roster-${state.month}.csv`;a.click();URL.revokeObjectURL(url);showToast('CSV export prepared.');}
$('#generateBtn').addEventListener('click',generate);
$('#monthPicker').addEventListener('change',()=>{archivePublishedRoster();state.month=$('#monthPicker').value;state.roster=null;filters={pod:'all',brand:'all',process:'all',employee:'all'};ensureRoster();save();render();});
$('#resetBtn').addEventListener('click',()=>{if(confirm('Reset all demo data and local changes?')){localStorage.removeItem(storeKey);state=loadState();ensureRoster();save();render();showToast('Demo data reset.');}});
$$('.nav-item').forEach(b=>b.addEventListener('click',()=>navigate(b.dataset.view)));
bootOrbit();
