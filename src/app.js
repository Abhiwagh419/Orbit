import { syncShifts, applyOriginal } from './shiftSync.js';
import { mountIdentity } from './identity.js';
import { syncLeave } from './leave.js';
import { mountLeave } from './leave.js';
import { mountShifts } from './shifts.js';
import { mountEmployees } from './employees.js';
import { mountTeams } from './teams.js';
import { chooseMembership } from './context.js';
import { mountDepartments } from './departments.js';
import { toCsv } from './csv.js';
import { seedData, createEmptyWorkspaceData } from './data.js';
import { generateRoster, validateRoster, limitChangeBlocked, rosterSummary, applyAssignmentEdit, removeAssignment, monthDates, recommendReplacements, calculateFairnessMetrics, replaceAssignment, analyzeChangeImpact, compareRosterPlans, classifyRosterRisks, getSchedulingStrategies } from './engine.js';
import { supabase } from './supabase.js';

const cloudStateId = 'primary-workspace';
let authenticatedUser = null;
let authenticatedProfile = null;
let authBootstrapComplete = false;
let cloudSaveTimer = null;
let cloudSavePromise = Promise.resolve();
let cloudHydrated = false;
let cloudRevision = 0;
let cloudConflict = false;
let selectedStrategy = 'BALANCED_SLA';
let planComparison = null;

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
  const {data:memberships,error:memberError}=await supabase.from('org_members').select('organization_id,role,organizations(name)').eq('user_id',session.user.id).eq('active',true);
  if(memberError) throw memberError;
  const orgKey=`orbit-org:${session.user.id}`,member=chooseMembership(memberships,sessionStorage.getItem(orgKey));
  activeOrg=member?.organization_id;
  const picker=$('#orgSelect');picker.hidden=memberships.length<2;
  picker.replaceChildren(new Option('Choose organization',''),...memberships.map(m=>new Option(m.organizations?.name??m.organization_id,m.organization_id)));
  picker.value=activeOrg??'';
  picker.onchange=async()=>{try{await persistWorkspaceState();sessionStorage.setItem(orgKey,picker.value);location.reload();}catch(err){showToast(err.message);}};
  let full=false;
  if(profile.role==='MANAGER'&&(member||!memberships.length)){
    const {data,error:accessError}=await supabase.rpc('legacy_access',{p_org:activeOrg??null});
    if(accessError) throw accessError;
    full=data===true;
  }
  setOrgOnly(!full);
  if(orgOnly){
    if(!memberships.length) throw new Error('Access denied. Your account has no active organization membership.');
    authenticatedProfile=profile;cloudHydrated=false;
    $('#authLoading').hidden=true;$('#authScreen').hidden=true;$('.app-shell').hidden=false;
    $$('.profile b').forEach(el=>el.textContent=profile.full_name||session.user.email);$('#userEmail').textContent=session.user.email||'';$('#syncStatus').textContent=member?member.role.replaceAll('_',' '):'Choose an organization';
    currentView='departments';setHeading();$$('.nav-item').forEach(b=>b.classList.toggle('active',b.dataset.view===currentView));
    mountDepartments($('#viewRoot'),supabase,showToast,activeOrg);return;
  }
  authenticatedProfile=profile;
  await loadWorkspaceState();
  $('#authLoading').hidden=true;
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
    authenticatedUser=null;authenticatedProfile=null;cloudHydrated=false;cloudRevision=0;cloudConflict=false;
    setAuthMessage(error.message||'Unable to sign in. Please try again.');
  }finally{setAuthBusy(false);}
}
async function signOut(){
  // Save pending changes before signing out.
  if(cloudSaveTimer){clearTimeout(cloudSaveTimer);cloudSaveTimer=null;}
  try{await persistWorkspaceState();}
  catch(error){showToast(`Sign out paused because changes could not be saved: ${error.message}`);return;}
  const {error}=await supabase.auth.signOut();
  if(error){showToast(`Sign out failed: ${error.message}`);return;}
  authenticatedUser=null;authenticatedProfile=null;cloudHydrated=false;cloudRevision=0;cloudConflict=false;
  $('.app-shell').hidden=true;$('#authScreen').hidden=false;
  $('#loginPassword').value='';setAuthMessage('You have been signed out.',false);
}
async function bootOrbit(){
  $('#loginForm').addEventListener('submit',signIn);
  $('#signOutButton').addEventListener('click',signOut);

  // Subscribe before reading the persisted session so auth changes cannot be missed.
  supabase.auth.onAuthStateChange((event)=>{
    if(event==='SIGNED_OUT'){
      authenticatedUser=null;authenticatedProfile=null;cloudHydrated=false;cloudRevision=0;cloudConflict=false;
      $('.app-shell').hidden=true;
      if(authBootstrapComplete){
        $('#authLoading').hidden=true;
        $('#authScreen').hidden=false;
      }
    }
  });

  // Keep the login form hidden until Supabase has finished restoring the session.
  $('#authLoading').hidden=false;
  $('#authScreen').hidden=true;
  $('.app-shell').hidden=true;
  try{
    const {data,error}=await supabase.auth.getSession();
    if(error) throw error;
    if(data.session) await establishSession(data.session);
  }catch(error){
    console.error('Orbit session bootstrap failed:',error);
    authenticatedUser=null;authenticatedProfile=null;cloudHydrated=false;cloudRevision=0;cloudConflict=false;
    setAuthMessage(error.message||'Unable to restore your session.');
    await supabase.auth.signOut().catch(()=>{});
  }finally{
    authBootstrapComplete=true;
    $('#authLoading').hidden=true;
    if(!authenticatedUser){
      $('.app-shell').hidden=true;
      $('#authScreen').hidden=false;
    }
  }
}

const monthNow=()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`};
const clone=x=>structuredClone(x);
const storeKey='orbit-smart-roster-v1';
let state=loadState(), currentView='overview', filters={pod:'all',brand:'all',process:'all',employee:'all'};
let rosterDisplayMode='weekly', rosterWeekIndex=0, selectedRosterEmployee=null;
function blankWorkspace(){return {data:createEmptyWorkspaceData(),month:monthNow(),roster:null,overrides:[],activeVersion:null,auditLog:[],versions:[]};}
function loadState(){try{const raw=localStorage.getItem(storeKey);if(raw){const parsed=JSON.parse(raw);if(parsed.data&&parsed.month){parsed.versions ||= [];parsed.overrides ||= [];parsed.data.absences ||= [];parsed.data.requirements ||= [];parsed.auditLog ||= [];return parsed;}}}catch{}return blankWorkspace();}
function save(){
  localStorage.setItem(storeKey,JSON.stringify(state));
  if(cloudConflict){const status=$('#syncStatus');if(status){status.textContent='Conflict · reload required';status.dataset.state='error';}return;}
  if (authenticatedUser && cloudHydrated) {
    const status=$('#syncStatus');
    if(status){status.textContent='Saving changes…';status.dataset.state='pending';}
    scheduleCloudSave();
  }
}
function scheduleCloudSave(){
  clearTimeout(cloudSaveTimer);
  cloudSaveTimer=setTimeout(()=>persistWorkspaceState(),650);
}
function persistWorkspaceState(){
  if(!authenticatedUser || !cloudHydrated) return Promise.resolve();
  if(cloudConflict) return Promise.reject(new Error('This workspace changed in another session. Reload the page before making further changes.'));
  const payload=clone(state);
  const write=async()=>{
    if(cloudConflict) throw new Error('This workspace changed in another session. Reload the page before making further changes.');
    const expectedRevision=cloudRevision;
    const status=$('#syncStatus');
    if(status){status.textContent='Saving changes…';status.dataset.state='pending';}
    const {data,error}=await supabase.rpc('save_workspace_state',{
      p_payload:payload,p_expected_revision:expectedRevision
    });
    if(error){
      if(/WORKSPACE_VERSION_CONFLICT/i.test(error.message||'')){
        cloudConflict=true;
        if(status){status.textContent='Conflict · reload required';status.dataset.state='error';}
        throw new Error('Another session saved newer workspace data. Your local changes were not allowed to overwrite it. Reload this page to load the latest version.');
      }
      throw error;
    }
    cloudRevision=Number(data);
    if(status){status.textContent='All changes saved';status.dataset.state='saved';}
  };
  const task=cloudSavePromise.then(write,write);
  cloudSavePromise=task.catch(error=>{
    console.error('Workspace cloud save failed:',error);
    const status=$('#syncStatus');
    if(status){status.textContent=cloudConflict?'Conflict · reload required':'Cloud save failed';status.dataset.state='error';}
    showToast(`Cloud save failed: ${error.message}`);
  });
  return task;
}
async function loadWorkspaceState(){
  const {data,error}=await supabase.from('workspace_state').select('payload,revision').eq('id',cloudStateId).maybeSingle();
  if(error) throw error;
  if(data?.payload && typeof data.payload==='object'){
    const remote=data.payload;
    if(!remote.data || !remote.month) throw new Error('The saved cloud workspace has an invalid structure. Contact the workspace administrator.');
    remote.versions ||= [];
    remote.overrides ||= [];
    remote.data.absences ||= [];
    remote.data.requirements ||= [];
    remote.auditLog ||= [];
    state=remote;
    cloudRevision=Number(data.revision)||1;
  }else{
    // Start with a clean workspace instead of copying old browser data.
    state=blankWorkspace();
    const {data:revision,error:seedError}=await supabase.rpc('save_workspace_state',{
      p_payload:state,p_expected_revision:0
    });
    if(seedError) throw seedError;
    cloudRevision=Number(revision)||1;
  }
  localStorage.setItem(storeKey,JSON.stringify(state));
  cloudConflict=false;
  cloudHydrated=true;queueMicrotask(syncLeaveView);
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
function viewHeading(view){const m={identity:['Identity mapping','Link roster employees to employee records.','ORGANIZATION'],leave:['Leave','Requests and approvals.','WORKFORCE'],shifts:['Shifts','Shift definitions and eligibility.','ORGANIZATION'],employees:['Employees','Employee directory and records.','ORGANIZATION'],teams:['Teams','Teams, leads, supervisors and members.','ORGANIZATION'],departments:['Departments','Create and archive departments.','ORGANIZATION'],overview:['Roster overview','A clear view of staffing health across your brands, pods and processes.','OPERATIONS CONTROL CENTER'],roster:['Monthly roster','Review daily assignments, weekly offs and employee availability.','SCHEDULE MANAGEMENT'],coverage:['Coverage intelligence','Track required staffing against assigned capacity across the month.','SERVICE LEVEL MONITORING'],team:['Team & allocation','Your workforce, reporting pods and process-level eligibility.','WORKFORCE DIRECTORY'],changes:['Changes & validation','Review conflicts, record availability changes and protect roster quality.','CONTROL & GOVERNANCE']};return m[view];}
function setHeading(){const [title,sub,eyebrow]=viewHeading(currentView);$('#pageTitle').textContent=title;$('#pageSubtitle').textContent=sub;$('#eyebrow').textContent=eyebrow;$('#crumb').textContent=title;}
function syncNeighbours(){const latest=new Map((state.versions??[]).filter(v=>v.status==='PUBLISHED').map(v=>[v.month,v.assignments]));Object.defineProperty(state.data,'neighbours',{value:[...latest.values()].flat(),configurable:true,enumerable:false});}
function render(){syncNeighbours();$('#maxDays').value=state.data.settings?.maxConsecutiveDays??'';$('#minRest').value=state.data.settings?.minRestHours??'';setHeading();$('#monthPicker').value=state.month;$$('.nav-item').forEach(b=>b.classList.toggle('active',b.dataset.view===currentView));const root=$('#viewRoot');root.innerHTML=({overview:renderOverview,roster:renderRoster,coverage:renderCoverage,team:renderTeam,changes:renderChanges,departments:()=>'',teams:()=>'',employees:()=>'',shifts:()=>'',leave:()=>'',identity:()=>''})[currentView]();bindViewActions();if(currentView==='departments')mountDepartments(root,supabase,showToast,activeOrg);if(currentView==='employees')mountEmployees(root,supabase,showToast,activeOrg);if(currentView==='shifts')mountShifts(root,supabase,showToast,activeOrg,orgOnly?undefined:{data:state.data,schedule:state.roster,month:state.month,onChange:syncLeaveView,setOriginal:(id,times)=>{state.data.shifts=state.data.shifts.map(s=>s.id===id?applyOriginal(s,times):s);save();}});if(currentView==='leave')mountLeave(root,supabase,showToast,activeOrg);if(currentView==='identity')mountIdentity(root,supabase,showToast,activeOrg,state.data.employees,state.roster,syncLeaveView);if(currentView==='teams')mountTeams(root,supabase,showToast,activeOrg);}
function renderOverview(){const r=ensureRoster(),s=rosterSummary(r),brands=state.data.brands.filter(b=>b.isActive),pods=state.data.pods;
  const singleResource=brands.filter(b=>state.data.bundles.filter(x=>x.brandId===b.id).length===1).length;const multiResource=brands.length-singleResource;const rosteredCount=state.data.employees.filter(e=>e.isRostered).length;
  const coverage=brands.map(b=>{const rows=r.demandRows.filter(x=>x.brandId===b.id);const req=rows.reduce((a,x)=>a+x.demand,0),got=rows.reduce((a,x)=>a+Math.min(x.assigned,x.demand),0);return {brand:b,req,got,pct:req?Math.round(got/req*100):100};}).sort((a,b)=>a.pct-b.pct).slice(0,7);
  const issueList=r.issues.slice(0,4);
  return `<div class="grid metrics">${metric('ROSTERED EMPLOYEES',rosteredCount,`Across ${pods.length} operational pods`,'♙')}${metric('ACTIVE BRANDS',brands.length,`${singleResource} single-resource · ${multiResource} multi-resource`,'◈')}${metric('COVERAGE RATE',`${s.required?Math.round(s.covered/s.required*100):100}%`,`${s.covered} of ${s.required} required assignments`,'◫',s.gaps===0)}${metric('HARD CONFLICTS',s.hardIssues,s.hardIssues?'Must be resolved before publishing':'No mandatory issues detected','! ',s.hardIssues===0)}</div>
  <div class="grid overview-grid"><section class="panel">${panelHead('Brand coverage health','Lowest coverage brands for the selected month','<button class="text-link" data-goto="coverage">View coverage →</button>')}<div class="coverage-bars">${coverage.map(x=>`<div class="bar-row"><div class="bar-name">${esc(x.brand.name)}</div><div class="bar-track"><div class="bar-fill ${x.pct<90?'bad':x.pct<100?'warn':''}" style="width:${x.pct}%"></div></div><div class="bar-value">${x.pct}%</div></div>`).join('')}</div></section>
  <section class="panel">${panelHead('Roster health','Live validation summary')}<div class="activity-list"><div class="activity-item"><span class="activity-mark ${s.gaps?'amber':'green'}">${s.gaps?'!':'✓'}</span><div><b>${s.gaps?`${s.gaps} coverage gaps detected`:'All demand rows covered'}</b><small>${s.gaps?'Review the affected brand and date before publishing.':'Every operating process meets its minimum staffing target.'}</small></div></div><div class="activity-item"><span class="activity-mark blue">↻</span><div><b>${r.assignments.length} dated assignments generated</b><small>Full-shift capacity · one bundle per employee per day.</small></div></div><div class="activity-item"><span class="activity-mark ${r.status==='PUBLISHED'?'green':'blue'}">▣</span><div><b>${r.status==='PUBLISHED'?'Published version':'Draft version'}</b><small>${r.status==='PUBLISHED'?'This version is read-only.':'Changes are editable until published.'}</small></div></div></div>${issueList.length?`<div style="margin-top:15px"><button class="text-link" data-goto="changes">Review ${r.issues.length} validation issue(s) →</button></div>`:''}</section></div>
  <div class="grid section-grid"><section class="panel">${panelHead('Quick actions','Common roster operations')}<div class="quick-actions"><button class="quick-action" data-action="generate"><span class="qa-icon">✦</span><strong>Generate roster</strong><small>Build a fresh monthly draft</small></button><button class="quick-action" data-action="absence"><span class="qa-icon">＋</span><strong>Record absence</strong><small>Test a schedule change</small></button><button class="quick-action" data-goto="team"><span class="qa-icon">♙</span><strong>View workforce</strong><small>Review employee allocation</small></button><button class="quick-action" data-action="load-demo"><span class="qa-icon">▣</span><strong>Load assessment demo</strong><small>Import fictional sample data for evaluation</small></button></div></section><section class="panel">${panelHead('Pod distribution','Rostered employees by operational lead')}<div class="coverage-bars">${pods.map(p=>{const n=state.data.employees.filter(e=>e.podId===p.id&&e.isRostered).length;return `<div class="bar-row"><div class="bar-name">${esc(p.name)}</div><div class="bar-track"><div class="bar-fill" style="width:${rosteredCount? n/rosteredCount*100:0}%"></div></div><div class="bar-value">${n}</div></div>`}).join('')}</div></section></div>`;
}
function filteredEmployees(){return state.data.employees.filter(e=>e.isRostered&&(filters.pod==='all'||e.podId===filters.pod)&&(filters.employee==='all'||e.id===filters.employee));}
function renderRoster(){
  const r=ensureRoster(),allDates=monthDates(state.month),employees=filteredEmployees();
  const filtered=employees.filter(e=>filters.brand==='all'||r.assignments.some(a=>a.employeeId===e.id&&a.brandId===filters.brand));
  const processFiltered=filters.process==='all'?filtered:filtered.filter(e=>r.assignments.some(a=>a.employeeId===e.id&&a.processIds.includes(filters.process)));
  const summary=rosterSummary(r);
  const firstWeekday=(new Date(`${allDates[0]}T12:00:00`).getDay()+6)%7;
  const weekGroups=[];let currentWeek=[];let previousWeekday=firstWeekday;
  allDates.forEach((date,index)=>{const weekday=(new Date(`${date}T12:00:00`).getDay()+6)%7;if(index>0&&weekday===0){weekGroups.push(currentWeek);currentWeek=[];}currentWeek.push(date);});
  if(currentWeek.length)weekGroups.push(currentWeek);
  const weekCount=weekGroups.length;rosterWeekIndex=Math.max(0,Math.min(rosterWeekIndex,weekCount-1));
  const visibleDates=rosterDisplayMode==='weekly'?weekGroups[rosterWeekIndex]:allDates;
  const dailyCoverage=allDates.map(date=>{const rows=r.demandRows.filter(x=>x.date===date);const required=rows.reduce((n,x)=>n+x.demand,0);const covered=rows.reduce((n,x)=>n+Math.min(x.assigned,x.demand),0);const gaps=rows.filter(x=>x.assigned<x.demand).length;return {date,required,covered,gaps,pct:required?Math.round(covered/required*100):100};});
  const dayHeaders=visibleDates.map(d=>`<th><span class="day-head">${new Date(`${d}T12:00:00`).toLocaleDateString('en',{weekday:'short'})}</span><span class="day-num">${Number(d.slice(-2))}</span></th>`).join('');
  const rows=processFiltered.map(e=>{const cells=visibleDates.map(date=>{const assignment=r.assignments.find(a=>a.employeeId===e.id&&a.date===date);const mark=r.dayMarks.find(m=>m.employeeId===e.id&&m.date===date);let label='—',cls='off',title='Available · not allocated';if(assignment){label=assignment.processIds.length>1?'B':processShort(assignment.processIds[0]);cls='work';title=`${getBrand(assignment.brandId)?.name} · ${assignment.processIds.map(processName).join(', ')} · ${assignment.source}`;}else if(mark){label=statusLabel(mark.status);cls=statusClass(mark.status);title=mark.status.replaceAll('_',' ');}return `<td><button class="day-cell ${cls}" title="${esc(title)}" aria-label="${esc(e.name)} ${date}: ${esc(title)}" data-cell-date="${date}" data-cell-employee="${e.id}" ${assignment?`data-cell-assignment="${assignment.id}"`:''} ${mark||r.status==='PUBLISHED'?'disabled':''}>${esc(label)}</button></td>`;}).join('');return `<tr><td><button class="roster-person-button" data-select-roster-employee="${e.id}"><span class="avatar">${initials(e.name)}</span><span><b>${esc(e.name)}</b><small>${esc(e.code)} · ${esc(getPod(e.podId)?.name??'')}</small></span></button></td>${cells}</tr>`;}).join('');
  const selected=selectedRosterEmployee?getEmployee(selectedRosterEmployee):null;
  const selectedAssignments=selected?r.assignments.filter(a=>a.employeeId===selected.id).sort((a,b)=>a.date.localeCompare(b.date)):[];
  const detail=selected?`<section class="roster-detail panel"><div class="roster-detail-head"><div><div class="eyebrow">EMPLOYEE SCHEDULE</div><h3>${esc(selected.name)}</h3><p>${esc(selected.code)} · ${esc(getPod(selected.podId)?.name??'')}</p></div><button class="secondary-button" data-close-roster-detail>Close</button></div><div class="roster-detail-stats"><span><b>${selectedAssignments.length}</b> assignments</span><span><b>${selectedAssignments.filter(a=>a.date.startsWith(state.month)).length}</b> this month</span><span><b>${selected.weeklyOffDay===undefined?'—':['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][selected.weeklyOffDay]}</b> weekly off</span></div><div class="roster-assignment-list">${selectedAssignments.length?selectedAssignments.map(a=>`<div class="roster-assignment-item"><b>${a.date}</b><span>${esc(getBrand(a.brandId)?.name??'Brand')} · ${esc(a.processIds.map(processName).join(', '))}</span><small>${esc(a.source)}</small></div>`).join(''):'<div class="empty-state">No assignments recorded for this employee.</div>'}</div></section>`:'';
  const monthlyOverview=`<div class="month-overview-grid">${dailyCoverage.map((d,index)=>`<button class="month-day-card ${d.gaps?'has-gap':d.required?'covered':'non-operating'}" style="${index===0?`grid-column-start:${firstWeekday+1}`:''}" data-jump-date="${d.date}"><span class="month-day-name">${new Date(`${d.date}T12:00:00`).toLocaleDateString('en',{weekday:'short'})}</span><b>${Number(d.date.slice(-2))}</b><span class="month-day-rate">${d.required?`${d.pct}% covered`:'No demand'}</span><span class="month-day-meta">${d.gaps?`${d.gaps} gap${d.gaps===1?'':'s'}`:`${d.covered}/${d.required} staff`}</span></button>`).join('')}</div>`;
  const weekLabel=`${new Date(`${visibleDates[0]}T12:00:00`).toLocaleDateString('en',{month:'short',day:'numeric'})} – ${new Date(`${visibleDates.at(-1)}T12:00:00`).toLocaleDateString('en',{month:'short',day:'numeric'})}`;
  return `<section class="roster-shell">
    <div class="roster-topline"><div><div class="roster-heading">Roster workspace</div><p>Inspect staffing by week or scan the month for coverage risks.</p></div><div class="roster-view-switch" role="tablist" aria-label="Roster view"><button class="${rosterDisplayMode==='weekly'?'active':''}" data-roster-mode="weekly">Weekly schedule</button><button class="${rosterDisplayMode==='monthly'?'active':''}" data-roster-mode="monthly">Monthly overview</button></div></div>
    <div class="roster-kpis"><div><span>ASSIGNMENTS</span><b>${summary.assignments}</b></div><div><span>REQUIRED</span><b>${summary.required}</b></div><div class="${summary.gaps?'risk':''}"><span>COVERAGE GAPS</span><b>${summary.gaps}</b></div><div><span>EMPLOYEES</span><b>${processFiltered.length}</b></div></div>
    <div class="panel roster-panel"><div class="roster-controls"><div class="filters"><select id="podFilter"><option value="all">All pods</option>${state.data.pods.map(p=>`<option value="${p.id}" ${filters.pod===p.id?'selected':''}>${esc(p.name)}</option>`).join('')}</select><select id="brandFilter"><option value="all">All brands</option>${state.data.brands.map(b=>`<option value="${b.id}" ${filters.brand===b.id?'selected':''}>${esc(b.name)}</option>`).join('')}</select><select id="processFilter"><option value="all">All processes</option>${state.data.processCatalog.map(p=>`<option value="${p.id}" ${filters.process===p.id?'selected':''}>${esc(p.name)}</option>`).join('')}</select><select id="employeeFilter"><option value="all">All employees</option>${state.data.employees.map(e=>`<option value="${e.id}" ${filters.employee===e.id?'selected':''}>${esc(e.name)}</option>`).join('')}</select></div><div class="roster-legend"><span><i class="legend-dot work-dot"></i>Working</span><span><i class="legend-dot off-dot"></i>Off</span><span><i class="legend-dot leave-dot"></i>Leave</span><span><i class="legend-dot gap-dot"></i>Unavailable</span></div></div>
    <div class="roster-actions"><div class="week-navigation" ${rosterDisplayMode==='monthly'?'hidden':''}><button class="secondary-button" data-week-step="-1" ${rosterWeekIndex===0?'disabled':''}>← Previous</button><b>${weekLabel}</b><button class="secondary-button" data-week-step="1" ${rosterWeekIndex>=weekCount-1?'disabled':''}>Next →</button><span>Week ${rosterWeekIndex+1} of ${weekCount}</span></div><div class="roster-action-buttons"><label class="strategy-picker">Generation strategy <select id="rosterStrategy">${getSchedulingStrategies().map(x=>`<option value="${x.id}" ${selectedStrategy===x.id?'selected':''}>${esc(x.label)}</option>`).join('')}</select></label><button class="secondary-button" data-action="compare-plans">Compare plans</button><button class="secondary-button" data-action="export">Export CSV</button>${r.status==='PUBLISHED'?'<span class="pill ok">PUBLISHED · READ ONLY</span>':`<button class="${r.validation.valid?'primary-button':'secondary-button'}" data-action="publish" ${r.validation.valid?'':'disabled'}>${r.validation.valid?'Publish roster':'Resolve issues to publish'}</button>`}</div></div>
    ${rosterDisplayMode==='weekly'?`<div class="table-wrap roster-table-wrap"><table class="data-table roster-table roster-week-table"><thead><tr><th>EMPLOYEE / POD</th>${dayHeaders}</tr></thead><tbody>${rows||`<tr><td colspan="${visibleDates.length+1}" class="empty-state">No employees match these filters.</td></tr>`}</tbody></table></div><div class="table-note">Select an employee for their assignment details. Select a day to add or remove a draft assignment. B = bundled work.</div>${detail}`:monthlyOverview}
    ${planComparison?`<section class="panel plan-comparison-panel"><div class="panel-head"><div><h3>Scheduling strategy comparison</h3><p>Four independently validated month-wide optimization plans. Each solves its encoded cost model; the recommendation compares policy weightings.</p></div><button class="text-link" data-action="clear-plan-comparison">Dismiss</button></div><div class="table-wrap"><table class="data-table"><thead><tr><th>Strategy</th><th>Coverage</th><th>Unfilled slots</th><th>Workload σ</th><th>Cross-pod</th><th>Relief</th><th></th></tr></thead><tbody>${planComparison.plans.map(plan=>`<tr><td><b>${esc(plan.label)}</b>${plan.id===planComparison.bestPlanId?'<span class="pill ok">Recommended</span>':''}</td><td>${Math.round(plan.metrics.coverageRate*100)}%</td><td>${plan.metrics.unfilledSlots}</td><td>${plan.metrics.workloadStdDev}</td><td>${plan.metrics.crossPodAssignments}</td><td>${plan.metrics.reliefAssignments}</td><td><button class="secondary-button" data-use-plan="${plan.id}" ${plan.metrics.hardIssues?'disabled':''}>Use plan</button></td></tr>`).join('')}</tbody></table></div></section>`:''}
    <section class="panel roster-risk-panel"><div class="panel-head"><div><h3>Operational risk register</h3><p>Staffing gaps ranked by immediate service impact.</p></div></div><div class="risk-register">${(()=>{const risks=classifyRosterRisks(r);return risks.length?risks.slice(0,8).map(x=>`<div class="risk-row risk-${x.level.toLowerCase()}"><b>${x.level}</b><span>${esc(getBrand(x.brandId)?.name??x.brandId)} · ${x.date}</span><small>${esc(x.processIds.join(', '))} · ${x.assigned}/${x.required} staffed</small></div>`).join(''):'<div class="empty-state">No uncovered operating requirements.</div>';})()}</div></section>
    <div class="roster-footer-actions"><span>${r.status==='PUBLISHED'?'Published roster is read-only.':'Draft changes are revalidated before publication.'}</span><button class="text-link" data-action="revalidate">Run validation</button></div></div>
  </section>`;
}
function renderCoverage(){const r=ensureRoster();const cards=state.data.brands.map(brand=>{const rows=r.demandRows.filter(x=>x.brandId===brand.id);const req=rows.reduce((s,x)=>s+x.demand,0),got=rows.reduce((s,x)=>s+Math.min(x.assigned,x.demand),0),pct=req?Math.round(got/req*100):100;return {brand,req,got,pct,gaps:rows.filter(x=>x.assigned<x.demand).length};});
  const gapRows=r.demandRows.filter(x=>x.assigned<x.demand).slice(0,30);
  return `<div class="grid coverage-cards">${metric('REQUIRED STAFF-DAYS',r.demandRows.reduce((s,x)=>s+x.demand,0),'Across operating process-days','▦')}${metric('COVERED STAFF-DAYS',r.demandRows.reduce((s,x)=>s+Math.min(x.assigned,x.demand),0),'Assigned against minimum demand','✓',r.validation.valid)}${metric('UNCOVERED PROCESS-DAYS',gapRows.length,'Each gap blocks publication','!',gapRows.length===0)}</div><div class="panel" style="margin-top:15px">${panelHead('Brand-level monthly coverage','Coverage is measured per operating process-day, not by employee headcount.') }<div class="table-wrap"><table class="data-table"><thead><tr><th>BRAND</th><th>POD</th><th>REQUIRED</th><th>COVERED</th><th>RATE</th><th>GAPS</th><th>STATUS</th><th>ACTION</th></tr></thead><tbody>${cards.map(x=>`<tr><td><b>${esc(x.brand.name)}</b></td><td>${esc(getPod(x.brand.podId)?.name??'')}</td><td>${x.req}</td><td>${x.got}</td><td><b>${x.pct}%</b></td><td>${x.gaps}</td><td><span class="pill ${x.gaps?'bad':'ok'}">${x.gaps?'ATTENTION':'COVERED'}</span></td></tr>`).join('')}</tbody></table></div></div>
  <div class="panel" style="margin-top:15px">${panelHead('Uncovered demand','Specific dates and process bundles requiring manager attention')}<div class="issue-list">${gapRows.length?gapRows.map(x=>`<div class="issue"><span class="issue-icon">!</span><div><b>${esc(getBrand(x.brandId)?.name)} · ${x.date}</b><small>${x.processIds.map(processName).join(', ')} — ${x.assigned}/${x.demand} assigned</small></div></div>`).join(''):'<div class="empty-state">No coverage gaps. All operating demand is covered.</div>'}</div></div>
  <div class="panel" style="margin-top:15px">${panelHead('Date-specific demand exceptions','Override a process calendar or staffing minimum for a particular date',`<button class="primary-button" data-action="demand-override">＋ Add date exception</button>`)}<div class="issue-list">${(state.overrides||[]).filter(x=>x.fromDate?.startsWith(state.month)).map(x=>`<div class="issue"><span class="activity-mark blue">▦</span><div style="flex:1"><b>${esc(getBrand(getBundle(x.bundleId)?.brandId)?.name??'Brand')} · ${esc(processName(x.processId))} · ${x.fromDate}</b><small>${x.isOperating===false?'Forced closed':x.isOperating===true?'Forced operating':'Calendar unchanged'}${x.minStaff?` · minimum ${x.minStaff}`:''}</small></div><button class="text-link" data-remove-override="${esc(x.id)}">Remove</button></div>`).join('')||'<div class="empty-state">No date-specific exceptions configured for this month.</div>'}</div><div class="readonly-note">Exceptions apply only to the selected process and date. Every change regenerates and revalidates the draft.</div></div>`;
}
function renderTeam(){const rows=state.data.employees.map(e=>{const assigned=state.data.eligibility.filter(x=>x.employeeId===e.id);const unique=[...new Set(assigned.map(x=>x.bundleId))];const tier=assigned.some(x=>x.tier==='PRIMARY')?'Primary + relief':'Relief pool';return `<tr><td><div class="person"><span class="avatar">${initials(e.name)}</span><div><b>${esc(e.name)}</b><small>${e.code}</small></div></div></td><td>${esc(getPod(e.podId)?.name??'')}</td><td>${unique.length} bundles</td><td>${tier}</td><td><select class="select-small" data-weekly-off="${e.id}">${['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map((d,i)=>`<option value="${i}" ${e.weeklyOffDay===i?'selected':''}>${d}</option>`).join('')}</select></td><td><span class="pill ${e.isRostered?'ok':'neutral'}">${e.isRostered?'ROSTERED':'SUPERVISORY'}</span></td><td><button class="text-link" data-edit-employee="${e.id}">Edit</button></td></tr>`;}).join('');
  const alloc=state.data.brands.map(b=>{const emps=[...new Set(state.data.eligibility.filter(e=>state.data.bundles.find(x=>x.id===e.bundleId)?.brandId===b.id&&e.tier==='PRIMARY').map(e=>e.employeeId))];return `<tr><td><b>${esc(b.name)}</b></td><td>${esc(getPod(b.podId)?.name??'')}</td><td>${b.calendar.replaceAll('_',' ')}</td><td>${emps.length}</td><td>${state.data.bundles.filter(x=>x.brandId===b.id).length>1?'Multi-resource':'Single-resource'}</td><td><button class="text-link" data-edit-brand="${b.id}">Edit</button></td></tr>`;}).join('');
  const primaryAllocations=state.data.eligibility.filter(x=>x.tier==='PRIMARY').map(x=>({employee:getEmployee(x.employeeId),bundle:getBundle(x.bundleId),process:x.processId})).filter(x=>x.employee&&x.bundle).map(x=>`<tr><td>${esc(x.employee.name)}</td><td>${esc(getBrand(x.bundle.brandId)?.name??'')}</td><td>${esc(x.bundle.name)}</td><td>${esc(processName(x.process))}</td><td><span class="pill blue">PRIMARY</span></td><td><button class="text-link" data-remove-allocation="${x.employee.id}|${x.bundle.id}">Remove</button></td></tr>`).join('');
  return `<div class="grid metrics">${metric('ROSTERED TEAM',state.data.employees.filter(e=>e.isRostered).length,'Full-shift eligible workforce','♙')}${metric('PODS',state.data.pods.length,'Each pod has an assigned lead','⌂')}${metric('BRANDS',state.data.brands.length,'Configurable operating calendars','◈')}${metric('PROCESS TYPES',state.data.processCatalog.length,'Brand-specific process allocation','▤')}</div><div class="panel">${panelHead('Employee directory','Manage rostered employees and supervisory resources',`<div class="inline-actions"><button class="secondary-button" data-action="add-pod">＋ Add pod</button><button class="secondary-button" data-action="add-brand">＋ Add brand</button><button class="primary-button" data-action="add-employee">＋ Add employee</button></div>`)}<div class="table-wrap"><table class="data-table"><thead><tr><th>EMPLOYEE</th><th>POD</th><th>ELIGIBILITY</th><th>ROLE</th><th>WEEKLY OFF</th><th>STATUS</th><th>ACTION</th></tr></thead><tbody>${rows}</tbody></table></div></div><div class="panel" style="margin-top:15px">${panelHead('Brand resource model','16 single-resource brands and 4 multi-resource brands')}<div class="table-wrap"><table class="data-table"><thead><tr><th>BRAND</th><th>POD</th><th>OPERATING CALENDAR</th><th>PRIMARY RESOURCES</th><th>MODEL</th><th>ACTION</th></tr></thead><tbody>${alloc}</tbody></table></div></div><div class="panel" style="margin-top:15px">${panelHead('Process eligibility','Manage employee-to-bundle assignments',`<button class="primary-button" data-action="allocation">＋ Add allocation</button>`)}<div class="table-wrap"><table class="data-table"><thead><tr><th>EMPLOYEE</th><th>BRAND</th><th>BUNDLE</th><th>PROCESS</th><th>TIER</th><th>ACTION</th></tr></thead><tbody>${primaryAllocations}</tbody></table></div><div class="readonly-note">Removing an eligibility rule may create coverage gaps. Generate and validate a fresh draft after changing allocations.</div></div><div class="panel" style="margin-top:15px">${panelHead('Process operating rules','Edit each process calendar and its minimum staffing requirement',`<button class="primary-button" data-action="add-process">＋ Add process</button>`)}<div class="table-wrap"><table class="data-table"><thead><tr><th>BRAND</th><th>PROCESS</th><th>OPERATING CALENDAR</th><th>MINIMUM STAFF</th></tr></thead><tbody>${state.data.requirements.map(req=>`<tr><td>${esc(getBrand(req.brandId)?.name??'')}</td><td>${esc(processName(req.processId))}</td><td><select class="select-small" data-rule-calendar="${req.id}"><option value="365" ${req.calendar==='365'?'selected':''}>365 days</option><option value="no_sundays" ${req.calendar==='no_sundays'?'selected':''}>No Sundays</option><option value="no_public_holidays" ${req.calendar==='no_public_holidays'?'selected':''}>No public holidays</option><option value="no_sundays_holidays" ${req.calendar==='no_sundays_holidays'?'selected':''}>No Sundays / holidays</option></select></td><td><input class="select-small" style="width:65px" type="number" min="1" max="10" value="${req.minStaff}" data-rule-min="${req.id}"></td></tr>`).join('')}</tbody></table></div><div class="readonly-note">A change to a calendar or minimum staffing value regenerates the draft and runs validation.</div></div>`;
}
function renderChanges(){const r=ensureRoster(),issues=r.issues||[];const abs=state.data.absences.slice().sort((a,b)=>b.date.localeCompare(a.date));const fairness=calculateFairnessMetrics(r,state.data);const gaps=r.demandRows.filter(row=>row.assigned<row.demand).slice(0,8);const replacementCards=gaps.map(row=>{const unavailableAssignment=r.assignments.find(a=>a.date===row.date&&a.bundleId===row.bundleId&&state.data.absences.some(x=>x.employeeId===a.employeeId&&x.date===a.date));const options=recommendReplacements({roster:r,data:state.data,date:row.date,employeeId:unavailableAssignment?.employeeId??null,bundleId:row.bundleId,limit:3});return {row,unavailableAssignment,options};});
  return `<div class="grid metrics">${metric('VALIDATION STATUS',r.validation.valid?'PASS':'BLOCKED',r.validation.valid?'No hard constraints violated':'Hard issues must be resolved','✓',r.validation.valid)}${metric('HARD ISSUES',r.validation.hardCount,'Coverage and assignment constraints','!',r.validation.hardCount===0)}${metric('RECORDED CHANGES',state.data.absences.length,'Approved absences / availability events','↻')}${metric('ROSTER VERSION',`v${r.version}`,r.status==='PUBLISHED'?'Immutable published snapshot':'Editable draft','▣')}</div><div class="split"><section class="panel">${panelHead('Validation findings','Independent checks against current roster data',r.status==='PUBLISHED'?'<span class="pill ok">PUBLISHED · READ ONLY</span>':`<button class="secondary-button" data-action="revalidate">Revalidate</button>`)}<div class="issue-list">${issues.length?issues.slice(0,50).map(i=>`<div class="issue"><span class="issue-icon">!</span><div><b>${esc(i.message)}</b><small>${i.code.replaceAll('_',' ')} · ${i.date??'General'}</small></div></div>`).join(''):'<div class="empty-state">No mandatory validation findings.</div>'}</div></section><section class="panel">${panelHead('Operational changes','Record a change and regenerate to evaluate its impact',`<button class="primary-button" data-action="absence">＋ Record absence</button>`)}<div class="issue-list">${abs.length?abs.map(a=>`<div class="issue"><span class="activity-mark amber">↻</span><div><b>${esc(getEmployee(a.employeeId)?.name??a.employeeId)} · ${a.date}</b><small>${a.type.replaceAll('_',' ')} · ${esc(a.reason)}</small></div></div>`).join(''):'<div class="empty-state">No changes recorded. Try adding an absence to demonstrate impact analysis.</div>'}</div><div style="margin-top:16px;display:flex;gap:8px;flex-wrap:wrap"><button class="secondary-button" data-action="generate">Regenerate roster</button><button class="secondary-button" data-action="export">Export roster CSV</button></div></section></div>${state.lastImpact?`<div class="panel" style="margin-top:15px">${panelHead('Latest change-impact preview',`${esc(state.lastImpact.employeeName)} · ${state.lastImpact.date}`)}<div class="activity-list"><div class="activity-item"><span class="activity-mark blue">↻</span><div><b>${state.lastImpact.affectedAssignments} existing assignment(s) affected</b><small>${state.lastImpact.newIssues.length} newly introduced validation finding(s) before the absence is applied.</small></div></div><div class="activity-item"><span class="activity-mark green">✓</span><div><b>${state.lastImpact.replacementOptions.length} replacement candidate(s) identified</b><small>${state.lastImpact.replacementOptions.map(x=>`${esc(x.name)} (${x.tier}, ${x.load} loads)`).join(' · ')||'No eligible replacement found; manager intervention is required.'}</small></div></div></div></div>`:''}<div class="panel" style="margin-top:15px">${panelHead('Workload fairness','Monthly assignments per rostered employee')}<div class="grid metrics">${metric('AVERAGE LOAD',fairness.average,'Assignments per employee','⚖')}${metric('LOWEST LOAD',fairness.minimum,'Assignments','↓')}${metric('HIGHEST LOAD',fairness.maximum,'Assignments','↑')}${metric('LOAD RANGE',fairness.range,'Highest minus lowest','↔',fairness.range<=2)}${fairness.paidHourRange===null?'':metric('PAID-HOUR RANGE',fairness.paidHourRange.toFixed(1),'Linked shifts only','◷')}</div><div class="readonly-note">Standard deviation: ${fairness.standardDeviation}. Workload is a diagnostic metric; eligibility and mandatory availability constraints take precedence over equal assignment counts.</div></div><div class="panel" style="margin-top:15px">${panelHead('Replacement recommendations','Feasible same-day candidates ranked by eligibility and monthly workload')}<div class="issue-list">${replacementCards.length?replacementCards.map(({row,unavailableAssignment,options})=>`<div class="issue"><div class="issue-icon">!</div><div style="flex:1"><b>${esc(getBrand(row.brandId)?.name??row.brandId)} · ${row.date} · ${row.assigned}/${row.demand} covered</b><small>${esc(row.processIds.map(processName).join(', '))}${unavailableAssignment?` · replacing ${esc(getEmployee(unavailableAssignment.employeeId)?.name??'unavailable employee')}`:''}</small>${options.length?`<div class="inline-actions" style="margin-top:9px">${options.map(option=>`<button class="secondary-button" ${r.status==='PUBLISHED'?'disabled':''} data-replace-date="${row.date}" data-replace-employee="${option.employee.id}" data-replace-bundle="${row.bundleId}" data-replace-old="${unavailableAssignment?.employeeId??''}">Use ${esc(option.employee.name)} · ${option.tier} · ${option.load} loads</button>`).join('')}</div>`:'<small>No feasible replacement is currently available. Review eligibility, availability or staffing demand.</small>'}</div></div>`).join(''):'<div class="empty-state">No coverage gaps. No replacement action is required.</div>'}</div></div><div class="panel" style="margin-top:15px">${panelHead('Published version history','Archived read-only snapshots in this browser')}<div class="issue-list">${state.versions?.length?state.versions.slice().reverse().map(v=>`<div class="issue"><span class="activity-mark green">▣</span><div><b>${esc(v.month)} · ${esc(v.id)}</b><small>Published ${v.publishedAt?new Date(v.publishedAt).toLocaleString():'—'} · ${v.assignments.length} assignments</small></div></div>`).join(''):'<div class="empty-state">No previous published versions in this browser.</div>'}</div></div><div class="panel" style="margin-top:15px">${panelHead('Activity audit trail','Recent changes recorded in this browser session')}<div class="issue-list">${(state.auditLog||[]).slice(0,30).map(x=>`<div class="issue"><span class="activity-mark blue">↻</span><div><b>${esc(x.action)}</b><small>${esc(x.detail)} · ${new Date(x.at).toLocaleString()}</small></div></div>`).join('')||'<div class="empty-state">No activity recorded yet.</div>'}</div></div>`;
}
function firstWeekdayOffset(){const first=monthDates(state.month)[0];return (new Date(`${first}T12:00:00`).getDay()+6)%7;}
function bindViewActions(){
  $$('[data-goto]').forEach(b=>b.addEventListener('click',()=>navigate(b.dataset.goto)));
  $$('[data-action]').forEach(b=>b.addEventListener('click',()=>action(b.dataset.action)));
  $$('[data-remove-allocation]').forEach(b=>b.addEventListener('click',()=>removeAllocation(b.dataset.removeAllocation)));
  $$('[data-replace-date]').forEach(b=>b.addEventListener('click',()=>{try{state.roster=replaceAssignment(state.roster,{date:b.dataset.replaceDate,employeeId:b.dataset.replaceEmployee,bundleId:b.dataset.replaceBundle,replacingEmployeeId:b.dataset.replaceOld||null,data:state.data});audit('Replacement assigned',`${getEmployee(b.dataset.replaceEmployee)?.name} · ${b.dataset.replaceDate} · ${getBundle(b.dataset.replaceBundle)?.name}`);save();render();showToast('Replacement applied and roster revalidated.');}catch(error){showToast(error.message);}}));
  $$('[data-edit-employee]').forEach(b=>b.addEventListener('click',()=>openMasterDialog('employee',b.dataset.editEmployee)));
  $$('[data-edit-brand]').forEach(b=>b.addEventListener('click',()=>openMasterDialog('brand',b.dataset.editBrand)));
  $$('[data-weekly-off]').forEach(el=>el.addEventListener('change',()=>{const employee=getEmployee(el.dataset.weeklyOff);employee.weeklyOffDay=Number(el.value);audit('Weekly-off rule changed',`${employee.name} · ${['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][employee.weeklyOffDay]}`);refreshAfterConfiguration('Weekly-off rule updated.');}));
  $$('[data-rule-calendar]').forEach(el=>el.addEventListener('change',()=>{const req=state.data.requirements.find(r=>r.id===el.dataset.ruleCalendar);req.calendar=el.value;audit('Operating calendar changed',`${getBrand(req.brandId)?.name} · ${processName(req.processId)} · ${req.calendar}`);refreshAfterConfiguration('Process calendar updated.');}));
  $$('[data-rule-min]').forEach(el=>el.addEventListener('change',()=>{const req=state.data.requirements.find(r=>r.id===el.dataset.ruleMin);req.minStaff=Math.max(1,Math.min(10,Number(el.value)||1));audit('Minimum staffing changed',`${getBrand(req.brandId)?.name} · ${processName(req.processId)} · ${req.minStaff}`);refreshAfterConfiguration('Minimum staffing requirement updated.');}));
  ['pod','brand','process','employee'].forEach(k=>{const el=$(`#${k}Filter`);if(el)el.addEventListener('change',()=>{filters[k]=el.value;render();});});
  const strategySelect=$('#rosterStrategy');if(strategySelect)strategySelect.addEventListener('change',()=>{selectedStrategy=strategySelect.value;});
  $$('[data-use-plan]').forEach(b=>b.addEventListener('click',()=>{const plan=planComparison?.plans.find(x=>x.id===b.dataset.usePlan);if(!plan)return;if(plan.metrics.hardIssues){showToast('This plan has hard validation issues and cannot be selected for publication.');return;}archivePublishedRoster();state.roster=clone(plan.roster);state.activeVersion=state.roster.id;audit('Scheduling strategy selected',`${plan.label} · ${plan.metrics.coverageRate*100}% coverage`);planComparison=null;save();render();showToast(`${plan.label} plan selected and validated.`);}));
  $$('[data-roster-mode]').forEach(b=>b.addEventListener('click',()=>{rosterDisplayMode=b.dataset.rosterMode;selectedRosterEmployee=null;render();}));
  $$('[data-week-step]').forEach(b=>b.addEventListener('click',()=>{rosterWeekIndex=Math.max(0,rosterWeekIndex+Number(b.dataset.weekStep));render();}));
  $$('[data-select-roster-employee]').forEach(b=>b.addEventListener('click',()=>{selectedRosterEmployee=b.dataset.selectRosterEmployee;render();}));
  $$('[data-close-roster-detail]').forEach(b=>b.addEventListener('click',()=>{selectedRosterEmployee=null;render();}));
  $$('[data-jump-date]').forEach(b=>b.addEventListener('click',()=>{const date=b.dataset.jumpDate;rosterDisplayMode='weekly';rosterWeekIndex=Math.floor(((Number(date.slice(-2))-1)+firstWeekdayOffset())/7);render();}));
  $$('[data-cell-date]').forEach(b=>b.addEventListener('click',()=>{if(b.dataset.cellAssignment)removeRosterAssignment(b.dataset.cellAssignment);else openAssignment(b.dataset.cellDate,b.dataset.cellEmployee);}));
}
let orgOnly=false,activeOrg;
function setOrgOnly(on){orgOnly=on;if(!on&&['departments','teams','employees','shifts','leave'].includes(currentView))currentView='overview';$$('.nav-item:not([data-view=departments]):not([data-view=teams]):not([data-view=employees]):not([data-view=shifts]):not([data-view=leave]),.heading-actions,#resetBtn').forEach(el=>el.style.display=on?'none':'');}
async function refreshLeave(){
  if(orgOnly||!activeOrg||!cloudHydrated)return false;
  const tables=['leave_requests','employee_records','roster_identity','employee_history','shifts','employee_shifts','shift_identity','shift_teams','team_members'];
  const replies=await Promise.all(tables.map(t=>supabase.from(t).select('*').eq('organization_id',activeOrg)));
  const failed=replies.find(r=>r.error);if(failed)throw failed.error;
  const [leave,records,identity,history,shiftDefs,eligibility,links,shiftTeams,teamMembers]=replies.map(r=>r.data);
  const synced=syncLeave(leave,records,state.data.employees,state.data.absences.filter(a=>a.source!=='SHIFT'),identity,state.month,history);
  const shiftSync=syncShifts(state.data,{records,identity,shifts:shiftDefs,eligibility,links,shiftTeams,teamMembers},state.month,synced.absences);
  const {absences}=shiftSync,unmatched=[...synced.unmatched,...shiftSync.problems];
  const key=list=>list.map(a=>`${a.employeeId}|${a.date}|${a.type}|${a.source??''}`).sort().join();
  if(key(absences)===key(state.data.absences)&&JSON.stringify(shiftSync.shifts)===JSON.stringify(state.data.shifts))return false;
  state.data.absences=absences;state.data.shifts=shiftSync.shifts;planComparison=null;
  const clashes=(state.roster?.assignments??[]).filter(a=>absences.some(x=>x.source&&x.employeeId===a.employeeId&&x.date===a.date)).length;
  if(state.roster&&state.roster.status!=='PUBLISHED')revalidate();else save();
  if(clashes||unmatched.length)showToast(`${clashes} roster assignments fall on approved leave.${unmatched.length?` Check: ${unmatched.join(', ')}.`:''}`);
  return true;
}
const syncLeaveView=()=>refreshLeave().then(changed=>changed&&render()).catch(e=>showToast(`Could not check approved leave: ${e.message}`));
function navigate(view){if(orgOnly&&!['departments','teams','employees','shifts','leave'].includes(view))return;currentView=view;render();syncLeaveView();}
function refreshAfterConfiguration(message){archivePublishedRoster();state.roster=null;ensureRoster();save();render();showToast(message);}
function removeRosterAssignment(id){if(!confirm('Remove this assignment? Coverage will be recalculated and may block publication.'))return;try{state.roster=removeAssignment(state.roster,id,state.data);audit('Roster assignment removed',`Assignment ${id}`);save();render();showToast('Assignment removed and roster revalidated.');}catch(err){showToast(err.message);}}
function action(name){if(name==='compare-plans'){planComparison=compareRosterPlans({month:state.month,data:state.data,overrides:state.overrides});render();showToast('Four scheduling strategies compared.');}if(name==='clear-plan-comparison'){planComparison=null;render();}if(name==='load-demo')loadAssessmentDemo();if(name==='generate')generate();if(name==='absence')openAbsence();if(name==='publish')publish();if(name==='export')exportCsv();if(name==='revalidate')revalidate();if(name==='allocation')openAllocation();if(name==='add-employee')openMasterDialog('employee');if(name==='add-brand')openMasterDialog('brand');if(name==='add-pod')openMasterDialog('pod');if(name==='add-process')openMasterDialog('process');if(name==='demand-override')openDemandOverride();}
function loadAssessmentDemo(){if(!confirm('Load the fictional assessment dataset (33 employees, 20 brands and 3 pods) into this workspace? Existing workspace data will be replaced.'))return;state=blankWorkspace();state.data=clone(seedData);state.month=state.month||monthNow();state.roster=generateRoster({month:state.month,data:state.data,overrides:[]});state.activeVersion=state.roster.id;audit('Assessment demo loaded','Loaded fictional 33-employee / 20-brand assessment dataset');save();render();showToast('Assessment demo data loaded.');}
function resetToCleanWorkspace(){if(!confirm('Clear all employees, brands, pods, assignments, absences and roster history from this workspace? This change will sync to Supabase.'))return;state=blankWorkspace();state.roster=generateRoster({month:state.month,data:state.data,overrides:[]});audit('Workspace cleared','Returned to a clean, empty evaluation workspace');save();render();showToast('Workspace cleared and saved.');}
async function generate(){try{await refreshLeave();}catch(e){showToast(`Could not check approved leave: ${e.message}`);return;}archivePublishedRoster();audit('Roster generated',`Draft generated for ${state.month}`);state.roster=generateRoster({month:state.month,data:state.data,overrides:state.overrides,strategy:selectedStrategy});state.activeVersion=state.roster.id;save();render();showToast(`Draft generated · ${state.roster.validation.hardCount} hard issue(s)`);}
function revalidate(){const r=ensureRoster();if(r.status==='PUBLISHED'){showToast('Published version is immutable. Generate a new draft to validate changes.');return;}r.validation=validateRoster(r,state.data);r.issues=r.validation.issues;r.demandRows=r.validation.demandRows;save();render();showToast(r.validation.valid?'Validation passed':'Validation complete · issues found');}
async function publish(){try{await refreshLeave();}catch(e){showToast(`Could not check approved leave: ${e.message}`);return;}syncNeighbours();for(const a of state.roster?.status==='PUBLISHED'?[]:state.roster?.assignments??[]){const s=state.data.shifts.find(x=>x.id===state.data.employees.find(e=>e.id===a.employeeId)?.shiftId);if(s)a.shift={start:s.start,end:s.end};}
  const r=ensureRoster();
  revalidate();
  if(!r.validation.valid){showToast('Publishing blocked: resolve all hard issues first.');return;}
  const before=clone(state);
  r.status='PUBLISHED';
  audit('Roster published',`Published ${r.month} with ${r.assignments.length} assignments`);
  r.publishedAt=new Date().toISOString();
  r.snapshot=clone({data:state.data,roster:r});
  // Use the publish function when changing a roster to published.
  localStorage.setItem(storeKey,JSON.stringify(state));
  if(authenticatedUser&&cloudHydrated){
    if(cloudSaveTimer){clearTimeout(cloudSaveTimer);cloudSaveTimer=null;}
    try{
      await cloudSavePromise;
      const {data:revision,error}=await supabase.rpc('publish_workspace_state',{
        p_payload:clone(state),p_expected_revision:cloudRevision
      });
      if(error) throw error;
      cloudRevision=Number(revision);
      const status=$('#syncStatus');
      if(status){status.textContent='All changes saved';status.dataset.state='saved';}
    }catch(error){
      state=before;
      localStorage.setItem(storeKey,JSON.stringify(state));
      render();
      showToast(`Publication was not confirmed in the cloud. Draft restored: ${error.message}`);
      return;
    }
  }
  render();
  showToast('Roster published, saved and locked.');
}
function openDemandOverride(){
  if(!state.data.requirements.length){showToast('Add at least one brand process before configuring date exceptions.');return;}
  const select=$('#overrideRequirement');
  select.innerHTML=state.data.requirements.map(req=>`<option value="${esc(req.id)}">${esc(getBrand(req.brandId)?.name??'Brand')} · ${esc(processName(req.processId))}</option>`).join('');
  $('#overrideDate').value=`${state.month}-15`;
  $('#overrideDate').min=`${state.month}-01`;
  $('#overrideDate').max=`${state.month}-${String(monthDates(state.month).length).padStart(2,'0')}`;
  $('#overrideOperating').value='default';$('#overrideMinStaff').value='';
  $('#demandOverrideDialog').showModal();
}
function openAllocation(){const employee=$('#allocationEmployee');employee.innerHTML=state.data.employees.filter(e=>e.isRostered).map(e=>`<option value="${e.id}">${esc(e.name)} · ${e.code}</option>`).join('');const bundle=$('#allocationBundle');bundle.innerHTML=state.data.bundles.map(b=>`<option value="${b.id}">${esc(getBrand(b.brandId)?.name)} · ${esc(b.name)}</option>`).join('');$('#allocationDialog').showModal();}
function removeAllocation(key){const [employeeId,bundleId]=key.split('|');if(!confirm('Remove this employee from the selected process bundle?'))return;state.data.eligibility=state.data.eligibility.filter(e=>!(e.employeeId===employeeId&&e.bundleId===bundleId));audit('Allocation removed',`${getEmployee(employeeId)?.name??employeeId} removed from ${getBundle(bundleId)?.name??bundleId}`);refreshAfterConfiguration('Allocation removed. New draft generated and validated.');}
function openAbsence(){const select=$('#absenceEmployee');select.innerHTML=state.data.employees.filter(e=>e.isRostered).map(e=>`<option value="${e.id}">${esc(e.name)} · ${e.code}</option>`).join('');$('#absenceDate').value=`${state.month}-15`;$('#absenceDate').min=`${state.month}-01`;$('#absenceDate').max=`${state.month}-${String(new Date(Number(state.month.slice(0,4)),Number(state.month.slice(5,7)),0).getDate()).padStart(2,'0')}`;$('#changeDialog').showModal();}
function openAssignment(date,employeeId){if(!state.roster||state.roster.status==='PUBLISHED'){showToast('Published rosters are read-only. Generate a new draft first.');return;}const employee=$('#assignEmployee');employee.innerHTML=state.data.employees.filter(e=>e.isRostered).map(e=>`<option value="${e.id}" ${e.id===employeeId?'selected':''}>${esc(e.name)} · ${e.code}</option>`).join('');const bundle=$('#assignBundle');bundle.innerHTML=state.data.bundles.map(b=>`<option value="${b.id}">${esc(getBrand(b.brandId)?.name)} · ${esc(b.name)}</option>`).join('');$('#assignDate').value=date;$('#assignDate').min=`${state.month}-01`;$('#assignDate').max=`${state.month}-${String(monthDates(state.month).length).padStart(2,'0')}`;$('#assignmentDialog').showModal();}
$('#changeForm').addEventListener('submit',e=>{e.preventDefault();const date=$('#absenceDate').value;if(!date.startsWith(state.month)){showToast('Choose a date inside the selected roster month.');return;}const item={id:`absence-${Date.now()}`,employeeId:$('#absenceEmployee').value,date,type:$('#absenceType').value,reason:$('#absenceReason').value.trim()};if(!item.reason){showToast('Add a reason for this change.');return;}if(state.roster&&state.roster.status!=='PUBLISHED'){try{const impact=analyzeChangeImpact({roster:state.roster,data:state.data,change:item});state.lastImpact={employeeName:impact.employee.name,date:item.date,affectedAssignments:impact.affectedAssignments.length,newIssues:impact.newIssues.map(x=>x.message),replacementOptions:impact.replacements.flatMap(x=>x.recommendations.map(r=>({name:r.employee.name,bundleId:x.bundleId,tier:r.tier,load:r.load}))).slice(0,5),at:new Date().toISOString()};}catch(error){console.warn('Impact preview unavailable:',error.message);}}state.data.absences.push(item);audit('Availability changed',`${getEmployee(item.employeeId)?.name??item.employeeId} · ${item.type} · ${item.date}`);$('#changeDialog').close();if(state.roster?.status==='PUBLISHED'){showToast('Change recorded. Published version remains immutable; generate a new draft to apply it.');}else{revalidate();showToast('Change recorded. Impact assessed; review replacement recommendations.');}save();render();});
$('#demandOverrideForm').addEventListener('submit',e=>{
  e.preventDefault();
  const date=$('#overrideDate').value,requirement=state.data.requirements.find(r=>r.id===$('#overrideRequirement').value),mode=$('#overrideOperating').value,rawMin=$('#overrideMinStaff').value;
  if(!requirement){showToast('Select a valid brand process.');return;}
  const processId=requirement.processId;
  if(!date.startsWith(state.month)){showToast('Choose a date inside the selected roster month.');return;}
  const minStaff=rawMin===''?undefined:Number(rawMin);
  if(minStaff!==undefined&&(!Number.isInteger(minStaff)||minStaff<1||minStaff>50)){showToast('Minimum staffing must be a whole number between 1 and 50.');return;}
  const item={id:`override-${crypto.randomUUID()}`,bundleId:requirement.bundleId,processId,fromDate:date,toDate:date,isOperating:mode==='default'?undefined:mode==='open',minStaff};
  if(mode==='closed')item.isOperating=false;
  state.overrides ||= [];state.overrides.push(item);
  audit('Date-specific demand exception',`${processName(processId)} · ${date} · ${mode}${minStaff?` · minimum ${minStaff}`:''}`);
  $('#demandOverrideDialog').close();refreshAfterConfiguration('Date-specific process rule applied and roster revalidated.');
});
$$('[data-remove-override]').forEach(b=>b.addEventListener('click',()=>{
  if(!confirm('Remove this date-specific process exception?'))return;
  const item=state.overrides.find(x=>x.id===b.dataset.removeOverride);state.overrides=state.overrides.filter(x=>x.id!==b.dataset.removeOverride);
  audit('Date-specific demand exception removed',`${item?processName(item.processId):'Process'} · ${item?.fromDate??''}`);
  refreshAfterConfiguration('Date-specific exception removed and roster revalidated.');
}));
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
function exportCsv(){const r=ensureRoster();const lines=[['Date','Employee code','Employee','Pod','Brand','Processes','Assignment source','Locked']];for(const a of r.assignments){const e=getEmployee(a.employeeId);lines.push([a.date,e?.code??'',e?.name??'',getPod(e?.podId)?.name??'',getBrand(a.brandId)?.name??'',a.processIds.map(processName).join('; '),a.source,a.locked?'Yes':'No']);}for(const m of r.dayMarks){const e=getEmployee(m.employeeId);lines.push([m.date,e?.code??'',e?.name??'',getPod(e?.podId)?.name??'','','',m.status,'']);}const csv=toCsv(lines);const blob=new Blob([csv],{type:'text/csv;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=`smart-roster-${state.month}.csv`;a.click();URL.revokeObjectURL(url);showToast('CSV export prepared.');}
$('#generateBtn').addEventListener('click',generate);
$('#monthPicker').addEventListener('change',()=>{archivePublishedRoster();state.month=$('#monthPicker').value;state.roster=null;filters={pod:'all',brand:'all',process:'all',employee:'all'};rosterWeekIndex=0;selectedRosterEmployee=null;ensureRoster();save();render();});
$('#maxDays').addEventListener('change',e=>{const v=e.target.value,n=Number(v);if(v&&!(Number.isInteger(n)&&n>=1&&n<=31)){showToast('Enter a whole number from 1 to 31.');render();return;}if(limitChangeBlocked(state.roster,v?n:null)){showToast('The published roster exceeds that limit.');render();return;}state.data.settings={...state.data.settings,maxConsecutiveDays:v?n:null};planComparison=null;if(state.roster&&state.roster.status!=='PUBLISHED')revalidate();else{save();render();}});
$('#minRest').addEventListener('change',e=>{const v=e.target.value,n=Number(v);if(v&&!(n>=0&&n<=23)){showToast('Enter rest hours from 0 to 23.');render();return;}state.data.settings={...state.data.settings,minRestHours:v?n:null};planComparison=null;if(state.roster&&state.roster.status!=='PUBLISHED')revalidate();else{save();render();}});
$('#resetBtn').addEventListener('click',resetToCleanWorkspace);
$$('.nav-item').forEach(b=>b.addEventListener('click',()=>navigate(b.dataset.view)));
bootOrbit();
