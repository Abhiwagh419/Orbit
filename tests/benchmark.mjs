
import { performance } from 'node:perf_hooks';
import { seedData } from '../src/data.js';
import { generateRoster, validateRoster } from '../src/engine.js';
const data=structuredClone(seedData);
for (const month of ['2026-02','2026-04','2026-12']) {
  const start=performance.now();
  const roster=generateRoster({month,data,strategy:'BALANCED_SLA'});
  const generation=performance.now()-start;
  const vstart=performance.now();
  const result=validateRoster(roster,data);
  const validation=performance.now()-vstart;
  console.log(JSON.stringify({month,employees:data.employees.length,brands:data.brands.length,days:roster.demandRows.length?new Set(roster.demandRows.map(x=>x.date)).size:0,assignments:roster.assignments.length,generationMs:+generation.toFixed(1),validationMs:+validation.toFixed(1),valid:result.valid,hardCount:result.hardCount}));
}
