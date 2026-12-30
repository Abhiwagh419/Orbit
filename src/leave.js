const esc = v => String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
export function leaveActions(r, { own, approver, today }) {
  const open = r.status === 'PENDING', live = open || r.status === 'APPROVED';
  if (own) return open || (live && r.start_date > today) ? ['CANCELLED'] : [];
  if (!approver) return [];
  return open ? ['APPROVED', 'REJECTED', 'CANCELLED'] : live ? ['CANCELLED'] : [];
}

export async function mountLeave(root, client, toast, orgId, applyToRoster) {
  const host = document.createElement('section');
  host.className = 'panel'; host.textContent = 'Loading leave…'; root.replaceChildren(host);
  const check = ({ data, error }) => { if (error) throw error; return data; };
  try {
    if (!orgId) { host.textContent = 'No organization selected.'; return; }
    const { data: auth } = await client.auth.getUser();
    const from = t => client.from(t).select('*').eq('organization_id', orgId);
    const me = check(await from('org_members').eq('user_id', auth.user.id).eq('active', true))[0];
    if (!me) { host.textContent = 'You no longer have access to this organization.'; return; }
    const [types, requests, people] = (await Promise.all(['leave_types', 'leave_requests', 'employee_records'].map(from))).map(check);
    const self = people.find(p => p.user_id === me.user_id), hr = ['ORG_ADMIN', 'HR_MANAGER'].includes(me.role);
    const today = new Date().toLocaleDateString('en-CA');
    const options = list => list.map(t => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join('');
    host.innerHTML = `${applyToRoster ? '<button type="button" data-apply>Apply approved leave to roster</button>' : ''}${hr ? '<form data-type><input name="code" placeholder="Type code" aria-label="Type code" required> <input name="name" placeholder="Type name" aria-label="Type name" required> <label><input type="checkbox" name="paid" checked> Paid</label> <button>Add leave type</button></form>' : ''}
      ${self ? `<form data-request><select name="leave_type_id" aria-label="Leave type" required>${options(types.filter(t => !t.archived_at))}</select> <label>From <input type="date" name="start_date" required></label> <label>To <input type="date" name="end_date" required></label> <input name="note" placeholder="Note (optional)" aria-label="Note"> <button>Request leave</button></form>` : '<p>Your account is not linked to an employee record, so you cannot request leave.</p>'}
      <div style="overflow-x:auto"><table style="width:100%;text-align:left"><thead><tr><th>Employee</th><th>Type</th><th>Dates</th><th>Status</th><th>Note</th><th></th></tr></thead><tbody>${requests.sort((a, b) => b.start_date.localeCompare(a.start_date)).map(r => `<tr><td>${esc(people.find(p => p.id === r.employee_id)?.full_name)}</td><td>${esc(types.find(t => t.id === r.leave_type_id)?.name)}</td><td>${esc(r.start_date)} to ${esc(r.end_date)}</td><td>${esc(r.status)}</td><td>${esc(r.note)} ${esc(r.decision_comment)}</td><td>${leaveActions(r, { own: r.employee_id === self?.id, approver: me.role !== 'EMPLOYEE', today }).map(a => `<button type="button" data-id="${esc(r.id)}" data-to="${a}">${{ APPROVED: 'Approve', REJECTED: 'Reject', CANCELLED: 'Cancel' }[a]}</button>`).join(' ')}</td></tr>`).join('') || '<tr><td colspan="6">No leave requests.</td></tr>'}</tbody></table></div>`;
    host.querySelector('[data-apply]')?.addEventListener('click', () => applyToRoster(requests, people));
    let busy = false;
    const save = async work => {
      if (busy) return; busy = true;
      try { check(await work()); toast('Saved.'); await mountLeave(root, client, toast, orgId, applyToRoster); }
      catch (e) { toast(e.code === '23P01' ? 'These dates overlap another request.' : e.code === '23505' ? 'That code already exists.' : e.message); busy = false; }
    };
    const submit = (selector, table, extra) => host.querySelector(selector)?.addEventListener('submit', e => {
      e.preventDefault();
      const v = Object.fromEntries(new FormData(e.target));
      save(() => client.from(table).insert({ ...v, ...extra(v), organization_id: orgId }));
    });
    submit('[data-type]', 'leave_types', v => ({ code: v.code.trim().toUpperCase(), paid: v.paid === 'on' }));
    submit('[data-request]', 'leave_requests', () => ({ employee_id: self.id }));
    host.querySelectorAll('[data-to]').forEach(b => b.addEventListener('click', () => {
      const comment = prompt(`${b.textContent} this request? Add an optional comment.`);
      if (comment !== null) save(() => client.from('leave_requests').update({ status: b.dataset.to, decision_comment: comment }).eq('id', b.dataset.id));
    }));
  } catch (error) { host.textContent = `Could not load leave: ${error.message}`; }
}

// Matches on employee ID only, never on names. Ambiguous or missing IDs are reported, not guessed.
export function syncLeave(requests, records, rosterEmployees, absences) {
  const result = absences.filter(a => a.source !== 'LEAVE_REQUEST'), unmatched = new Set();
  for (const r of requests.filter(x => x.status === 'APPROVED')) {
    const record = records.find(p => p.id === r.employee_id);
    const matches = rosterEmployees.filter(e => record && String(e.code).trim().toUpperCase() === record.employee_code);
    if (matches.length !== 1) { unmatched.add(record?.employee_code ?? r.employee_id); continue; }
    for (let t = Date.parse(r.start_date); t <= Date.parse(r.end_date); t += 864e5) {
      const date = new Date(t).toISOString().slice(0, 10), employeeId = matches[0].id;
      if (!result.some(a => a.employeeId === employeeId && a.date === date)) result.push({ id: `leave-${r.id}-${date}`, employeeId, date, type: 'LEAVE', source: 'LEAVE_REQUEST' });
    }
  }
  return { absences: result, unmatched: [...unmatched] };
}
