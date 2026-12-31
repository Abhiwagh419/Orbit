import { withRetry } from './retry.js';
import { leaveError } from './leaveErrors.js';
import { mountLedger } from './ledger.js';
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
export function leaveActions(r, { own, approver, today }) {
  const open = r.status === 'PENDING', live = open || r.status === 'APPROVED';
  if (own) return open || (live && r.start_date > today) ? ['CANCELLED'] : [];
  if (!approver) return [];
  return open ? ['APPROVED', 'REJECTED', 'CANCELLED'] : live ? ['CANCELLED'] : [];
}

// What a reader needs to know about a request's approval chain.
export function stageSummary(steps, status) {
  if (!steps.length) return '';
  const ordered = [...steps].sort((a, b) => a.step - b.step), label = s => s.approver.replaceAll('_', ' ').toLowerCase();
  const done = ordered.filter(s => s.status !== 'PENDING').map(s => `${label(s)} ${s.status.toLowerCase()}${s.overridden ? ' (admin override)' : ''}${s.comment ? `: ${s.comment}` : ''}`);
  const next = status === 'PENDING' ? ordered.findIndex(s => s.status === 'PENDING') : -1;
  return [next < 0 ? '' : `waiting for ${label(ordered[next])}, step ${next + 1} of ${ordered.length}`, ...done].filter(Boolean).join('; ');
}

export async function mountLeave(root, client, toast, orgId) {
  const host = document.createElement('section');
  host.className = 'panel'; host.textContent = 'Loading leave…'; root.replaceChildren(host);
  const check = ({ data, error }) => { if (error) throw error; return data; };
  try {
    if (!orgId) { host.textContent = 'No organization selected.'; return; }
    const { data: auth } = await client.auth.getUser();
    const from = t => client.from(t).select('*').eq('organization_id', orgId);
    const me = check(await from('org_members').eq('user_id', auth.user.id).eq('active', true))[0];
    if (!me) { host.textContent = 'You no longer have access to this organization.'; return; }
    const [types, requests, people, steps, chain] = (await Promise.all(['leave_types', 'leave_requests', 'employee_records', 'leave_request_stages', 'leave_approval_stages'].map(from))).map(check);
    const self = people.find(p => p.user_id === me.user_id), hr = ['ORG_ADMIN', 'HR_MANAGER'].includes(me.role);
    const today = new Date().toLocaleDateString('en-CA');
    const options = list => list.map(t => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join('');
    host.innerHTML = `${hr ? '<form data-type><input name="code" placeholder="Type code" aria-label="Type code" required> <input name="name" placeholder="Type name" aria-label="Type name" required> <label><input type="checkbox" name="paid" checked> Paid</label> <button>Add leave type</button></form>' : ''}
      ${self ? `<form data-request><select name="leave_type_id" aria-label="Leave type" required>${options(types.filter(t => !t.archived_at && t.tracking !== 'DISABLED'))}</select> <label>From <input type="date" name="start_date" required></label> <label>To <input type="date" name="end_date" required></label> <input name="note" placeholder="Note (optional)" aria-label="Note"> <button>Request leave</button></form>` : '<p>Your account is not linked to an employee record, so you cannot request leave.</p>'}
      <div style="overflow-x:auto"><table style="width:100%;text-align:left"><thead><tr><th>Employee</th><th>Type</th><th>Dates</th><th>Status</th><th>Note</th><th></th></tr></thead><tbody>${requests.sort((a, b) => b.start_date.localeCompare(a.start_date)).map(r => `<tr><td>${esc(people.find(p => p.id === r.employee_id)?.full_name)}</td><td>${esc(types.find(t => t.id === r.leave_type_id)?.name)}</td><td>${esc(r.start_date)} to ${esc(r.end_date)}</td><td>${esc(r.status)} <small>${esc(stageSummary(steps.filter(s => s.request_id === r.id), r.status))}</small></td><td>${esc(r.note)} ${esc(r.decision_comment)}</td><td>${leaveActions(r, { own: r.employee_id === self?.id, approver: me.role !== 'EMPLOYEE' || Boolean(self && people.find(p => p.id === r.employee_id)?.manager_id === self.id), today }).map(a => `<button type="button" data-id="${esc(r.id)}" data-to="${a}">${{ APPROVED: 'Approve', REJECTED: 'Reject', CANCELLED: 'Cancel' }[a]}</button>`).join(' ')}</td></tr>`).join('') || '<tr><td colspan="6">No leave requests.</td></tr>'}</tbody></table></div>`;
    let busy = false;
    const save = async work => {
      if (busy) return; busy = true;
      try { check(await withRetry(work)); toast('Saved.'); await mountLeave(root, client, toast, orgId); }
      catch (e) { toast(leaveError(e)); busy = false; }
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
      if (comment === null) return;
      if (b.dataset.to !== 'CANCELLED' && steps.some(s => s.request_id === b.dataset.id)) save(() => client.rpc('decide_leave', { p_request: b.dataset.id, p_approve: b.dataset.to === 'APPROVED', p_comment: comment }));
      else save(() => client.from('leave_requests').update({ status: b.dataset.to, decision_comment: comment }).eq('id', b.dataset.id));
    }));
    if (me.role === 'ORG_ADMIN') {
      const box = document.createElement('div');
      box.innerHTML = `<h3>Approval steps</h3><p>Types with no steps need one approval. Changes apply to new requests.</p><ul>${[...chain].sort((a, b) => a.leave_type_id.localeCompare(b.leave_type_id) || a.step - b.step).map(c => `<li>${esc(types.find(t => t.id === c.leave_type_id)?.name)}: ${c.step}. ${esc(c.approver.replaceAll('_', ' '))} <button type="button" data-unstep="${esc(c.id)}">Remove</button></li>`).join('')}</ul><form><select name="leave_type_id" aria-label="Leave type" required>${options(types)}</select> <select name="approver" aria-label="Approver"><option>REPORTING_MANAGER</option><option>DEPARTMENT_MANAGER</option><option>HR_MANAGER</option><option>ORG_ADMIN</option></select> <button>Add step</button></form>`;
      host.append(box);
      box.querySelector('form').addEventListener('submit', e => {
        e.preventDefault();
        const v = Object.fromEntries(new FormData(e.target));
        const step = Math.max(0, ...chain.filter(c => c.leave_type_id === v.leave_type_id).map(c => c.step)) + 1;
        save(() => client.from('leave_approval_stages').insert({ ...v, step, organization_id: orgId }));
      });
      box.querySelectorAll('[data-unstep]').forEach(b => b.addEventListener('click', () => { if (confirm('Remove this step?')) save(() => client.from('leave_approval_stages').delete().eq('id', b.dataset.unstep)); }));
    }
    await mountLedger(host, client, toast, orgId, { types, people, hr, reload: () => mountLeave(root, client, toast, orgId) });
  } catch (error) { host.textContent = `Could not load leave. ${leaveError(error)}`; }
}

// Matches on employee ID only, never on names. Ambiguous or missing IDs are reported, not guessed.
export function syncLeave(requests, records, rosterEmployees, absences, mappings = [], month, history = []) {
  const result = absences.filter(a => !['LEAVE_REQUEST', 'EMPLOYEE_STATUS'].includes(a.source)), unmatched = new Set();
  for (const r of requests.filter(x => x.status === 'APPROVED')) {
    const record = records.find(p => p.id === r.employee_id);
    const matches = rosterMatches(record, rosterEmployees, mappings);
    if (matches.length !== 1) { unmatched.add(record?.employee_code ?? r.employee_id); continue; }
    for (let t = Date.parse(r.start_date); t <= Date.parse(r.end_date); t += 864e5) {
      const date = new Date(t).toISOString().slice(0, 10), employeeId = matches[0].id;
      if (!result.some(a => a.employeeId === employeeId && a.date === date)) result.push({ id: `leave-${r.id}-${date}`, employeeId, date, type: 'LEAVE', source: 'LEAVE_REQUEST' });
    }
  }
  // Inactive people are unavailable for the whole month being scheduled.
  for (const record of month ? records : []) {
    const matches = rosterMatches(record, rosterEmployees, mappings);
    if (matches.length !== 1) continue;
    for (let t = Date.parse(`${month}-01`); new Date(t).toISOString().startsWith(month); t += 864e5) {
      const date = new Date(t).toISOString().slice(0, 10), employeeId = matches[0].id;
      if (statusOn(history, record, date) === 'ACTIVE' && !(date < record.joined_on)) continue;
      if (!result.some(a => a.employeeId === employeeId && a.date === date)) result.push({ id: `status-${record.id}-${date}`, employeeId, date, type: 'INACTIVE', source: 'EMPLOYEE_STATUS' });
    }
  }
  return { absences: result, unmatched: [...unmatched] };
}

// Same rule as the database guard: a confirmed mapping wins, otherwise the employee ID of an unmapped person.
function rosterMatches(record, rosterEmployees, mappings) {
  if (!record) return [];
  const mapped = mappings.find(m => m.employee_id === record.id);
  return rosterEmployees.filter(e => mapped ? e.id === mapped.roster_employee_id
    : String(e.code).trim().toUpperCase() === record.employee_code && !mappings.some(m => m.roster_employee_id === e.id));
}

// Mirrors employee_status_on in migration 019. Every status except ACTIVE, including ON_LEAVE, is ineligible.
export function statusOn(history, record, date) {
  const rows = history.filter(h => h.employee_id === record.id && h.status_change !== false);
  if (!rows.length) return record.status;
  return rows.filter(h => h.effective_on <= date).sort((a, b) => b.effective_on.localeCompare(a.effective_on) || b.id - a.id)[0]?.status ?? 'ACTIVE';
}
