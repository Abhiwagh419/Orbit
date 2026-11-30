export function monthDates(month){
  const [y,m]=month.split('-').map(Number); const count=new Date(y,m,0).getDate();
  return Array.from({length:count},(_,i)=>`${month}-${String(i+1).padStart(2,'0')}`);
}
const weekday = date => new Date(`${date}T12:00:00`).getDay();
const isSunday = date => weekday(date)===0;
const isPublicHoliday = (date,holidays) => holidays.some(h=>h.date===date);
function processOperates(brand,date,holidays,calendar=brand.calendar){
  const holiday=isPublicHoliday(date,holidays), sunday=isSunday(date);
  switch(calendar){
    case '365': return true;
    case 'no_sundays': return !sunday;
    case 'no_public_holidays': return !holiday;
    case 'no_sundays_holidays': return !sunday&&!holiday;
    default:return true;
  }
}
function getDemand(bundle,brand,date,data,overrideMap){
  const activeProcesses=bundle.processIds.filter(pid=>{
    const pOverride=overrideMap.get(`${pid}|${date}`);
    if(pOverride?.isOperating===false)return false;
    if(pOverride?.isOperating===true)return true;
    const req=data.requirements?.find(r=>r.bundleId===bundle.id&&r.processId===pid);
    return processOperates(brand,date,data.holidays,req?.calendar??brand.calendar);
  });
  if(!activeProcesses.length)return {activeProcesses,demand:0};
  const demands=activeProcesses.map(pid=>overrideMap.get(`${pid}|${date}`)?.minStaff ?? data.requirements?.find(r=>r.bundleId===bundle.id&&r.processId===pid)?.minStaff ?? bundle.defaultMinStaff);
  return {activeProcesses,demand:Math.max(...demands)};
}
function buildOverrideMap(overrides=[]){
  const map=new Map();
  for(const o of overrides){
    const start=new Date(`${o.fromDate}T12:00:00`),end=new Date(`${o.toDate}T12:00:00`);
    for(let d=new Date(start);d<=end;d.setDate(d.getDate()+1)){
      const date=`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
      map.set(`${o.processId}|${date}`,{isOperating:o.isOperating,minStaff:o.minStaff});
    }
  }
  return map;
}
function employeeUnavailable(employee,date,data){
  if(employee.exitedOn&&date>employee.exitedOn)return 'EXITED';
  if(employee.joinedOn&&date<employee.joinedOn)return 'NOT_JOINED';
  if(employee.weeklyOffDay===weekday(date))return 'WEEKLY_OFF';
  const absence=data.absences.find(a=>a.employeeId===employee.id&&a.date===date);
  if(absence)return absence.type;
  return null;
}
function candidateRank(employee,slot,data,dayLoad){
  const tiers=data.eligibility.filter(e=>e.employeeId===employee.id&&e.bundleId===slot.bundle.id&&slot.activeProcesses.includes(e.processId)).map(e=>e.tier);
  if(!tiers.length)return 999;
  const tier=tiers.includes('PRIMARY')?0:tiers.includes('BACKUP')?1:2;
  return tier*100+dayLoad.get(employee.id)*10+(Number(employee.id.split('-')[1])||0)/100;
}
function maximumMatching(slots,candidates){
  const order=slots.map((slot,i)=>({slot,i,choices:candidates[i]})).sort((a,b)=>a.choices.length-b.choices.length||b.slot.priority-a.slot.priority);
  const employeeToSlot=new Map(),slotToEmployee=new Map();
  function augment(item,seen){
    for(const employee of item.choices){
      if(seen.has(employee.id))continue; seen.add(employee.id);
      const previous=employeeToSlot.get(employee.id);
      if(!previous||augment(previous,seen)){
        employeeToSlot.set(employee.id,item);slotToEmployee.set(item.i,employee);return true;
      }
    }
    return false;
  }
  for(const item of order)augment(item,new Set());
  return slotToEmployee;
}
export function generateRoster({month,data,overrides=[]}){
  const dates=monthDates(month),overrideMap=buildOverrideMap(overrides),assignments=[],dayMarks=[],demandRows=[],issues=[];
  const employees=data.employees.filter(e=>e.isRostered);
  const bundles=data.bundles.filter(b=>data.brands.some(br=>br.id===b.brandId&&br.isActive));
  for(const date of dates){
    for(const employee of employees){
      const unavailable=employeeUnavailable(employee,date,data);
      if(unavailable)dayMarks.push({employeeId:employee.id,date,status:unavailable});
    }
    const slots=[];
    for(const bundle of bundles){
      const brand=data.brands.find(b=>b.id===bundle.brandId); if(!brand)continue;
      const {activeProcesses,demand}=getDemand(bundle,brand,date,data,overrideMap);
      if(!demand)continue;
      const row={date,brandId:brand.id,bundleId:bundle.id,processIds:activeProcesses,demand,assigned:0};demandRows.push(row);
      for(let n=0;n<demand;n++)slots.push({bundle,brand,activeProcesses,slotNo:n+1,priority:demand*10+activeProcesses.length});
    }
    const available=employees.filter(e=>!employeeUnavailable(e,date,data));
    const candidates=slots.map(slot=>available.filter(e=>slot.activeProcesses.every(pid=>data.eligibility.some(el=>el.employeeId===e.id&&el.bundleId===slot.bundle.id&&el.processId===pid))).sort((a,b)=>candidateRank(a,slot,data,new Map())-candidateRank(b,slot,data,new Map())));
    const matched=maximumMatching(slots,candidates);
    for(const [slotIndex,employee] of matched){
      const slot=slots[slotIndex];
      assignments.push({id:`${date}:${slot.bundle.id}:${employee.id}`,date,employeeId:employee.id,brandId:slot.brand.id,bundleId:slot.bundle.id,processIds:slot.activeProcesses,slotNo:slot.slotNo,locked:false,source:'GENERATED'});
      const row=demandRows.find(r=>r.date===date&&r.bundleId===slot.bundle.id); if(row)row.assigned++;
    }
    for(let i=0;i<slots.length;i++)if(!matched.has(i)){
      const slot=slots[i],row=demandRows.find(r=>r.date===date&&r.bundleId===slot.bundle.id);
      issues.push({severity:'HARD',code:'COVERAGE_GAP',date,brandId:slot.brand.id,bundleId:slot.bundle.id,processIds:slot.activeProcesses,message:`${slot.brand.name}: ${slot.activeProcesses.join(', ')} needs ${row?.demand??1} staff; only ${row?.assigned??0} assigned.`});
    }
  }
  // Weekly-off consistency is explicit: each rostered employee has one configured weekday off in every ISO week.
  const roster={id:`draft-${month}`,month,status:'DRAFT',assignments,dayMarks,demandRows,issues,createdAt:new Date().toISOString(),version:1,overrides};
  const validation=validateRoster(roster,data);
  roster.issues=validation.issues;roster.validation=validation;roster.demandRows=validation.demandRows;
  return roster;
}
export function validateRoster(roster,data){
  const issues=[],employees=new Map(data.employees.map(e=>[e.id,e])),brands=new Map(data.brands.map(b=>[b.id,b])),bundles=new Map(data.bundles.map(b=>[b.id,b])),overrideMap=buildOverrideMap(roster.overrides||[]),monthSet=new Set(monthDates(roster.month));
  const assignedByDay=new Set(),coverage=new Map(),expectedDemandRows=[];
  // Recompute operating demand from configuration; do not trust the generator's cached demand rows.
  for(const date of monthDates(roster.month))for(const bundle of bundles.values()){
    const brand=brands.get(bundle.brandId);if(!brand||!brand.isActive)continue;
    const {activeProcesses,demand}=getDemand(bundle,brand,date,data,overrideMap);
    if(demand>0)expectedDemandRows.push({date,brandId:brand.id,bundleId:bundle.id,processIds:activeProcesses,demand,assigned:0});
  }
  for(const a of roster.assignments){
    const key=`${a.employeeId}|${a.date}`;
    if(assignedByDay.has(key))issues.push({severity:'HARD',code:'DOUBLE_BOOKING',date:a.date,employeeId:a.employeeId,message:`${employees.get(a.employeeId)?.name??a.employeeId} has more than one full-shift assignment.`});
    assignedByDay.add(key);
    const employee=employees.get(a.employeeId);
    if(!employee)issues.push({severity:'HARD',code:'UNKNOWN_EMPLOYEE',date:a.date,message:`Assignment references an unknown employee.`});
    else {const unavailable=employeeUnavailable(employee,a.date,data);if(unavailable)issues.push({severity:'HARD',code:'UNAVAILABLE_ASSIGNMENT',date:a.date,employeeId:a.employeeId,message:`${employee.name} is assigned despite ${unavailable.toLowerCase().replace('_',' ')}.`});}
    const bundle=bundles.get(a.bundleId),brand=brands.get(a.brandId);
    if(!monthSet.has(a.date))issues.push({severity:'HARD',code:'OUT_OF_MONTH_ASSIGNMENT',date:a.date,employeeId:a.employeeId,message:`Assignment is outside the selected roster month.`});
    if(!bundle||!brand||bundle.brandId!==a.brandId||!a.processIds.length||!a.processIds.every(p=>bundle.processIds.includes(p)&&data.eligibility.some(e=>e.employeeId===a.employeeId&&e.bundleId===a.bundleId&&e.processId===p)))issues.push({severity:'HARD',code:'INELIGIBLE_ASSIGNMENT',date:a.date,employeeId:a.employeeId,message:`Employee is not eligible for every process in this assignment.`});
    else {const active=getDemand(bundle,brand,a.date,data,overrideMap).activeProcesses;if(!a.processIds.every(p=>active.includes(p)))issues.push({severity:'HARD',code:'CLOSED_PROCESS_ASSIGNMENT',date:a.date,employeeId:a.employeeId,message:`Assignment includes a process that is not operating on this date.`});}
    for(const p of a.processIds){const k=`${a.date}|${a.bundleId}|${p}`;coverage.set(k,(coverage.get(k)||0)+1);}
  }
  for(const row of expectedDemandRows){
    const counts=row.processIds.map(p=>coverage.get(`${row.date}|${row.bundleId}|${p}`)||0);
    row.assigned=counts.length?Math.min(...counts):0;
    for(let i=0;i<row.processIds.length;i++){const p=row.processIds[i],count=counts[i];if(count<row.demand)issues.push({severity:'HARD',code:'INSUFFICIENT_COVERAGE',date:row.date,brandId:row.brandId,bundleId:row.bundleId,processId:p,message:`${brands.get(row.brandId)?.name??row.brandId} · ${p.toUpperCase()} has ${count}/${row.demand} required staff.`});}
  }
  const dateSet=new Set(roster.demandRows.map(r=>r.date));
  for(const employee of data.employees.filter(e=>e.isRostered)){
    for(const date of monthDates(roster.month)){
      if(employeeUnavailable(employee,date,data)==='WEEKLY_OFF'&&assignedByDay.has(`${employee.id}|${date}`))issues.push({severity:'HARD',code:'WEEKLY_OFF_CONFLICT',date,employeeId:employee.id,message:`${employee.name} is scheduled on their weekly off.`});
    }
  }
  const unique=[];const seen=new Set();for(const issue of issues){const k=[issue.code,issue.date,issue.employeeId,issue.bundleId,issue.processId].join('|');if(!seen.has(k)){seen.add(k);unique.push(issue);}}
  return {valid:unique.length===0,hardCount:unique.length,issues:unique,checkedAssignments:roster.assignments.length,checkedDemandRows:expectedDemandRows.length,demandRows:expectedDemandRows};
}
export function applyAssignmentEdit(roster,{date,employeeId,bundleId,data}){
  const next=structuredClone(roster);const employee=data.employees.find(e=>e.id===employeeId),bundle=data.bundles.find(b=>b.id===bundleId),brand=data.brands.find(b=>b.id===bundle?.brandId);
  if(!employee||!bundle||!brand)throw new Error('Select a valid employee and process bundle.');
  const unavailable=employeeUnavailable(employee,date,data);if(unavailable)throw new Error(`${employee.name} is unavailable: ${unavailable.toLowerCase().replace('_',' ')}.`);
  if(next.assignments.some(a=>a.date===date&&a.employeeId===employeeId))throw new Error(`${employee.name} already has a full-shift assignment on this date.`);
  const active=getDemand(bundle,brand,date,data,buildOverrideMap(roster.overrides||[])).activeProcesses;
  if(!active.length)throw new Error('This process bundle is not operating on the selected date.');
  if(!active.every(pid=>data.eligibility.some(e=>e.employeeId===employeeId&&e.bundleId===bundleId&&e.processId===pid)))throw new Error('This employee is not eligible for every active process in this bundle.');
  next.assignments.push({id:`${date}:${bundleId}:${employeeId}:manual`,date,employeeId,brandId:brand.id,bundleId,processIds:active,slotNo:99,locked:true,source:'MANUAL'});
  for(const row of next.demandRows.filter(r=>r.date===date&&r.bundleId===bundleId)) row.assigned=next.assignments.filter(a=>a.date===date&&a.bundleId===bundleId&&row.processIds.some(p=>a.processIds.includes(p))).length;
  next.validation=validateRoster(next,data);next.issues=next.validation.issues;next.demandRows=next.validation.demandRows;next.version++;
  return next;
}
export function rosterSummary(roster){
  const hard=roster.validation?.hardCount??roster.issues?.length??0;
  return {assignments:roster.assignments.length,required:roster.demandRows.reduce((s,r)=>s+r.demand,0),covered:roster.demandRows.reduce((s,r)=>s+Math.min(r.assigned,r.demand),0),gaps:roster.demandRows.filter(r=>r.assigned<r.demand).length,hardIssues:hard};
}

export function removeAssignment(roster,assignmentId,data){
  if(roster.status==='PUBLISHED')throw new Error('Published rosters are immutable.');
  const target=roster.assignments.find(a=>a.id===assignmentId);
  if(!target)throw new Error('Assignment no longer exists.');
  const next=structuredClone(roster);
  next.assignments=next.assignments.filter(a=>a.id!==assignmentId);
  for(const row of next.demandRows.filter(r=>r.date===target.date&&r.bundleId===target.bundleId)){
    row.assigned=next.assignments.filter(a=>a.date===row.date&&a.bundleId===row.bundleId&&row.processIds.some(p=>a.processIds.includes(p))).length;
  }
  next.version++;
  next.validation=validateRoster(next,data);next.issues=next.validation.issues;next.demandRows=next.validation.demandRows;
  return next;
}
