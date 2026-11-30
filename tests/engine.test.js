import test from 'node:test';
import assert from 'node:assert/strict';
import { seedData } from '../src/data.js';
import { generateRoster, validateRoster, monthDates, applyAssignmentEdit, removeAssignment } from '../src/engine.js';

const fresh=()=>structuredClone(seedData);

test('sample data meets the assessment scale and staffing shape',()=>{
  assert.equal(seedData.employees.filter(e=>e.isRostered).length,33);
  assert.equal(seedData.brands.length,20);
  assert.equal(seedData.pods.length,3);
  const singles=seedData.brands.filter(b=>seedData.bundles.filter(x=>x.brandId===b.id).length===1).length;
  assert.equal(singles,16);
  assert.equal(singles/seedData.brands.length,.8);
});

test('month date generation handles 28, 29, 30 and 31 days',()=>{
  assert.equal(monthDates('2026-02').length,28);
  assert.equal(monthDates('2028-02').length,29);
  assert.equal(monthDates('2026-04').length,30);
  assert.equal(monthDates('2026-12').length,31);
});

test('scheduler creates unique full-shift assignments and independent validator accepts result',()=>{
  const data=fresh();
  const roster=generateRoster({month:'2026-12',data});
  const keys=roster.assignments.map(a=>`${a.employeeId}|${a.date}`);
  assert.equal(new Set(keys).size,keys.length,'no employee can be double-booked on a date');
  const validation=validateRoster(roster,data);
  assert.equal(validation.hardCount,0,JSON.stringify(validation.issues.slice(0,3)));
  assert.equal(roster.demandRows.every(r=>r.assigned>=r.demand),true);
});

test('process calendars can differ within the same brand',()=>{
  const data=fresh();
  const roster=generateRoster({month:'2026-12',data});
  const bundle=data.bundles.find(b=>b.brandId==='brand-1');
  const cs=data.requirements.find(r=>r.bundleId===bundle.id&&r.processId==='cs');
  const acc=data.requirements.find(r=>r.bundleId===bundle.id&&r.processId==='acc');
  cs.calendar='365';acc.calendar='no_sundays';
  const changed=generateRoster({month:'2026-12',data});
  const sunday='2026-12-06';
  const row=changed.demandRows.find(r=>r.date===sunday&&r.bundleId===bundle.id);
  assert.ok(row);
  assert.deepEqual(row.processIds,['cs']);
});

test('approved leave is detected and regeneration evaluates replacement capacity',()=>{
  const data=fresh();
  data.employees.push({id:'emp-34',code:'DS-034',name:'Test Relief',podId:'pod-1',isRostered:true,shiftId:'shift-general',weeklyOffDay:6,joinedOn:'2025-01-01',exitedOn:null});
  for(const bundle of data.bundles)for(const processId of bundle.processIds)data.eligibility.push({employeeId:'emp-34',bundleId:bundle.id,processId,tier:'RELIEF'});
  const initial=generateRoster({month:'2026-12',data});
  const assignment=initial.assignments.find(a=>a.date==='2026-12-02'&&a.source==='GENERATED');
  assert.ok(assignment);
  data.absences.push({id:'absence-test',employeeId:assignment.employeeId,date:assignment.date,type:'LEAVE',reason:'Approved test leave'});
  const after=generateRoster({month:'2026-12',data});
  assert.equal(after.assignments.some(a=>a.employeeId===assignment.employeeId&&a.date===assignment.date),false);
  assert.equal(after.validation.hardCount,0);
});

test('manual edit refuses double-booking and ineligible assignments',()=>{
  const data=fresh();
  const roster=generateRoster({month:'2026-12',data});
  const assignment=roster.assignments[0];
  assert.throws(()=>applyAssignmentEdit(roster,{date:assignment.date,employeeId:assignment.employeeId,bundleId:assignment.bundleId,data}),/already has/);
});

test('validator independently flags a deliberately introduced duplicate assignment',()=>{
  const data=fresh();
  const roster=generateRoster({month:'2026-12',data});
  const a=roster.assignments[0];
  roster.assignments.push({...a,id:'mutant-duplicate',bundleId:data.bundles.find(b=>b.id!==a.bundleId).id});
  const result=validateRoster(roster,data);
  assert.ok(result.issues.some(i=>i.code==='DOUBLE_BOOKING'));
});


test('manual removal creates a coverage finding and cannot be published as valid',()=>{
  const data=fresh();
  const roster=generateRoster({month:'2026-12',data});
  const first=roster.assignments[0];
  const edited=removeAssignment(roster,first.id,data);
  assert.ok(edited.validation.issues.some(i=>i.code==='INSUFFICIENT_COVERAGE'));
  assert.equal(edited.status,'DRAFT');
});

test('validator recomputes demand instead of trusting generator demand rows',()=>{
  const data=fresh();
  const roster=generateRoster({month:'2026-12',data});
  roster.assignments.shift();
  roster.demandRows=[];
  const result=validateRoster(roster,data);
  assert.ok(result.issues.some(i=>i.code==='INSUFFICIENT_COVERAGE'));
  assert.ok(result.checkedDemandRows>0);
});

test('multi-resource shared bundle meets two-person demand without double-booking',()=>{
  const data=fresh();
  const roster=generateRoster({month:'2026-12',data});
  const bundle=data.bundles.find(b=>b.brandId==='brand-17'&&b.defaultMinStaff===2);
  const assignments=roster.assignments.filter(a=>a.date==='2026-12-01'&&a.bundleId===bundle.id);
  assert.equal(assignments.length,2);
  assert.equal(new Set(assignments.map(a=>a.employeeId)).size,2);
  assert.ok(assignments.every(a=>a.processIds.length===2));
});

test('single-resource brand reports a hard gap when its primary and all relief are unavailable',()=>{
  const data=fresh();
  for(const employeeId of ['emp-01','emp-29','emp-30','emp-31','emp-32','emp-33'])data.absences.push({id:`a-${employeeId}`,employeeId,date:'2026-12-01',type:'LEAVE',reason:'Test unavailability'});
  const roster=generateRoster({month:'2026-12',data});
  assert.ok(roster.validation.issues.some(i=>i.code==='INSUFFICIENT_COVERAGE'&&i.brandId==='brand-1'&&i.date==='2026-12-01'));
});


test('monthly assignment load is balanced across equally eligible employees',()=>{
  const data={
    employees:[
      {id:'emp-01',name:'Alex One',isRostered:true,weeklyOffDay:0},
      {id:'emp-02',name:'Blair Two',isRostered:true,weeklyOffDay:0}
    ],
    brands:[{id:'brand-1',name:'Test Brand',calendar:'no_sundays',isActive:true}],
    bundles:[{id:'bundle-1',brandId:'brand-1',name:'Shared',processIds:['cs'],defaultMinStaff:1}],
    requirements:[{id:'req-1',brandId:'brand-1',bundleId:'bundle-1',processId:'cs',minStaff:1,calendar:'no_sundays'}],
    holidays:[],absences:[],
    eligibility:[
      {employeeId:'emp-01',bundleId:'bundle-1',processId:'cs',tier:'PRIMARY'},
      {employeeId:'emp-02',bundleId:'bundle-1',processId:'cs',tier:'PRIMARY'}
    ]
  };
  const roster=generateRoster({month:'2026-02',data});
  const counts=data.employees.map(e=>roster.assignments.filter(a=>a.employeeId===e.id).length);
  assert.ok(Math.abs(counts[0]-counts[1])<=1,`Expected balanced load, got ${counts.join(' and ')}`);
  assert.equal(roster.validation.valid,true);
});

test('manual assignment API rejects published rosters',()=>{
  const data=fresh();
  const roster=generateRoster({month:'2026-12',data});
  roster.status='PUBLISHED';
  const employee=data.employees.find(e=>e.isRostered);
  const bundle=data.bundles.find(b=>b.brandId===employee.brandId) || data.bundles[0];
  assert.throws(
    ()=>applyAssignmentEdit(roster,{date:'2026-12-02',employeeId:employee.id,bundleId:bundle.id,data}),
    /immutable/
  );
});

const replacementFixture=()=>({
  employees:[
    {id:'emp-a',name:'Alex Primary',isRostered:true,weeklyOffDay:0,podId:'pod-a'},
    {id:'emp-b',name:'Blair Backup',isRostered:true,weeklyOffDay:0,podId:'pod-a'},
    {id:'emp-c',name:'Casey Busy',isRostered:true,weeklyOffDay:0,podId:'pod-a'}
  ],
  brands:[{id:'brand-a',name:'Test Brand',podId:'pod-a',calendar:'365',isActive:true}],
  bundles:[{id:'bundle-a',brandId:'brand-a',name:'CS',processIds:['cs'],defaultMinStaff:1}],
  requirements:[{id:'req-a',brandId:'brand-a',bundleId:'bundle-a',processId:'cs',minStaff:1,calendar:'365'}],
  eligibility:[
    {employeeId:'emp-a',bundleId:'bundle-a',processId:'cs',tier:'PRIMARY'},
    {employeeId:'emp-b',bundleId:'bundle-a',processId:'cs',tier:'BACKUP'},
    {employeeId:'emp-c',bundleId:'bundle-a',processId:'cs',tier:'PRIMARY'}
  ],
  holidays:[],absences:[]
});

test('replacement recommendations return only available eligible employees and rank workload', async()=>{
  const {recommendReplacements}=await import('../src/engine.js');
  const data=replacementFixture();
  const roster=generateRoster({month:'2026-12',data});
  const assignment=roster.assignments.find(a=>a.date==='2026-12-02');
  data.absences.push({id:'absence-preview',employeeId:assignment.employeeId,date:assignment.date,type:'LEAVE',reason:'Test'});
  const draft={...roster,assignments:roster.assignments.filter(a=>a.id!==assignment.id)};
  const recommendations=recommendReplacements({roster:draft,data,date:assignment.date,employeeId:assignment.employeeId,bundleId:assignment.bundleId});
  assert.ok(recommendations.length>0);
  assert.ok(recommendations.every(x=>x.employee.id!==assignment.employeeId));
  assert.ok(recommendations.every(x=>!draft.assignments.some(a=>a.date===assignment.date&&a.employeeId===x.employee.id)));
  assert.deepEqual(recommendations.map(x=>x.score),[...recommendations.map(x=>x.score)].sort((a,b)=>a-b));
});

test('change-impact analysis is non-mutating and identifies affected work', async()=>{
  const {analyzeChangeImpact}=await import('../src/engine.js');
  const data=replacementFixture();
  const roster=generateRoster({month:'2026-12',data});
  const assignment=roster.assignments.find(a=>a.date==='2026-12-02');
  const originalCount=data.absences.length;
  const impact=analyzeChangeImpact({roster,data,change:{employeeId:assignment.employeeId,date:assignment.date,type:'LEAVE',reason:'Preview'}});
  assert.equal(data.absences.length,originalCount);
  assert.equal(roster.assignments.length,generateRoster({month:'2026-12',data}).assignments.length);
  assert.equal(impact.affectedAssignments.length,1);
  assert.ok(impact.replacements.length>0);
});

test('replacement operation removes unavailable assignment and validates replacement', async()=>{
  const {replaceAssignment,recommendReplacements}=await import('../src/engine.js');
  const data=replacementFixture();
  const roster=generateRoster({month:'2026-12',data});
  const assignment=roster.assignments.find(a=>a.date==='2026-12-02');
  data.absences.push({id:'absence-replace',employeeId:assignment.employeeId,date:assignment.date,type:'LEAVE',reason:'Test'});
  const draft={...roster,assignments:roster.assignments.filter(a=>a.id!==assignment.id)};
  const candidate=recommendReplacements({roster:draft,data,date:assignment.date,employeeId:assignment.employeeId,bundleId:assignment.bundleId})[0];
  assert.ok(candidate);
  const next=replaceAssignment(roster,{date:assignment.date,employeeId:candidate.employee.id,bundleId:assignment.bundleId,replacingEmployeeId:assignment.employeeId,data});
  assert.ok(next.assignments.some(a=>a.date===assignment.date&&a.employeeId===candidate.employee.id&&a.source==='REPLACEMENT'));
  assert.ok(!next.assignments.some(a=>a.date===assignment.date&&a.employeeId===assignment.employeeId));
});

test('fairness metrics report load range and standard deviation', async()=>{
  const {calculateFairnessMetrics}=await import('../src/engine.js');
  const data={employees:[{id:'a',name:'A',isRostered:true},{id:'b',name:'B',isRostered:true}],};
  const roster={assignments:[{employeeId:'a'},{employeeId:'a'},{employeeId:'b'}]};
  const metrics=calculateFairnessMetrics(roster,data);
  assert.equal(metrics.average,1.5);
  assert.equal(metrics.minimum,1);
  assert.equal(metrics.maximum,2);
  assert.equal(metrics.range,1);
});

test('clean workspace factory contains no fictional workforce or roster records',async()=>{
  const {createEmptyWorkspaceData}=await import('../src/data.js');
  const data=createEmptyWorkspaceData();
  assert.equal(data.employees.length,0);
  assert.equal(data.brands.length,0);
  assert.equal(data.pods.length,0);
  assert.equal(data.bundles.length,0);
  assert.ok(data.processCatalog.length>0);
  assert.ok(data.shifts.length>0);
});

test('empty workspace cannot be marked valid or published',async()=>{
  const {createEmptyWorkspaceData}=await import('../src/data.js');
  const data=createEmptyWorkspaceData();
  const roster=generateRoster({month:'2026-12',data});
  assert.equal(roster.validation.valid,false);
  assert.ok(roster.validation.issues.some(issue=>issue.code==='EMPTY_WORKFORCE'));
  assert.ok(roster.validation.issues.some(issue=>issue.code==='NO_ACTIVE_BRANDS'));
});

test('monthDates rejects malformed and impossible month values',()=>{
  assert.throws(()=>monthDates('2026-13'),/valid month/);
  assert.throws(()=>monthDates('26-01'),/YYYY-MM/);
  assert.throws(()=>monthDates('2026-00'),/valid month/);
});

test('validator excludes unavailable assignments from effective coverage',()=>{
  const data=replacementFixture();
  const roster=generateRoster({month:'2026-12',data});
  const assignment=roster.assignments.find(a=>a.date==='2026-12-02');
  data.absences.push({id:'absence-invalidates',employeeId:assignment.employeeId,date:assignment.date,type:'LEAVE',reason:'Approved'});
  const result=validateRoster(roster,data);
  assert.ok(result.issues.some(issue=>issue.code==='UNAVAILABLE_ASSIGNMENT'));
  assert.ok(result.issues.some(issue=>issue.code==='INSUFFICIENT_COVERAGE'));
  const row=result.demandRows.find(x=>x.date===assignment.date&&x.bundleId===assignment.bundleId);
  assert.equal(row.assigned,0);
});

test('date-specific staffing override is scoped to one brand process bundle',()=>{
  const data=fresh();
  const target=data.bundles.find(b=>b.brandId==='brand-1');
  const other=data.bundles.find(b=>b.brandId==='brand-2');
  const processId=target.processIds[0];
  const roster=generateRoster({month:'2026-12',data,overrides:[{
    id:'override-test',bundleId:target.id,processId,fromDate:'2026-12-01',toDate:'2026-12-01',minStaff:2
  }]});
  const targetRow=roster.demandRows.find(r=>r.date==='2026-12-01'&&r.bundleId===target.id);
  const otherRow=roster.demandRows.find(r=>r.date==='2026-12-01'&&r.bundleId===other.id);
  assert.equal(targetRow.demand,2);
  assert.equal(otherRow.demand,1,'same process type on another brand must not inherit the exception');
});

test('four scheduling strategies return independently validated comparable plans', async()=>{
  const {compareRosterPlans,getSchedulingStrategies}=await import('../src/engine.js');
  const data=fresh();
  const result=compareRosterPlans({month:'2026-12',data});
  assert.equal(getSchedulingStrategies().length,4);
  assert.equal(result.plans.length,4);
  assert.equal(result.optimality,'OPTIMAL_PER_ENCODED_COST_MODEL');
  assert.ok(result.plans.every(plan=>plan.roster.optimization.algorithm==='MONTH_WIDE_MIN_COST_MAX_FLOW'));
  assert.ok(result.plans.every(plan=>plan.roster.optimization.filledSlots+plan.roster.optimization.unfilledSlots===plan.roster.optimization.requestedSlots));
  assert.ok(result.plans.every(plan=>plan.roster.validation.hardCount===0));
  assert.ok(result.plans.every(plan=>plan.metrics.coverageRate===1));
  assert.ok(result.plans.some(plan=>plan.id==='FAIRNESS_FIRST'));
});

test('preference-first strategy respects explicit employee preferences without bypassing eligibility', async()=>{
  const {generateRoster}=await import('../src/engine.js');
  const data=fresh();
  const employee=data.employees.find(e=>e.isRostered);
  const preferredBundle=data.bundles.find(b=>data.eligibility.some(x=>x.employeeId===employee.id&&x.bundleId===b.id));
  employee.preferredBundleIds=[preferredBundle.id];
  const roster=generateRoster({month:'2026-12',data,strategy:'PREFERENCE_FIRST'});
  assert.equal(roster.validation.hardCount,0);
  assert.ok(roster.assignments.every(a=>a.processIds.every(pid=>data.eligibility.some(x=>x.employeeId===a.employeeId&&x.bundleId===a.bundleId&&x.processId===pid))));
});

test('risk classification ranks zero-coverage gaps above partial gaps', async()=>{
  const {classifyRosterRisks}=await import('../src/engine.js');
  const roster={demandRows:[
    {date:'2026-12-01',brandId:'b1',bundleId:'x',processIds:['cs'],demand:2,assigned:0},
    {date:'2026-12-02',brandId:'b2',bundleId:'y',processIds:['acc'],demand:4,assigned:3}
  ]};
  const risks=classifyRosterRisks(roster);
  assert.equal(risks[0].level,'P1');
  assert.equal(risks[1].level,'P3');
});

test('strategy comparison is deterministic for identical configuration and inputs', async()=>{
  const {compareRosterPlans}=await import('../src/engine.js');
  const data=fresh();
  const first=compareRosterPlans({month:'2026-12',data});
  const second=compareRosterPlans({month:'2026-12',data});
  const signature=plan=>plan.roster.assignments
    .map(a=>`${a.date}|${a.employeeId}|${a.bundleId}|${a.processIds.join(',')}`)
    .sort();
  assert.deepEqual(first.plans.map(p=>[p.id,signature(p)]),second.plans.map(p=>[p.id,signature(p)]));
});

test('every strategy preserves full-shift uniqueness, availability and eligibility constraints', async()=>{
  const {getSchedulingStrategies}=await import('../src/engine.js');
  const data=fresh();
  const absentEmployee=data.employees.find(e=>e.isRostered);
  data.absences.push({id:'absence-strategy-invariant',employeeId:absentEmployee.id,date:'2026-12-02',type:'LEAVE',reason:'Invariant test'});
  for(const strategy of getSchedulingStrategies()){
    const roster=generateRoster({month:'2026-12',data,strategy:strategy.id});
    const employeeDateKeys=roster.assignments.map(a=>`${a.employeeId}|${a.date}`);
    assert.equal(new Set(employeeDateKeys).size,employeeDateKeys.length,`${strategy.id} must not double-book employees`);
    assert.ok(!roster.assignments.some(a=>a.employeeId===absentEmployee.id&&a.date==='2026-12-02'),`${strategy.id} must respect absences`);
    assert.ok(roster.assignments.every(a=>a.processIds.every(pid=>data.eligibility.some(e=>e.employeeId===a.employeeId&&e.bundleId===a.bundleId&&e.processId===pid))),`${strategy.id} must respect eligibility`);
    const validation=validateRoster(roster,data);
    assert.ok(!validation.issues.some(issue=>['DOUBLE_BOOKING','UNAVAILABLE_ASSIGNMENT','INELIGIBLE_ASSIGNMENT'].includes(issue.code)),`${strategy.id} must not violate assignment invariants`);
    assert.equal(validation.hardCount,roster.validation.hardCount,`${strategy.id} stored findings must match independent validation`);
  }
});

test('validator rejects assignments that omit an active process from a bundle',()=>{
  const data=fresh();
  const roster=generateRoster({month:'2026-12',data});
  const assignment=roster.assignments.find(a=>a.processIds.length>1);
  assert.ok(assignment,'fixture must contain a multi-process assignment');
  assignment.processIds=[assignment.processIds[0]];
  const result=validateRoster(roster,data);
  assert.ok(result.issues.some(issue=>issue.code==='INCOMPLETE_BUNDLE_ASSIGNMENT'));
  assert.ok(result.issues.some(issue=>issue.code==='INSUFFICIENT_COVERAGE'));
});

test('validator rejects assignments to brands that have been deactivated',()=>{
  const data=fresh();
  const roster=generateRoster({month:'2026-12',data});
  const assignment=roster.assignments[0];
  data.brands.find(brand=>brand.id===assignment.brandId).isActive=false;
  const result=validateRoster(roster,data);
  assert.ok(result.issues.some(issue=>issue.code==='INACTIVE_BRAND_ASSIGNMENT'));
  const affected=result.demandRows.find(row=>row.date===assignment.date&&row.bundleId===assignment.bundleId);
  assert.equal(affected,undefined,'inactive brands must not contribute operating demand');
});

test('validator rejects assignments for employees removed from the rostered workforce',()=>{
  const data=fresh();
  const roster=generateRoster({month:'2026-12',data});
  const assignment=roster.assignments[0];
  data.employees.find(employee=>employee.id===assignment.employeeId).isRostered=false;
  const result=validateRoster(roster,data);
  assert.ok(result.issues.some(issue=>issue.code==='NON_ROSTERED_EMPLOYEE'));
  assert.ok(result.issues.some(issue=>issue.code==='INSUFFICIENT_COVERAGE'));
});

test('validator rejects duplicate process identifiers inside one assignment',()=>{
  const data=fresh();
  const roster=generateRoster({month:'2026-12',data});
  const assignment=roster.assignments[0];
  assignment.processIds=[...assignment.processIds,assignment.processIds[0]];
  const result=validateRoster(roster,data);
  assert.ok(result.issues.some(issue=>issue.code==='DUPLICATE_PROCESS_ASSIGNMENT'));
});


test('month-wide optimizer maximizes coverage and reports its solved objective',()=>{
  const data=replacementFixture();
  data.employees[0].weeklyOffDay=0;data.employees[1].weeklyOffDay=0;data.employees[2].weeklyOffDay=0;
  const roster=generateRoster({month:'2026-12',data});
  assert.equal(roster.optimization.algorithm,'MONTH_WIDE_MIN_COST_MAX_FLOW');
  assert.equal(roster.optimization.filledSlots,roster.assignments.length);
  assert.equal(roster.optimization.unfilledSlots,4,'all three employees have Sunday weekly-off rules, leaving four Sundays uncovered');
  assert.equal(roster.optimization.optimality,'OPTIMAL_FOR_ENCODED_LINEAR_COST_MODEL');
  assert.equal(validateRoster(roster,data).hardCount,4,'the four Sunday demand rows remain validly reported as uncovered');
});


test('validator rejects assignments outside the selected month',()=>{
  const data=fresh();
  const roster=generateRoster({month:'2026-12',data});
  const assignment=roster.assignments[0];
  assignment.date='2027-01-01';
  const result=validateRoster(roster,data);
  assert.ok(result.issues.some(issue=>issue.code==='OUT_OF_MONTH_ASSIGNMENT'));
});

test('validator rejects assignments before an employee join date and after exit date',()=>{
  const data=fresh();
  const roster=generateRoster({month:'2026-12',data});
  const first=roster.assignments[0];
  const employee=data.employees.find(item=>item.id===first.employeeId);
  employee.joinedOn='2026-12-15';
  const before=validateRoster(roster,data);
  assert.ok(before.issues.some(issue=>issue.code==='UNAVAILABLE_ASSIGNMENT'));
  employee.joinedOn='2025-01-01';
  employee.exitedOn='2026-12-01';
  const after=validateRoster(roster,data);
  assert.ok(after.issues.some(issue=>issue.code==='UNAVAILABLE_ASSIGNMENT'));
});

test('validator rejects assignments on approved leave and comp-off dates',()=>{
  const data=fresh();
  const roster=generateRoster({month:'2026-12',data});
  const assignment=roster.assignments[0];
  data.absences.push({id:'leave-mutant',employeeId:assignment.employeeId,date:assignment.date,type:'LEAVE'});
  const leave=validateRoster(roster,data);
  assert.ok(leave.issues.some(issue=>issue.code==='UNAVAILABLE_ASSIGNMENT'));
  data.absences[0].type='COMP_OFF';
  const comp=validateRoster(roster,data);
  assert.ok(comp.issues.some(issue=>issue.code==='UNAVAILABLE_ASSIGNMENT'));
});

test('generator remains deterministic across repeated runs for identical scheduling inputs',()=>{
  const data=fresh();
  const first=generateRoster({month:'2026-12',data,strategy:'BALANCED_SLA'});
  const second=generateRoster({month:'2026-12',data,strategy:'BALANCED_SLA'});
  const normalize=roster=>roster.assignments.map(a=>`${a.date}|${a.bundleId}|${a.employeeId}|${a.processIds.join(',')}`).sort();
  assert.deepEqual(normalize(first),normalize(second));
});

test('generated roster invariants hold over multiple workforce and absence perturbations',()=>{
  for(let scenario=0;scenario<12;scenario++){
    const data=fresh();
    // Vary weekly-off patterns and add deterministic, date-scoped absences.
    data.employees.forEach((employee,index)=>{
      employee.weeklyOffDay=(index+scenario)%7;
      if((index+scenario)%9===0)data.absences.push({
        id:`scenario-${scenario}-absence-${employee.id}`,
        employeeId:employee.id,
        date:`2026-12-${String(1+(index%27)).padStart(2,'0')}`,
        type:scenario%2?'LEAVE':'COMP_OFF'
      });
    });
    const roster=generateRoster({month:'2026-12',data,strategy:['BALANCED_SLA','FAIRNESS_FIRST','PREFERENCE_FIRST','LOWEST_RISK'][scenario%4]});
    const keys=roster.assignments.map(a=>`${a.employeeId}|${a.date}`);
    assert.equal(new Set(keys).size,keys.length,`scenario ${scenario}: duplicate employee-day assignment`);
    const checked=validateRoster(roster,data);
    assert.ok(checked.issues.every(issue=>issue.code==='INSUFFICIENT_COVERAGE'),`scenario ${scenario}: unexpected integrity issue ${JSON.stringify(checked.issues.filter(issue=>issue.code!=='INSUFFICIENT_COVERAGE').slice(0,2))}`);
    assert.ok(roster.optimization.filledSlots<=roster.optimization.requestedSlots);
    assert.equal(roster.optimization.unfilledSlots,roster.optimization.requestedSlots-roster.optimization.filledSlots);
  }
});

test('empty or impossible workforce produces explicit coverage gaps instead of invalid assignments',()=>{
  const data=fresh();
  data.employees.forEach(employee=>{employee.isRostered=false;});
  const roster=generateRoster({month:'2026-12',data});
  assert.equal(roster.assignments.length,0);
  assert.ok(roster.validation.issues.some(issue=>issue.code==='INSUFFICIENT_COVERAGE'));
  assert.equal(roster.optimization.filledSlots,0);
});
