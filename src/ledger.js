const esc = v => String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const KINDS = ['OPENING_BALANCE', 'ACCRUAL', 'LEAVE_DEDUCTION', 'REVERSAL', 'ADJUSTMENT'];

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

export async function mountLedger(host, client, toast, orgId, { types, people, hr, reload }) {
  const read = async t => { const { data, error } = await client.from(t).select('*').eq('organization_id', orgId); if (error) throw error; return data; };
  const [policies, entries] = await Promise.all([read('leave_policies'), read('leave_ledger')]);
  const name = (list, id, key = 'name') => list.find(x => x.id === id)?.[key] ?? '—';
  const options = (list, key = 'name') => list.map(x => `<option value="${esc(x.id)}">${esc(x[key])}</option>`).join('');
  const table = (head, body) => `<div style="overflow-x:auto"><table style="width:100%;text-align:left"><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${body || `<tr><td colspan="${head.length}">Nothing yet.</td></tr>`}</tbody></table></div>`;
  const box = document.createElement('div');
  box.innerHTML = `<h3>Balances</h3>${table(['Employee', 'Type', 'Opening', 'Accrued', 'Used', 'Reversed', 'Adjusted', 'Available'],
    balances(entries).map(r => `<tr><td>${esc(name(people, r.employee_id, 'full_name'))}</td><td>${esc(name(types, r.leave_type_id))}</td>${[r.OPENING_BALANCE, r.ACCRUAL, -r.LEAVE_DEDUCTION, r.REVERSAL, r.ADJUSTMENT, r.available].map(v => `<td>${v}</td>`).join('')}</tr>`).join(''))}
    <h3>Ledger</h3><input type="search" placeholder="Filter by employee, type, kind or date" aria-label="Filter ledger">${table(['Date', 'Employee', 'Type', 'Kind', 'Days', 'Note'],
    [...entries].sort((a, b) => b.effective_on.localeCompare(a.effective_on) || b.id - a.id).map(e => `<tr data-entry><td>${esc(e.effective_on)}</td><td>${esc(name(people, e.employee_id, 'full_name'))}</td><td>${esc(name(types, e.leave_type_id))}</td><td>${esc(e.kind)}</td><td>${esc(e.amount)}</td><td>${esc(e.note)}</td></tr>`).join(''))}
    <h3>Policies</h3><ul>${policies.map(p => `<li>${esc(p.name)}: ${esc(name(types, p.leave_type_id))}, ${esc(p.amount)} days ${esc(p.frequency.toLowerCase())}, cap ${esc(p.max_balance ?? 'none')}, from ${esc(p.starts_on)}, ${p.active ? 'active' : 'inactive'} ${hr ? `<button type="button" data-toggle="${esc(p.id)}">${p.active ? 'Deactivate' : 'Activate'}</button>` : ''}</li>`).join('') || '<li>No policies. Leave types without one are not balance-checked.</li>'}</ul>
    ${hr ? `<form data-policy><select name="leave_type_id" aria-label="Leave type" required>${options(types)}</select> <input name="name" placeholder="Policy name" aria-label="Policy name" required> <select name="frequency" aria-label="Frequency"><option>MONTHLY</option><option>QUARTERLY</option><option>ANNUAL</option></select> <input type="number" name="amount" step="0.25" min="0.25" placeholder="Days per period" aria-label="Days per period" required> <input type="number" name="max_balance" step="0.25" min="0.25" placeholder="Cap" aria-label="Maximum balance"> <label>Starts <input type="date" name="starts_on" required></label> <label><input type="checkbox" name="allow_negative"> Allow negative</label> <button>Add policy</button></form>
    <form data-entry-form><select name="employee_id" aria-label="Employee" required>${options(people, 'full_name')}</select> <select name="leave_type_id" aria-label="Leave type" required>${options(types)}</select> <select name="kind" aria-label="Kind"><option>OPENING_BALANCE</option><option>ADJUSTMENT</option></select> <input type="number" name="amount" step="0.25" placeholder="Days" aria-label="Days" required> <input name="note" placeholder="Reason" aria-label="Reason" required> <button>Post entry</button></form>
    <button type="button" data-accrue>Run accrual up to today</button>` : ''}`;
  host.append(box);
  const run = async work => {
    const { error } = await work();
    if (error) return toast(error.code === '23505' ? 'That entry or active policy already exists.' : error.message);
    toast('Saved.'); await reload();
  };
  box.querySelector('[type=search]').addEventListener('input', e => box.querySelectorAll('[data-entry]').forEach(tr => { tr.hidden = !tr.textContent.toLowerCase().includes(e.target.value.toLowerCase()); }));
  const submit = (selector, target, extra) => box.querySelector(selector)?.addEventListener('submit', e => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(e.target));
    run(() => client.from(target).insert({ ...v, ...extra(v), organization_id: orgId }));
  });
  submit('[data-policy]', 'leave_policies', v => ({ max_balance: v.max_balance || null, allow_negative: v.allow_negative === 'on' }));
  submit('[data-entry-form]', 'leave_ledger', () => ({}));
  box.querySelectorAll('[data-toggle]').forEach(b => b.addEventListener('click', () => {
    const p = policies.find(x => x.id === b.dataset.toggle);
    if (confirm(`${p.active ? 'Deactivate' : 'Activate'} ${p.name}? Past entries are not changed.`)) run(() => client.from('leave_policies').update({ active: !p.active }).eq('id', p.id));
  }));
  box.querySelector('[data-accrue]')?.addEventListener('click', () => run(() => client.rpc('run_leave_accrual', { p_org: orgId, p_as_of: new Date().toLocaleDateString('en-CA') })));
}
