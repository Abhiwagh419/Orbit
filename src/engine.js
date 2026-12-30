export function monthDates(month){
  if(typeof month!=='string'||!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))throw new Error('Month must use YYYY-MM format with a valid month.');
  const [y,m]=month.split('-').map(Number);if(y<2000||y>2100)throw new Error('Roster year must be between 2000 and 2100.');
  const count=new Date(y,m,0).getDate();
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
    const pOverride=overrideMap.get(`${bundle.id}|${pid}|${date}`)??overrideMap.get(`*|${pid}|${date}`);
    if(pOverride?.isOperating===false)return false;
    if(pOverride?.isOperating===true)return true;
    const req=data.requirements?.find(r=>r.bundleId===bundle.id&&r.processId===pid);
    return processOperates(brand,date,data.holidays,req?.calendar??brand.calendar);
  });
  if(!activeProcesses.length)return {activeProcesses,demand:0};
  const demands=activeProcesses.map(pid=>(overrideMap.get(`${bundle.id}|${pid}|${date}`)??overrideMap.get(`*|${pid}|${date}`))?.minStaff ?? data.requirements?.find(r=>r.bundleId===bundle.id&&r.processId===pid)?.minStaff ?? bundle.defaultMinStaff);
  return {activeProcesses,demand:Math.max(...demands)};
}
function buildOverrideMap(overrides=[]){
  const map=new Map();
  for(const o of overrides){
    const start=new Date(`${o.fromDate}T12:00:00`),end=new Date(`${o.toDate}T12:00:00`);
    for(let d=new Date(start);d<=end;d.setDate(d.getDate()+1)){
      const date=`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
      map.set(`${o.bundleId??'*'}|${o.processId}|${date}`,{isOperating:o.isOperating,minStaff:o.minStaff});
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
function dayLimit(data){const n=data.settings?.maxConsecutiveDays;return Number.isInteger(n)&&n>=1&&n<=31?n:null;}
function paidMinutes(data,employee){return data.shifts?.find(s=>s.id===employee?.shiftId)?.paidMinutes;}
// Actual rest between shifts. Neighbouring published months keep the times stamped at publication.
export function restViolations(data,assignments){
  const need=data.settings?.minRestHours*60,month=assignments[0]?.date.slice(0,7),found=[];
  if(!(need>0)||!month)return found;
  const mins=t=>Number(t.slice(0,2))*60+Number(t.slice(3,5)),people=new Map(data.employees.map(e=>[e.id,e])),rows=new Map();
  const add=(a,current)=>{const times=(!current&&a.shift)||data.shifts?.find(s=>s.id===people.get(a.employeeId)?.shiftId);if(!times?.start||!times?.end)return;
    const start=Date.parse(`${a.date}T00:00:00Z`)/60000+mins(times.start);
    (rows.get(a.employeeId)??rows.set(a.employeeId,[]).get(a.employeeId)).push({date:a.date,current,start,end:start+(mins(times.end)-mins(times.start)+1440)%1440});};
  for(const a of assignments)add(a,true);
  for(const a of data.neighbours??[])if(!a.date.startsWith(month))add(a,false);
  for(const [employeeId,list] of rows){
    let last;
    for(const next of list.sort((a,b)=>a.start-b.start)){
      if(last&&(last.current||next.current)&&next.start-last.end<need){
        found.push({employeeId,date:next.current?next.date:last.date,hours:(next.start-last.end)/60});
        if(next.current)continue;
      }
      last=next;
    }
  }
  return found;
}
const breaksRest=(data,assignments,employeeId,date)=>restViolations(data,[...assignments.filter(a=>a.employeeId===employeeId&&a.date!==date),{employeeId,date}]).some(v=>Math.abs(Date.parse(v.date)-Date.parse(date))<=864e5);
function runThrough(assignments,employeeId,date){
  const worked=new Set(assignments.filter(a=>a.employeeId===employeeId).map(a=>a.date));
  const step=(d,n)=>new Date(Date.parse(`${d}T12:00:00Z`)+n*864e5).toISOString().slice(0,10);
  let run=1;for(const n of [-1,1])for(let d=step(date,n);worked.has(d);d=step(d,n))run++;
  return run;
}
export function limitChangeBlocked(roster,limit){return roster?.status==='PUBLISHED'&&limit!=null&&roster.assignments.some(a=>runThrough(roster.assignments,a.employeeId,a.date)>limit);}
function addFlowEdge(graph,from,to,capacity,cost){
  const forward={to,rev:graph[to].length,cap:capacity,cost,initialCap:capacity};
  const reverse={to:from,rev:graph[from].length,cap:0,cost:-cost,initialCap:0};
  graph[from].push(forward);graph[to].push(reverse);return forward;
}

// Find the best set of assignments for the whole month.
function optimizeMonthAssignments(slots,employees,data,strategy){
  if(!slots.length||!employees.length)return {matches:[],flow:0,cost:0};
  const candidatesByDay=new Map();
  for(const slot of slots){let ids=candidatesByDay.get(slot.date);if(!ids){ids=new Set();candidatesByDay.set(slot.date,ids);}for(const employee of slot.candidates)ids.add(employee.id);}
  const employeeDays=[];
  for(const [date,ids] of candidatesByDay)for(const employee of employees)if(ids.has(employee.id))employeeDays.push({date,employee});
  const employeeDayIndex=new Map(employeeDays.map((item,index)=>[`${item.date}|${item.employee.id}`,index]));
  const maxLoad=Math.min(slots.length,new Set(slots.map(slot=>slot.date)).size);
  const source=0,slotStart=1,dayInStart=slotStart+slots.length,dayOutStart=dayInStart+employeeDays.length,unitStart=dayOutStart+employeeDays.length;
  const unitCount=employees.length*maxLoad,sink=unitStart+unitCount,nodeCount=sink+1;
  const graph=Array.from({length:nodeCount},()=>[]),unitNode=(employeeIndex,unit)=>unitStart+employeeIndex*maxLoad+unit;
  const employeeIndex=new Map(employees.map((employee,index)=>[employee.id,index]));
  const candidateEdges=[];
  slots.forEach((slot,index)=>{
    const slotNode=slotStart+index;addFlowEdge(graph,source,slotNode,1,0);
    for(const employee of slot.candidates){
      const dayIndex=employeeDayIndex.get(`${slot.date}|${employee.id}`);if(dayIndex===undefined)continue;
      const tiers=slot.activeProcesses.map(pid=>data.eligibility.find(e=>e.employeeId===employee.id&&e.bundleId===slot.bundle.id&&e.processId===pid)?.tier??'RELIEF');
      const tier=tiers.includes('PRIMARY')?0:tiers.includes('BACKUP')?1:2;
      const samePod=employee.podId===slot.brand.podId;
      const preferred=(employee.preferredBundleIds||[]).includes(slot.bundle.id)||(employee.preferredBrandIds||[]).includes(slot.brand.id);
      let penalty;
      if(strategy==='LOWEST_RISK')penalty=tier*100000+(!samePod?10000:0)+(!preferred?100:0);
      else if(strategy==='PREFERENCE_FIRST')penalty=(!preferred?100000:0)+tier*10000+(!samePod?100:0);
      else if(strategy==='FAIRNESS_FIRST')penalty=tier*1000+(!samePod?100:0)+(!preferred?10:0);
      else penalty=tier*100000+(!samePod?10000:0)+(!preferred?100:0);
      const edge=addFlowEdge(graph,slotNode,dayInStart+dayIndex,1,penalty+((employeeIndex.get(employee.id)||0)%97));
      candidateEdges.push({edge,slotIndex:index,employee});
    }
  });
  employeeDays.forEach((item,index)=>{
    addFlowEdge(graph,dayInStart+index,dayOutStart+index,1,0);
    const eIndex=employeeIndex.get(item.employee.id);
    for(let unit=0;unit<maxLoad;unit++)addFlowEdge(graph,dayOutStart+index,unitNode(eIndex,unit),1,0);
  });
  // Each further day costs in proportion to the shift's paid time, so paid hours balance. Equal or unknown lengths behave as before.
  const paid=employees.map(e=>paidMinutes(data,e)),known=paid.filter(m=>m>0);
  const reference=known.reduce((sum,m)=>sum+m,0)/(known.length||1);
  employees.forEach((employee,eIndex)=>{
    const weight=paid[eIndex]>0?paid[eIndex]/reference:1;
    for(let unit=0;unit<maxLoad;unit++)addFlowEdge(graph,unitNode(eIndex,unit),sink,1,Math.round(unit*250*weight));
  });

  // Use shortest paths to add assignments while keeping the costs valid.
  const potential=Array(nodeCount).fill(0);let flow=0,totalCost=0;
  const push=(heap,item)=>{heap.push(item);let i=heap.length-1;while(i>0){const parent=(i-1)>>1;if(heap[parent][0]<=item[0])break;heap[i]=heap[parent];i=parent;}heap[i]=item;};
  const pop=heap=>{const root=heap[0],last=heap.pop();if(heap.length){let i=0;while(true){let child=i*2+1;if(child>=heap.length)break;if(child+1<heap.length&&heap[child+1][0]<heap[child][0])child++;if(heap[child][0]>=last[0])break;heap[i]=heap[child];i=child;}heap[i]=last;}return root;};
  while(true){
    const dist=Array(nodeCount).fill(Infinity),prevNode=Array(nodeCount).fill(-1),prevEdge=Array(nodeCount).fill(-1),heap=[];
    dist[source]=0;push(heap,[0,source]);
    while(heap.length){
      const [distance,node]=pop(heap);if(distance!==dist[node])continue;if(node===sink)break;
      for(let edgeIndex=0;edgeIndex<graph[node].length;edgeIndex++){
        const edge=graph[node][edgeIndex];if(edge.cap<=0)continue;
        const next=distance+edge.cost+potential[node]-potential[edge.to];
        if(next<dist[edge.to]){dist[edge.to]=next;prevNode[edge.to]=node;prevEdge[edge.to]=edgeIndex;push(heap,[next,edge.to]);}
      }
    }
    if(!Number.isFinite(dist[sink]))break;
    for(let node=0;node<nodeCount;node++)if(Number.isFinite(dist[node]))potential[node]+=dist[node];
    for(let node=sink;node!==source;node=prevNode[node]){const edge=graph[prevNode[node]][prevEdge[node]];edge.cap--;graph[node][edge.rev].cap++;}
    flow++;totalCost+=potential[sink];
  }
  const matches=[];
  for(const item of candidateEdges)if(item.edge.initialCap===1&&item.edge.cap===0)matches.push({slot:slots[item.slotIndex],employee:item.employee});
  return {matches,flow,cost:totalCost};
}

export function generateRoster({month,data,overrides=[],strategy='BALANCED_SLA'}){
  const dates=monthDates(month),overrideMap=buildOverrideMap(overrides),assignments=[],dayMarks=[],demandRows=[],issues=[];
  const employees=data.employees.filter(e=>e.isRostered),bundles=data.bundles.filter(b=>data.brands.some(br=>br.id===b.brandId&&br.isActive)),slots=[];
  for(const date of dates){
    for(const employee of employees){const unavailable=employeeUnavailable(employee,date,data);if(unavailable)dayMarks.push({employeeId:employee.id,date,status:unavailable});}
    for(const bundle of bundles){
      const brand=data.brands.find(b=>b.id===bundle.brandId);if(!brand)continue;
      const {activeProcesses,demand}=getDemand(bundle,brand,date,data,overrideMap);if(!demand)continue;
      const row={date,brandId:brand.id,bundleId:bundle.id,processIds:activeProcesses,demand,assigned:0};demandRows.push(row);
      const candidates=employees.filter(employee=>!employeeUnavailable(employee,date,data)&&activeProcesses.every(pid=>data.eligibility.some(el=>el.employeeId===employee.id&&el.bundleId===bundle.id&&el.processId===pid)));
      for(let n=0;n<demand;n++)slots.push({date,bundle,brand,activeProcesses,slotNo:n+1,candidates,priority:demand*10+activeProcesses.length});
    }
  }
  let optimized=optimizeMonthAssignments(slots,employees,data,strategy),limited=false;
  // Block each day that breaks the run limit, then solve again. Every pass removes candidates, so it ends.
  for(;;){
    const banned=new Set();
    for(const {id} of employees){const limit=dayLimit(data);if(!limit)continue;
      const worked=new Set(optimized.matches.filter(m=>m.employee.id===id).map(m=>m.slot.date));
      let run=0;for(const date of dates){run=worked.has(date)?run+1:0;if(run>limit){banned.add(`${id}|${date}`);run=0;}}
    }
    for(const v of restViolations(data,optimized.matches.map(m=>({employeeId:m.employee.id,date:m.slot.date}))))banned.add(`${v.employeeId}|${v.date}`);
    if(!banned.size)break;
    limited=true;
    for(const slot of slots)slot.candidates=slot.candidates.filter(e=>!banned.has(`${e.id}|${slot.date}`));
    optimized=optimizeMonthAssignments(slots,employees,data,strategy);
  }
  const demandRowByKey=new Map(demandRows.map(row=>[`${row.date}|${row.bundleId}`,row]));
  for(const {slot,employee} of optimized.matches){
    assignments.push({id:`${slot.date}:${slot.bundle.id}:${employee.id}`,date:slot.date,employeeId:employee.id,brandId:slot.brand.id,bundleId:slot.bundle.id,processIds:slot.activeProcesses,slotNo:slot.slotNo,locked:false,source:'GENERATED'});
    const row=demandRowByKey.get(`${slot.date}|${slot.bundle.id}`);if(row)row.assigned++;
  }
  for(const row of demandRows)if(row.assigned<row.demand)issues.push({severity:'HARD',code:'COVERAGE_GAP',date:row.date,brandId:row.brandId,bundleId:row.bundleId,processIds:row.processIds,message:`${data.brands.find(brand=>brand.id===row.brandId)?.name??row.brandId}: ${row.processIds.join(', ')} needs ${row.demand} staff; only ${row.assigned} assigned.`});
  const roster={id:`draft-${month}`,month,status:'DRAFT',strategy,assignments,dayMarks,demandRows,issues,createdAt:new Date().toISOString(),version:1,overrides,optimization:{algorithm:'MONTH_WIDE_MIN_COST_MAX_FLOW',objective:'MAXIMUM_COVERAGE_THEN_ELIGIBILITY_RISK_AND_CONVEX_MONTHLY_LOAD',filledSlots:optimized.flow,requestedSlots:slots.length,unfilledSlots:slots.length-optimized.flow,objectiveCost:optimized.cost,optimality:limited?'HEURISTIC_UNDER_CONSECUTIVE_DAY_LIMIT':'OPTIMAL_FOR_ENCODED_LINEAR_COST_MODEL'}};
  const validation=validateRoster(roster,data);roster.issues=validation.issues;roster.validation=validation;roster.demandRows=validation.demandRows;
  return roster;
}

export function validateRoster(roster,data){
  const issues=[],employees=new Map(data.employees.map(e=>[e.id,e])),brands=new Map(data.brands.map(b=>[b.id,b])),bundles=new Map(data.bundles.map(b=>[b.id,b])),overrideMap=buildOverrideMap(roster.overrides||[]),monthSet=new Set(monthDates(roster.month));
  if(!data.employees.some(employee=>employee.isRostered))issues.push({severity:'HARD',code:'EMPTY_WORKFORCE',message:'Add at least one rostered employee before validating or publishing.'});
  if(!data.brands.some(brand=>brand.isActive))issues.push({severity:'HARD',code:'NO_ACTIVE_BRANDS',message:'Add or activate at least one brand before validating or publishing.'});
  const assignedByDay=new Set(),coverage=new Map(),expectedDemandRows=[];
  // Work out the required staff again from the current settings.
  for(const date of monthDates(roster.month))for(const bundle of bundles.values()){
    const brand=brands.get(bundle.brandId);if(!brand||!brand.isActive)continue;
    const {activeProcesses,demand}=getDemand(bundle,brand,date,data,overrideMap);
    if(demand>0)expectedDemandRows.push({date,brandId:brand.id,bundleId:bundle.id,processIds:activeProcesses,demand,assigned:0});
  }
  for(const a of roster.assignments){
    let assignmentValid=true;
    const key=`${a.employeeId}|${a.date}`;
    if(assignedByDay.has(key)){issues.push({severity:'HARD',code:'DOUBLE_BOOKING',date:a.date,employeeId:a.employeeId,message:`${employees.get(a.employeeId)?.name??a.employeeId} has more than one full-shift assignment.`});assignmentValid=false;}
    assignedByDay.add(key);
    const employee=employees.get(a.employeeId);
    if(!employee){issues.push({severity:'HARD',code:'UNKNOWN_EMPLOYEE',date:a.date,message:`Assignment references an unknown employee.`});assignmentValid=false;}
    else if(!employee.isRostered){issues.push({severity:'HARD',code:'NON_ROSTERED_EMPLOYEE',date:a.date,employeeId:a.employeeId,message:`${employee.name} is not active in the rostered workforce.`});assignmentValid=false;}
    else {const unavailable=employeeUnavailable(employee,a.date,data);if(unavailable){issues.push({severity:'HARD',code:'UNAVAILABLE_ASSIGNMENT',date:a.date,employeeId:a.employeeId,message:`${employee.name} is assigned despite ${unavailable.toLowerCase().replace('_',' ')}.`});assignmentValid=false;}}
    const bundle=bundles.get(a.bundleId),brand=brands.get(a.brandId);
    if(!monthSet.has(a.date)){issues.push({severity:'HARD',code:'OUT_OF_MONTH_ASSIGNMENT',date:a.date,employeeId:a.employeeId,message:`Assignment is outside the selected roster month.`});assignmentValid=false;}
    if(!bundle||!brand||bundle.brandId!==a.brandId||!Array.isArray(a.processIds)||!a.processIds.length||!a.processIds.every(p=>bundle.processIds.includes(p)&&data.eligibility.some(e=>e.employeeId===a.employeeId&&e.bundleId===a.bundleId&&e.processId===p))){
      issues.push({severity:'HARD',code:'INELIGIBLE_ASSIGNMENT',date:a.date,employeeId:a.employeeId,message:`Employee is not eligible for every process in this assignment.`});assignmentValid=false;
    } else if(!brand.isActive){
      issues.push({severity:'HARD',code:'INACTIVE_BRAND_ASSIGNMENT',date:a.date,employeeId:a.employeeId,brandId:a.brandId,message:`Assignments cannot be made to an inactive brand.`});assignmentValid=false;
    } else {
      const active=getDemand(bundle,brand,a.date,data,overrideMap).activeProcesses;
      const assigned=[...new Set(a.processIds)].sort(),required=[...active].sort();
      if(assigned.length!==a.processIds.length){
        issues.push({severity:'HARD',code:'DUPLICATE_PROCESS_ASSIGNMENT',date:a.date,employeeId:a.employeeId,bundleId:a.bundleId,message:`An assignment cannot list the same process more than once.`});assignmentValid=false;
      } else if(!a.processIds.every(p=>active.includes(p))){
        issues.push({severity:'HARD',code:'CLOSED_PROCESS_ASSIGNMENT',date:a.date,employeeId:a.employeeId,message:`Assignment includes a process that is not operating on this date.`});assignmentValid=false;
      } else if(assigned.length!==required.length||assigned.some((p,index)=>p!==required[index])){
        issues.push({severity:'HARD',code:'INCOMPLETE_BUNDLE_ASSIGNMENT',date:a.date,employeeId:a.employeeId,bundleId:a.bundleId,message:`A bundle assignment must cover every active process in that bundle.`});assignmentValid=false;
      }
    }
    // Invalid assignments should not be counted as available staff.
    if(assignmentValid)for(const p of a.processIds){const k=`${a.date}|${a.bundleId}|${p}`;coverage.set(k,(coverage.get(k)||0)+1);}
  }
  for(const row of expectedDemandRows){
    const counts=row.processIds.map(p=>coverage.get(`${row.date}|${row.bundleId}|${p}`)||0);
    row.assigned=counts.length?Math.min(...counts):0;
    for(let i=0;i<row.processIds.length;i++){const p=row.processIds[i],count=counts[i];if(count<row.demand)issues.push({severity:'HARD',code:'INSUFFICIENT_COVERAGE',date:row.date,brandId:row.brandId,bundleId:row.bundleId,processId:p,message:`${brands.get(row.brandId)?.name??row.brandId} · ${p.toUpperCase()} has ${count}/${row.demand} required staff.`});}
  }
  const limit=dayLimit(data);
  if(!limit&&data.settings?.maxConsecutiveDays!=null)issues.push({severity:'HARD',code:'INVALID_DAY_LIMIT',message:'Max days in a row must be a whole number from 1 to 31.'});
  for(const employee of data.employees){
    const limit=dayLimit(data);if(!limit)continue;
    let run=0;
    for(const date of monthDates(roster.month)){
      run=assignedByDay.has(`${employee.id}|${date}`)?run+1:0;
      if(run>limit)issues.push({severity:'HARD',code:'CONSECUTIVE_DAY_LIMIT',date,employeeId:employee.id,message:`${employee.name} works ${run} days in a row; the limit is ${limit}.`});
    }
  }
  for(const v of restViolations(data,roster.assignments))issues.push({severity:'HARD',code:'REST_PERIOD',date:v.date,employeeId:v.employeeId,message:`Only ${v.hours.toFixed(1)} hours of rest; the minimum is ${data.settings.minRestHours}.`});
  const unique=[];const seen=new Set();for(const issue of issues){const k=[issue.code,issue.date,issue.employeeId,issue.bundleId,issue.processId].join('|');if(!seen.has(k)){seen.add(k);unique.push(issue);}}
  return {valid:unique.length===0,hardCount:unique.length,issues:unique,checkedAssignments:roster.assignments.length,checkedDemandRows:expectedDemandRows.length,demandRows:expectedDemandRows};
}
export function applyAssignmentEdit(roster,{date,employeeId,bundleId,data}){
  if(roster.status==='PUBLISHED'||roster.status==='ARCHIVED')throw new Error('Published and archived rosters are immutable. Generate a new draft first.');
  const next=structuredClone(roster);const employee=data.employees.find(e=>e.id===employeeId),bundle=data.bundles.find(b=>b.id===bundleId),brand=data.brands.find(b=>b.id===bundle?.brandId);
  if(!employee||!bundle||!brand)throw new Error('Select a valid employee and process bundle.');
  const unavailable=employeeUnavailable(employee,date,data);if(unavailable)throw new Error(`${employee.name} is unavailable: ${unavailable.toLowerCase().replace('_',' ')}.`);
  if(next.assignments.some(a=>a.date===date&&a.employeeId===employeeId))throw new Error(`${employee.name} already has a full-shift assignment on this date.`);
  const active=getDemand(bundle,brand,date,data,buildOverrideMap(roster.overrides||[])).activeProcesses;
  if(!active.length)throw new Error('This process bundle is not operating on the selected date.');
  if(!active.every(pid=>data.eligibility.some(e=>e.employeeId===employeeId&&e.bundleId===bundleId&&e.processId===pid)))throw new Error('This employee is not eligible for every active process in this bundle.');
  if(dayLimit(data)&&runThrough(next.assignments,employeeId,date)>dayLimit(data))throw new Error(`${employee.name} would exceed the limit of ${dayLimit(data)} working days in a row.`);
  if(breaksRest(data,next.assignments,employeeId,date))throw new Error(`${employee.name} would not get the minimum rest period.`);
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
  if(roster.status==='PUBLISHED'||roster.status==='ARCHIVED')throw new Error('Published and archived rosters are immutable.');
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

// Find available employees who can replace someone on the same day.
export function recommendReplacements({roster,data,date,employeeId=null,bundleId,limit=5}){
  if(!roster||!data||!date||!bundleId)throw new Error('Roster, data, date and bundle are required.');
  const bundle=data.bundles.find(item=>item.id===bundleId);
  if(!bundle)throw new Error('The requested process bundle does not exist.');
  const brand=data.brands.find(item=>item.id===bundle.brandId);
  if(!brand||!brand.isActive)throw new Error('The brand is not active.');
  const overrideMap=buildOverrideMap(roster.overrides||[]);
  const active=getDemand(bundle,brand,date,data,overrideMap).activeProcesses;
  if(!active.length)return [];
  const assignedToday=new Set(roster.assignments.filter(a=>a.date===date).map(a=>a.employeeId));
  const monthlyLoad=new Map(data.employees.map(e=>[e.id,roster.assignments.filter(a=>a.employeeId===e.id).length]));
  const candidates=data.employees.filter(employee=>employee.isRostered&&employee.id!==employeeId&&!assignedToday.has(employee.id)&&!employeeUnavailable(employee,date,data)&&(!dayLimit(data)||runThrough(roster.assignments,employee.id,date)<=dayLimit(data))&&!breaksRest(data,roster.assignments,employee.id,date)&&active.every(pid=>data.eligibility.some(el=>el.employeeId===employee.id&&el.bundleId===bundleId&&el.processId===pid)));
  return candidates.map(employee=>{
    const tiers=active.map(pid=>data.eligibility.find(el=>el.employeeId===employee.id&&el.bundleId===bundleId&&el.processId===pid)?.tier??'RELIEF');
    const tier=tiers.includes('PRIMARY')?0:tiers.includes('BACKUP')?1:2;
    const load=monthlyLoad.get(employee.id)||0;
    const samePod=employee.podId===brand.podId;
    const linked=data.employees.map(e=>paidMinutes(data,e)).filter(m=>m>0),weight=(paidMinutes(data,employee)>0?paidMinutes(data,employee)*linked.length/linked.reduce((a,b)=>a+b,0):1);
    const score=tier*10000+Math.round(load*weight*100)+(samePod?0:10);
    const reasons=[tier===0?'Primary eligible':tier===1?'Backup eligible':'Relief eligible',`${load} assignments this month`,samePod?'Same operational pod':'Cross-pod support'];
    return {employee,score,load,tier:tier===0?'PRIMARY':tier===1?'BACKUP':'RELIEF',reasons};
  }).sort((a,b)=>a.score-b.score||a.employee.name.localeCompare(b.employee.name)).slice(0,Math.max(1,Math.min(20,limit)));
}

// Check what would change if an employee became unavailable.
export function analyzeChangeImpact({roster,data,change}){
  if(!roster||!data||!change?.employeeId||!change?.date||!change?.type)throw new Error('A roster, data and complete absence change are required.');
  if(roster.status==='PUBLISHED')throw new Error('Published rosters are immutable. Generate a draft before simulating changes.');
  const employee=data.employees.find(e=>e.id===change.employeeId);
  if(!employee)throw new Error('The selected employee does not exist.');
  if(!monthDates(roster.month).includes(change.date))throw new Error('The change date must be inside the roster month.');
  const before=validateRoster(roster,data);
  const simulatedData=structuredClone(data);
  simulatedData.absences.push({...change,id:change.id||'impact-preview'});
  const simulatedRoster=structuredClone(roster);
  simulatedRoster.assignments=simulatedRoster.assignments.filter(a=>!(a.employeeId===change.employeeId&&a.date===change.date));
  const after=validateRoster(simulatedRoster,simulatedData);
  const beforeKeys=new Set(before.issues.map(i=>`${i.code}|${i.date}|${i.bundleId||''}|${i.processId||''}`));
  const newIssues=after.issues.filter(i=>!beforeKeys.has(`${i.code}|${i.date}|${i.bundleId||''}|${i.processId||''}`));
  const affectedAssignments=roster.assignments.filter(a=>a.employeeId===change.employeeId&&a.date===change.date);
  const affectedBundles=[...new Set(affectedAssignments.map(a=>a.bundleId))];
  const replacements=affectedBundles.map(bundleId=>({bundleId,recommendations:recommendReplacements({roster:simulatedRoster,data:simulatedData,date:change.date,employeeId:change.employeeId,bundleId})}));
  return {employee,change,before:{hardCount:before.hardCount,valid:before.valid},after:{hardCount:after.hardCount,valid:after.valid},newIssues,affectedAssignments,replacements,simulatedRoster,simulatedData};
}

// Calculate how assignments are spread across employees.
export function calculateFairnessMetrics(roster,data){
  const employees=data.employees.filter(e=>e.isRostered);
  const loads=employees.map(employee=>({employeeId:employee.id,name:employee.name,assignments:roster.assignments.filter(a=>a.employeeId===employee.id).length})).map(x=>{const m=paidMinutes(data,employees.find(e=>e.id===x.employeeId));return{...x,paidHours:m>0?x.assignments*m/60:null};});
  const hours=loads.map(x=>x.paidHours).filter(h=>h!==null),paidHourRange=hours.length?Math.max(...hours)-Math.min(...hours):null;
  const values=loads.map(x=>x.assignments),average=values.length?values.reduce((sum,n)=>sum+n,0)/values.length:0;
  const variance=values.length?values.reduce((sum,n)=>sum+(n-average)**2,0)/values.length:0;
  const sorted=[...values].sort((a,b)=>a-b);
  return {paidHourRange,loads:loads.sort((a,b)=>b.assignments-a.assignments||a.name.localeCompare(b.name)),average:Number(average.toFixed(2)),minimum:sorted[0]??0,maximum:sorted.at(-1)??0,range:(sorted.at(-1)??0)-(sorted[0]??0),standardDeviation:Number(Math.sqrt(variance).toFixed(2))};
}

// Replace an employee in a draft and check the roster again.
export function replaceAssignment(roster,{date,employeeId,bundleId,replacingEmployeeId,data}){
  if(roster.status==='PUBLISHED')throw new Error('Published rosters are immutable.');
  const next=structuredClone(roster);
  if(replacingEmployeeId)next.assignments=next.assignments.filter(a=>!(a.date===date&&a.employeeId===replacingEmployeeId&&a.bundleId===bundleId));
  const replaced=applyAssignmentEdit(next,{date,employeeId,bundleId,data});
  replaced.assignments=replaced.assignments.map(a=>a.date===date&&a.employeeId===employeeId&&a.bundleId===bundleId?{...a,source:'REPLACEMENT'}:a);
  replaced.validation=validateRoster(replaced,data);replaced.issues=replaced.validation.issues;replaced.demandRows=replaced.validation.demandRows;
  return replaced;
}


const STRATEGIES = Object.freeze([
  {id:'BALANCED_SLA',label:'Balanced SLA',description:'Prioritizes primary eligibility, then balances monthly workload and pod affinity.'},
  {id:'PREFERENCE_FIRST',label:'Eligibility preference first',description:'Prioritizes configured employee brand/bundle preferences when present, then eligibility tier and workload.'},
  {id:'FAIRNESS_FIRST',label:'Fairness first',description:'Balances assignment counts first while preserving all hard eligibility and availability constraints.'},
  {id:'LOWEST_RISK',label:'Lowest operational risk',description:'Prefers primary resources and same-pod coverage before workload balancing.'}
]);

function planMetrics(roster,data){
  const demand=roster.demandRows.reduce((n,row)=>n+row.demand,0);
  const covered=roster.demandRows.reduce((n,row)=>n+Math.min(row.assigned,row.demand),0);
  const loads=data.employees.filter(e=>e.isRostered).map(e=>roster.assignments.filter(a=>a.employeeId===e.id).length);
  const mean=loads.length?loads.reduce((a,b)=>a+b,0)/loads.length:0;
  const standardDeviation=loads.length?Math.sqrt(loads.reduce((n,x)=>n+(x-mean)**2,0)/loads.length):0;
  const employeeById=new Map(data.employees.map(e=>[e.id,e]));
  const brandById=new Map(data.brands.map(b=>[b.id,b]));
  const crossPod=roster.assignments.filter(a=>employeeById.get(a.employeeId)?.podId!==brandById.get(a.brandId)?.podId).length;
  const relief=roster.assignments.filter(a=>a.processIds.some(pid=>data.eligibility.find(x=>x.employeeId===a.employeeId&&x.bundleId===a.bundleId&&x.processId===pid)?.tier==='RELIEF')).length;
  const gaps=roster.demandRows.reduce((n,row)=>n+Math.max(0,row.demand-row.assigned),0);
  return {coverageRate:demand?covered/demand:1,requiredSlots:demand,coveredSlots:covered,unfilledSlots:gaps,hardIssues:roster.validation?.hardCount??0,workloadStdDev:Number(standardDeviation.toFixed(3)),crossPodAssignments:crossPod,reliefAssignments:relief,assignmentCount:roster.assignments.length};
}

function strategyScore(strategy,metrics){
  // Hard issues get a higher priority than the other scoring factors.
  const coveragePenalty=(1-metrics.coverageRate)*1e9+metrics.hardIssues*1e8;
  if(strategy==='FAIRNESS_FIRST')return coveragePenalty+metrics.workloadStdDev*1e5+metrics.reliefAssignments*100+metrics.crossPodAssignments;
  if(strategy==='LOWEST_RISK')return coveragePenalty+metrics.reliefAssignments*1e5+metrics.crossPodAssignments*1e3+metrics.workloadStdDev*10;
  if(strategy==='PREFERENCE_FIRST')return coveragePenalty+metrics.workloadStdDev*1e3+metrics.reliefAssignments*100+metrics.crossPodAssignments;
  return coveragePenalty+metrics.reliefAssignments*1e4+metrics.workloadStdDev*1e3+metrics.crossPodAssignments*10;
}

// Generate the available plans and compare their results.
export function compareRosterPlans({month,data,overrides=[]}){
  const plans=STRATEGIES.map(strategy=>{
    const roster=generateRoster({month,data,overrides,strategy:strategy.id});
    const metrics=planMetrics(roster,data);
    return {...strategy,roster,metrics,score:strategyScore(strategy.id,metrics)};
  }).sort((a,b)=>a.score-b.score||a.id.localeCompare(b.id));
  return {plans,bestPlanId:plans[0]?.id??null,method:'Four deterministic month-wide min-cost maximum-flow solves with independently validated outputs; recommendation compares policy-weighted metrics.',optimality:'OPTIMAL_PER_ENCODED_COST_MODEL'};
}

// Group validation findings by their risk level.
export function classifyRosterRisks(roster){
  const risks=[];
  for(const row of roster.demandRows||[]){
    const gap=Math.max(0,row.demand-row.assigned);
    if(!gap)continue;
    const ratio=row.demand?row.assigned/row.demand:1;
    const level=ratio===0?'P1':ratio<0.5?'P2':'P3';
    risks.push({level,code:'STAFFING_GAP',date:row.date,brandId:row.brandId,bundleId:row.bundleId,processIds:row.processIds,required:row.demand,assigned:row.assigned,gap,message:ratio===0?'No eligible staff assigned to an operating requirement.':`${gap} staffing slot(s) remain uncovered.`});
  }
  const rank={P1:0,P2:1,P3:2};
  return risks.sort((a,b)=>rank[a.level]-rank[b.level]||a.date.localeCompare(b.date)||a.brandId.localeCompare(b.brandId));
}

export function getSchedulingStrategies(){return STRATEGIES.map(({id,label,description})=>({id,label,description}));}
