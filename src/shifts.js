import { mountShiftLinks } from './shiftSync.js';
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const minutes = t => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
export const shiftSpan = (start, end) => ({ duration: (minutes(end) - minutes(start) + 1440) % 1440, overnight: minutes(end) < minutes(start) });

export function parseShift(v) {
  const row = { code: String(v.code ?? '').trim().toUpperCase(), name: String(v.name ?? '').trim(), start_time: v.start_time, end_time: v.end_time, break_minutes: Number(v.break_minutes || 0) };
  if (!/^[A-Z0-9_-]{2,12}$/.test(row.code) || !row.name) throw new Error('A valid code and a name are required.');
  if (!row.start_time || !row.end_time) throw new Error('Start and end times are required.');
  if (!Number.isInteger(row.break_minutes) || row.break_minutes < 0 || row.break_minutes >= shiftSpan(row.start_time, row.end_time).duration) throw new Error('Break must be shorter than the shift.');
  return row;
}

export async function mountShifts(root, client, toast, orgId, roster) {
  const host = document.createElement('section');
  host.className = 'panel'; host.textContent = 'Loading shifts…'; root.replaceChildren(host);
  const check = ({ data, error }) => { if (error) throw error; return data; };
  const $ = s => host.querySelector(s), all = s => host.querySelectorAll(s);
  try {
    if (!orgId) { host.textContent = 'No organization selected.'; return; }
    const { data: auth } = await client.auth.getUser();
    const from = t => client.from(t).select('*').eq('organization_id', orgId);
    const me = check(await from('org_members').eq('user_id', auth.user.id).eq('active', true))[0];
    if (!me) { host.textContent = 'You no longer have access to this organization.'; return; }
    const [shifts, departments, people, eligible, managed] = (await Promise.all(['shifts', 'departments', 'employee_records', 'employee_shifts', 'manager_departments'].map(from))).map(check);
    const admin = me.role === 'ORG_ADMIN', manager = me.role === 'DEPARTMENT_MANAGER';
    const mine = managed.filter(m => m.user_id === me.user_id).map(m => m.department_id);
    const canEdit = s => admin || (manager && mine.includes(s.department_id));
    const assign = admin || manager || me.role === 'HR_MANAGER';
    const dept = id => id ? departments.find(d => d.id === id)?.name ?? '—' : 'All departments';
    const options = pairs => pairs.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join('');
    const scope = [...(admin ? [['', 'All departments']] : []), ...departments.filter(d => !d.archived_at && (admin || mine.includes(d.id))).map(d => [d.id, d.name])];
    host.innerHTML = `${admin || manager ? `<form data-shift><select name="department_id" aria-label="Department">${options(scope)}</select> <input name="code" placeholder="Code" aria-label="Code" required> <input name="name" placeholder="Name" aria-label="Name" required> <label>Start <input type="time" name="start_time" required></label> <label>End <input type="time" name="end_time" required></label> <label>Break (min) <input type="number" name="break_minutes" min="0" value="0"></label> <button>Add shift</button></form>` : ''}
      <div style="overflow-x:auto"><table style="width:100%;text-align:left"><thead><tr><th>Shift</th><th>Hours</th><th>Paid</th><th>Department</th><th>Status</th><th></th></tr></thead><tbody>${shifts.map(s => `<tr><td>${esc(s.code)} ${esc(s.name)}</td><td>${esc(s.start_time.slice(0, 5))}–${esc(s.end_time.slice(0, 5))}${shiftSpan(s.start_time, s.end_time).overnight ? ' (next day)' : ''}</td><td>${(s.paid_minutes / 60).toFixed(2)} h</td><td>${esc(dept(s.department_id))}</td><td>${s.archived_at ? 'Archived' : 'Active'}</td><td>${canEdit(s) ? `<button type="button" data-edit="${esc(s.id)}">Edit</button> <button type="button" data-archive="${esc(s.id)}">${s.archived_at ? 'Restore' : 'Archive'}</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="6">No shifts yet.</td></tr>'}</tbody></table></div>
      <h3>Shift eligibility</h3>${assign ? `<form data-eligible><select name="shift_id" aria-label="Shift" required>${options(shifts.filter(s => !s.archived_at).map(s => [s.id, s.name]))}</select> <select name="employee_id" aria-label="Employee" required>${options(people.filter(p => p.status !== 'ARCHIVED').map(p => [p.id, p.full_name]))}</select> <button>Make eligible</button></form>` : ''}
      <ul>${eligible.map(x => `<li>${esc(people.find(p => p.id === x.employee_id)?.full_name)}: ${esc(shifts.find(s => s.id === x.shift_id)?.name)} ${assign ? `<button type="button" data-remove="${esc(x.id)}">Remove</button>` : ''}</li>`).join('') || '<li>None.</li>'}</ul>`;
    let busy = false, editing = null;
    const save = async work => {
      if (busy) return; busy = true;
      try { check(await work()); toast('Saved.'); await mountShifts(root, client, toast, orgId, roster); roster?.onChange(); }
      catch (e) { toast(e.code === '23505' ? 'That shift code or eligibility already exists.' : e.message); busy = false; }
    };
    const form = $('[data-shift]');
    form?.addEventListener('submit', e => {
      e.preventDefault();
      const v = Object.fromEntries(new FormData(form));
      save(async () => editing ? client.from('shifts').update(parseShift(v)).eq('id', editing)
        : client.from('shifts').insert({ ...parseShift(v), department_id: v.department_id || null, organization_id: orgId }));
    });
    all('[data-edit]').forEach(b => b.addEventListener('click', () => {
      const s = shifts.find(x => x.id === b.dataset.edit);
      editing = s.id;
      for (const k of ['code', 'name', 'break_minutes']) form.elements[k].value = s[k];
      for (const k of ['start_time', 'end_time']) form.elements[k].value = s[k].slice(0, 5);
      form.elements.department_id.disabled = true;
      form.querySelector('button').textContent = 'Save changes';
      form.elements.code.focus();
    }));
    all('[data-archive]').forEach(b => b.addEventListener('click', () => {
      const s = shifts.find(x => x.id === b.dataset.archive);
      if (s.archived_at || confirm(`Archive ${s.name}?`)) save(() => client.from('shifts').update({ archived_at: s.archived_at ? null : new Date().toISOString() }).eq('id', s.id));
    }));
    $('[data-eligible]')?.addEventListener('submit', e => {
      e.preventDefault();
      save(() => client.from('employee_shifts').insert({ ...Object.fromEntries(new FormData(e.target)), organization_id: orgId }));
    });
    all('[data-remove]').forEach(b => b.addEventListener('click', () => { if (confirm('Remove eligibility?')) save(() => client.from('employee_shifts').delete().eq('id', b.dataset.remove)); }));
    if (roster && admin) await mountShiftLinks(host, client, toast, orgId, roster, shifts, () => mountShifts(root, client, toast, orgId, roster));
  } catch (error) { host.textContent = `Could not load shifts: ${error.message}`; }
}
