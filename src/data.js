const firstNames = ['Aarav','Ishita','Kabir','Meera','Rohan','Anaya','Vivaan','Sana','Arjun','Diya','Reyansh','Myra','Aditya','Kiara','Dhruv','Aanya','Ishaan','Tara','Atharv','Navya','Kunal','Riya','Samar','Nisha','Dev','Aditi','Yash','Mira','Neil','Avni','Ritvik','Sara','Om'];
const lastNames = ['Shah','Patil','Deshmukh','Kulkarni','Mehta','Joshi','Rao','Nair','Kapoor','Khan','Iyer'];
const podNames = ['North Pod','Central Pod','South Pod'];
const podLeads = [
  {id:'lead-1',code:'PL-001',name:'Priya Menon',podId:'pod-1'},
  {id:'lead-2',code:'PL-002',name:'Rahul Kulkarni',podId:'pod-2'},
  {id:'lead-3',code:'PL-003',name:'Sneha Rao',podId:'pod-3'}
];
const processCatalog = [
  {id:'cs',name:'Customer Support',short:'CS'},
  {id:'acc',name:'Abandoned Cart',short:'ACC'},
  {id:'ndr',name:'NDR Management',short:'NDR'},
  {id:'ret',name:'Retention',short:'RET'},
  {id:'ops',name:'Backend Operations',short:'OPS'}
];
const brandNames = ['Aster & Oak','Morrow Skin','Nuvana Living','Cove Athletics','Serein Beauty','Urban Tails','Mysa Home','Kora Nutrition','Everlane Goods','Little Fern','Nova Active','Kindred Care','Oro Kitchen','Bloom Theory','The Daily Edit','Terra Organics','Sunday Supply','Luma Wellness','Northstar Gear','Bare & Better'];
const processMix = [
  ['cs','acc'],['cs','ndr'],['cs','ret'],['cs','acc','ndr'],['cs','ops'],['cs','acc'],['cs','ret'],['cs','ndr'],
  ['cs','acc'],['cs','ops'],['cs','ret'],['cs','acc','ndr'],['cs','ndr'],['cs','acc'],['cs','ret'],['cs','ops'],
  ['cs','acc','ndr'],['cs','ret','ndr'],['cs','acc','ops'],['cs','ndr','ret']
];
const calendars = ['365','365','no_sundays','no_sundays','no_public_holidays','no_sundays_holidays','365','no_public_holidays','no_sundays','365','no_sundays_holidays','365','no_public_holidays','no_sundays','365','no_sundays_holidays','365','no_public_holidays','no_sundays','365'];
const brands = brandNames.map((name,i)=>({id:`brand-${i+1}`,name,podId:`pod-${(i%3)+1}`,calendar:calendars[i],isActive:true}));
const employees = firstNames.map((first,i)=>({
  id:`emp-${String(i+1).padStart(2,'0')}`,code:`DS-${String(i+1).padStart(3,'0')}`,name:`${first} ${lastNames[(i*3+2)%lastNames.length]}`,
  podId:`pod-${(i%3)+1}`,isRostered:true,shiftId:'shift-general',weeklyOffDay:(i*3+1)%7,joinedOn:'2025-01-01',exitedOn:null
}));
const bundles=[]; const eligibility=[];
// Sixteen single-resource brands: all active processes are one compatible work bundle.
for(let i=0;i<16;i++){
  const id=`bundle-${i+1}`; const processIds=processMix[i];
  bundles.push({id,brandId:`brand-${i+1}`,name:'Core operations',processIds,defaultMinStaff:1,sharedStaffing:true});
  const primary=`emp-${String(i+1).padStart(2,'0')}`;
  for(const processId of processIds) eligibility.push({employeeId:primary,bundleId:id,processId,tier:'PRIMARY'});
}
// Four multi-resource brands: two staff share CS, while a third owns the second process.
for(let j=0;j<4;j++){
  const brandIndex=16+j, base=17+j*3;
  const procs=processMix[brandIndex];
  const sharedProcess=procs[0], dedicatedProcess=procs[1];
  const sharedBundle=`bundle-${17+j*2}`, dedicatedBundle=`bundle-${18+j*2}`;
  bundles.push({id:sharedBundle,brandId:`brand-${brandIndex+1}`,name:`${processCatalog.find(p=>p.id===sharedProcess).short} shared team`,processIds:procs.length>2?[sharedProcess,procs[2]]:[sharedProcess],defaultMinStaff:2,sharedStaffing:true});
  bundles.push({id:dedicatedBundle,brandId:`brand-${brandIndex+1}`,name:`${processCatalog.find(p=>p.id===dedicatedProcess).short} desk`,processIds:[dedicatedProcess],defaultMinStaff:1,sharedStaffing:false});
  for(const n of [base,base+1]) for(const pid of bundles.find(b=>b.id===sharedBundle).processIds) eligibility.push({employeeId:`emp-${String(n).padStart(2,'0')}`,bundleId:sharedBundle,processId:pid,tier:'PRIMARY'});
  eligibility.push({employeeId:`emp-${String(base+2).padStart(2,'0')}`,bundleId:dedicatedBundle,processId:dedicatedProcess,tier:'PRIMARY'});
}
// Five cross-trained relief employees provide resilience for primary-resource brands.
const reliefIds=['emp-29','emp-30','emp-31','emp-32','emp-33'];
for(const employeeId of reliefIds){
  for(const bundle of bundles){
    for(const processId of bundle.processIds){
      if(!eligibility.some(e=>e.employeeId===employeeId&&e.bundleId===bundle.id&&e.processId===processId))
        eligibility.push({employeeId,bundleId:bundle.id,processId,tier:'RELIEF'});
    }
  }
}
const requirements = [];
for (const bundle of bundles) {
  for (const processId of bundle.processIds) {
    const brand = brands.find(b => b.id === bundle.brandId);
    const processCalendar = processId === 'cs' ? brand.calendar : (processId === 'ndr' ? 'no_sundays_holidays' : processId === 'acc' ? 'no_sundays' : 'no_public_holidays');
    requirements.push({ id: `req-${bundle.id}-${processId}`, brandId: bundle.brandId, bundleId: bundle.id, processId, minStaff: bundle.defaultMinStaff, calendar: processCalendar });
  }
}
const holidays = [
  {date:'2026-12-25',name:'Christmas Day'},
  {date:'2026-12-31',name:'Year-end operations schedule'},
  {date:'2026-11-14',name:'Children’s Day'}
];
export const seedData = {
  pods:podNames.map((name,i)=>({id:`pod-${i+1}`,name,leadId:`lead-${i+1}`})),podLeads,processCatalog,brands,employees,bundles,eligibility,requirements,holidays,
  shifts:[{id:'shift-general',name:'General',start:'10:00',end:'19:00'}],
  absences:[],versions:[],
  weeklyOffHistory:[]
};

/** A genuinely clean workspace: reusable process/shift catalogues, no fictional records. */
export function createEmptyWorkspaceData(){
  return {pods:[],podLeads:[],processCatalog:structuredClone(seedData.processCatalog),brands:[],employees:[],bundles:[],eligibility:[],requirements:[],holidays:[],shifts:structuredClone(seedData.shifts),absences:[],versions:[],weeklyOffHistory:[]};
}
