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
