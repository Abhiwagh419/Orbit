import { withRetry } from './retry.js';
import { leaveError } from './leaveErrors.js';
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const KINDS = ['OPENING_BALANCE', 'ACCRUAL', 'LEAVE_DEDUCTION', 'REVERSAL', 'ADJUSTMENT', 'CARRY_FORWARD', 'EXPIRY'];

export function balances(entries) {
  const rows = new Map();
  for (const e of entries) {
    const key = `${e.employee_id}|${e.leave_type_id}`;
    const row = rows.get(key) ?? rows.set(key, { employee_id: e.employee_id, leave_type_id: e.leave_type_id, ...Object.fromEntries(KINDS.map(k => [k, 0])), available: 0 }).get(key);
    row[e.kind] += Number(e.amount);
    row.available += Number(e.amount);
  }
  return [...rows.values()];
}

// Approved, balance-tracked leave that has no ledger decision yet.
export function unreconciled(requests, entries, types) {
  return requests.filter(r => r.status === 'APPROVED' && types.find(t => t.id === r.leave_type_id)?.tracking !== 'UNTRACKED' && !entries.some(e => e.request_id === r.id));
}

export function validatePolicy(row) {
  if ((row.deduction === 'WORKING_DAYS' || row.unscheduled_fallback === 'WORKING_DAYS') && !row.work_days?.length) return 'Choose at least one working day.';
  if (row.ends_on && row.ends_on < row.starts_on) return 'The end date is before the start date.';
  return null;
}

export async function mountLedger(host, client, toast, orgId, { types, people, hr, reload }) {
  const read = async t => { const { data, error } = await client.from(t).select('*').eq('organization_id', orgId); if (error) throw error; return data; };
  const [policies, entries] = await Promise.all([read('leave_policies'), read('leave_ledger')]), requests = await read('leave_requests'), holidays = await read('org_holidays'), departments = await read('departments'), carried = await read('leave_carry_forwards'), rules = await read('leave_year_rules');
  const name = (list, id, key = 'name') => list.find(x => x.id === id)?.[key] ?? '—';
  const options = (list, key = 'name') => list.map(x => `<option value="${esc(x.id)}">${esc(x[key])}</option>`).join('');
  const table = (head, body) => `<div style="overflow-x:auto"><table style="width:100%;text-align:left"><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${body || `<tr><td colspan="${head.length}">Nothing yet.</td></tr>`}</tbody></table></div>`;
  const box = document.createElement('div');
  box.innerHTML = `<h3>Balances</h3>${table(['Employee', 'Type', 'Opening', 'Accrued', 'Used', 'Reversed', 'Adjusted', 'Expired', 'Available'],
    balances(entries).map(r => `<tr><td>${esc(name(people, r.employee_id, 'full_name'))}</td><td>${esc(name(types, r.leave_type_id))}</td>${[r.OPENING_BALANCE, r.ACCRUAL, -r.LEAVE_DEDUCTION, r.REVERSAL, r.ADJUSTMENT, -r.EXPIRY, r.available].map(v => `<td>${v}</td>`).join('')}</tr>`).join(''))}
    <h3>Ledger</h3><input type="search" placeholder="Filter by employee, type, kind or date" aria-label="Filter ledger">${table(['Date', 'Employee', 'Type', 'Kind', 'Days', 'Note'],
    [...entries].sort((a, b) => b.effective_on.localeCompare(a.effective_on) || b.id - a.id).map(e => `<tr data-entry><td>${esc(e.effective_on)}</td><td>${esc(name(people, e.employee_id, 'full_name'))}</td><td>${esc(name(types, e.leave_type_id))}</td><td>${esc(e.kind)}</td><td>${esc(e.amount)}</td><td>${esc(e.note)}</td></tr>`).join(''))}
    <h3>Policies</h3><ul>${policies.map(p => `<li>${esc(p.name)}: ${esc(name(types, p.leave_type_id))}, ${esc(p.amount)} days ${esc(p.frequency.toLowerCase())}, cap ${esc(p.max_balance ?? 'none')}, from ${esc(p.starts_on)}, ${p.active ? 'active' : 'inactive'} ${hr ? `<button type="button" data-toggle="${esc(p.id)}">${p.active ? 'Deactivate' : 'Activate'}</button> <button type="button" data-edit="${esc(p.id)}">Edit</button>` : ''}</li>`).join('') || '<li>No policies yet. Balance-tracked leave can be approved only when an active policy covers the whole requested period. An opening balance alone is not enough.</li>'}</ul>
    ${hr ? `<form data-policy><select name="leave_type_id" aria-label="Leave type" required>${options(types)}</select> <input name="name" placeholder="Policy name" aria-label="Policy name" required> <select name="frequency" aria-label="Frequency"><option>MONTHLY</option><option>QUARTERLY</option><option>ANNUAL</option></select> <input type="number" name="amount" step="0.25" min="0.25" placeholder="Days per period" aria-label="Days per period" required> <input type="number" name="max_balance" step="0.25" min="0.25" placeholder="Cap" aria-label="Maximum balance"> <label>Starts <input type="date" name="starts_on" required></label> <label><input type="checkbox" name="allow_negative"> Allow negative</label> <label><input type="checkbox" name="prorate"> Prorate</label> <label>Ends <input type="date" name="ends_on"></label> <select name="employment_types" multiple aria-label="Employment types (none means all)"><option>FULL_TIME</option><option>PART_TIME</option><option>CONTRACT</option><option>TEMPORARY</option><option>INTERN</option></select> <label>Deduct <select name="deduction"><option value="SCHEDULED_WORKDAYS">Scheduled workdays (recommended)</option><option value="WORKING_DAYS">Working days</option><option value="CALENDAR_DAYS">Calendar days</option></select></label> <label>Working days <select name="work_days" multiple>${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d, i) => `<option value="${i + 1}">${d}</option>`).join('')}</select></label> <label>No published roster <select name="unscheduled_fallback"><option value="REJECT">Block approval</option><option value="WORKING_DAYS">Use working days</option></select></label> <label><input type="checkbox" name="exclude_holidays"> Exclude holidays</label> <button>Add policy</button> <button type="button" data-cancel hidden>Cancel edit</button></form>
    <form data-entry-form><select name="employee_id" aria-label="Employee" required>${options(people, 'full_name')}</select> <select name="leave_type_id" aria-label="Leave type" required>${options(types)}</select> <select name="kind" aria-label="Kind"><option>OPENING_BALANCE</option><option>ADJUSTMENT</option></select> <input type="number" name="amount" step="0.25" placeholder="Days" aria-label="Days" required> <input name="note" placeholder="Reason" aria-label="Reason" required> <button>Post entry</button></form>
    <button type="button" data-accrue>Run accrual up to today</button>
    <h3>Balance tracking</h3><ul>${types.map(t => `<li>${esc(t.name)} <select data-tracking="${esc(t.id)}" aria-label="Tracking for ${esc(t.name)}">${['TRACKED', 'UNTRACKED', 'DISABLED'].map(v => `<option ${t.tracking === v ? 'selected' : ''}>${v}</option>`).join('')}</select></li>`).join('')}</ul>
    <h3>Approved leave without a deduction</h3><ul>${unreconciled(requests, entries, types).map(r => `<li>${esc(name(people, r.employee_id, 'full_name'))}, ${esc(r.start_date)} to ${esc(r.end_date)} <button type="button" data-rec="${esc(r.id)}" data-deduct="true">Deduct now</button> <button type="button" data-rec="${esc(r.id)}" data-deduct="false">Already in opening balance</button></li>`).join('') || '<li>None.</li>'}</ul>` : ''}`;
  box.insertAdjacentHTML('beforeend', `<h3>Holidays</h3><ul>${[...holidays].sort((a, b) => a.holiday_date.localeCompare(b.holiday_date)).map(h => `<li>${esc(h.holiday_date)} ${esc(h.name)} (${esc(h.department_id ? name(departments, h.department_id) : 'all departments')})${h.active ? '' : ', inactive'} ${hr ? `<button type="button" data-holiday="${esc(h.id)}">${h.active ? 'Deactivate' : 'Activate'}</button>` : ''}</li>`).join('') || '<li>No holidays entered.</li>'}</ul>${hr ? `<form data-holiday-form><input type="date" name="holiday_date" aria-label="Holiday date" required> <input name="name" placeholder="Holiday name" aria-label="Holiday name" required> <input name="description" placeholder="Description" aria-label="Description"> <select name="department_id" aria-label="Department"><option value="">All departments</option>${options(departments)}</select> <button>Add holiday</button></form>` : ''}`);
  const lastYear = new Date().getFullYear() - 1, who = x => `${esc(name(people, x.employee_id, 'full_name'))}, ${esc(name(types, x.leave_type_id))}`;
  box.insertAdjacentHTML('beforeend', `<h3>Year end</h3><h4>Carry rules</h4><ul>${rules.map(r => `<li>${esc(r.year)} ${esc(name(types, r.leave_type_id))}: cap ${esc(r.carry_cap ?? 'none')}, expires after ${esc(r.expiry_months ?? '—')} months</li>`).join('') || '<li>None recorded. Nothing can be closed without them.</li>'}</ul>
    ${hr ? `<form data-rule><select name="leave_type_id" aria-label="Leave type" required>${options(types)}</select> <input type="number" name="year" value="${lastYear}" aria-label="Year" required> <input type="number" name="carry_cap" min="0" step="0.25" placeholder="Cap (blank: none)" aria-label="Carry cap"> <input type="number" name="expiry_months" min="1" max="11" placeholder="Expiry months" aria-label="Expiry months"> <button>Record rules</button></form><button type="button" data-close-year>Close ${lastYear}</button> <button type="button" data-expire>Run expiry</button><div data-result role="status"></div>` : ''}
    <h4>Carried forward</h4><ul>${carried.map(c => `<li>${who(c)}, ${esc(c.year)}: ${esc(c.carried)} carried, ${esc(c.forfeited)} forfeited, ${c.expired !== null ? `${esc(c.expired)} expired` : c.expires_on ? `expires after ${esc(c.expires_on)}` : 'no expiry'}</li>`).join('') || '<li>Nothing yet.</li>'}</ul>`);
  // The result stays on screen until the next reload, so skipped people can be read.
  const process = async (fn, args, title) => {
    const { data, error } = await withRetry(() => client.rpc(fn, args));
    if (error) return toast(leaveError(error));
    box.querySelector('[data-result]').innerHTML = `<p><strong>${esc(title)}: ${data.processed.length} processed, ${data.skipped.length} skipped.${data.skipped.length ? ' Not complete.' : ''}</strong></p><ul>${data.processed.map(x => `<li>${who(x)}: ${x.expired !== undefined ? `${esc(x.expired)} expired` : `${esc(x.carried)} carried, ${esc(x.forfeited)} forfeited${x.expires_on ? `, expires after ${esc(x.expires_on)}` : ''}`}</li>`).join('')}${data.skipped.map(x => `<li>Skipped ${who(x)}: ${esc(x.reason)}</li>`).join('')}</ul>`;
  };
  box.querySelector('[data-close-year]')?.addEventListener('click', () => { if (confirm(`Close ${lastYear}? Days above the cap are removed. Closed employee years cannot be reopened, and leave in them can no longer be approved or cancelled.`)) process('run_carry_forward', { p_org: orgId, p_year: lastYear }, `Year ${lastYear}`); });
  box.querySelector('[data-expire]')?.addEventListener('click', () => { if (confirm('Expire unused carried days past their date? This cannot be undone.')) process('run_leave_expiry', { p_org: orgId }, 'Expiry'); });
  host.append(box);
  const run = async work => {
    const { error } = await withRetry(work);
    if (error) return toast(leaveError(error));
    toast('Saved.'); await reload();
  };
  box.querySelector('[type=search]').addEventListener('input', e => box.querySelectorAll('[data-entry]').forEach(tr => { tr.hidden = !tr.textContent.toLowerCase().includes(e.target.value.toLowerCase()); }));
  const submit = (selector, target, extra) => box.querySelector(selector)?.addEventListener('submit', e => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(e.target));
    run(() => client.from(target).insert({ ...v, ...extra(v), organization_id: orgId }));
  });
  let editing = null;
  const form = box.querySelector('[data-policy]');
  form?.addEventListener('submit', e => {
    e.preventDefault();
    const data = new FormData(form), kinds = data.getAll('employment_types'), v = Object.fromEntries(data);
    const row = { name: v.name, frequency: v.frequency, amount: v.amount, starts_on: v.starts_on, ends_on: v.ends_on || null, max_balance: v.max_balance || null,
      allow_negative: v.allow_negative === 'on', prorate: v.prorate === 'on', employment_types: kinds.length ? kinds : null,
      deduction: v.deduction, unscheduled_fallback: v.unscheduled_fallback, exclude_holidays: v.exclude_holidays === 'on', work_days: data.getAll('work_days').length ? data.getAll('work_days').map(Number) : null };
    const problem = validatePolicy(row);
    if (problem) return toast(problem);
    if (editing && !confirm('Past entries stay unchanged. An earlier start date can grant earlier periods on the next run. Save?')) return;
    run(() => editing ? client.from('leave_policies').update(row).eq('id', editing) : client.from('leave_policies').insert({ ...row, leave_type_id: v.leave_type_id, organization_id: orgId }));
  });
  box.querySelector('[data-cancel]')?.addEventListener('click', () => {
    editing = null; form.reset(); form.elements.leave_type_id.disabled = false;
    form.querySelector('button').textContent = 'Add policy'; form.querySelector('[data-cancel]').hidden = true;
  });
  box.querySelectorAll('[data-edit]').forEach(b => b.addEventListener('click', () => {
    const p = policies.find(x => x.id === b.dataset.edit), f = form.elements;
    editing = p.id;
    for (const k of ['name', 'frequency', 'amount', 'starts_on', 'ends_on', 'max_balance']) f[k].value = p[k] ?? '';
    f.allow_negative.checked = p.allow_negative; f.exclude_holidays.checked = p.exclude_holidays; f.deduction.value = p.deduction; f.unscheduled_fallback.value = p.unscheduled_fallback;
    for (const o of f.work_days.options) o.selected = p.work_days?.includes(Number(o.value)) ?? false; f.prorate.checked = p.prorate;
    for (const o of f.employment_types.options) o.selected = p.employment_types?.includes(o.value) ?? false;
    f.leave_type_id.value = p.leave_type_id; f.leave_type_id.disabled = true;
    form.querySelector('button').textContent = 'Save policy';
    form.querySelector('[data-cancel]').hidden = false;
    f.name.focus();
  }));
  box.querySelectorAll('[data-tracking]').forEach(el => el.addEventListener('change', () => {
    if (confirm(`Set this leave type to ${el.value}?`)) run(() => client.from('leave_types').update({ tracking: el.value }).eq('id', el.dataset.tracking));
    else reload();
  }));
  box.querySelectorAll('[data-rec]').forEach(b => b.addEventListener('click', () => {
    if (confirm(`${b.textContent}? This cannot be changed.`)) run(() => client.rpc('reconcile_leave', { p_request: b.dataset.rec, p_deduct: b.dataset.deduct === 'true' }));
  }));
  submit('[data-holiday-form]', 'org_holidays', v => ({ department_id: v.department_id || null }));
  box.querySelectorAll('[data-holiday]').forEach(b => b.addEventListener('click', () => {
    const h = holidays.find(x => x.id === b.dataset.holiday);
    if (confirm(`${h.active ? 'Deactivate' : 'Activate'} ${h.name}? Past deductions are not changed.`)) run(() => client.from('org_holidays').update({ active: !h.active }).eq('id', h.id));
  }));
  submit('[data-entry-form]', 'leave_ledger', () => ({}));
  submit('[data-rule]', 'leave_year_rules', v => ({ carry_cap: v.carry_cap || null, expiry_months: v.expiry_months || null }));
  box.querySelectorAll('[data-toggle]').forEach(b => b.addEventListener('click', () => {
    const p = policies.find(x => x.id === b.dataset.toggle);
    if (confirm(`${p.active ? 'Deactivate' : 'Activate'} ${p.name}? ${p.active ? 'Approvals of balance-tracked leave of this type will be blocked until a policy is active. ' : ''}Past entries are not changed.`)) run(() => client.from('leave_policies').update({ active: !p.active }).eq('id', p.id));
  }));
  box.querySelector('[data-accrue]')?.addEventListener('click', () => run(() => client.rpc('run_leave_accrual', { p_org: orgId, p_as_of: new Date().toLocaleDateString('en-CA') })));
}
