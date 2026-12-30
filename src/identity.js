const esc = v => String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const code = v => String(v ?? '').trim().toUpperCase();

// Offers a link only when the employee ID is unique on both sides; a person still confirms it.
export function suggestMapping(person, roster, records, mappings) {
  if (roster.filter(e => code(e.code) === code(person.code)).length !== 1) return null;
  return records.find(r => r.employee_code === code(person.code) && !mappings.some(m => m.employee_id === r.id)) ?? null;
}

export async function mountIdentity(root, client, toast, orgId, roster, schedule, onChange) {
  const host = document.createElement('section');
  host.className = 'panel'; host.textContent = 'Loading mappings…'; root.replaceChildren(host);
  const check = ({ data, error }) => { if (error) throw error; return data; };
  try {
    if (!orgId) { host.textContent = 'No organization selected.'; return; }
    const [records, mappings] = (await Promise.all(['employee_records', 'roster_identity'].map(t => client.from(t).select('*').eq('organization_id', orgId)))).map(check);
    const free = records.filter(r => !mappings.some(m => m.employee_id === r.id));
    host.innerHTML = `<p>${mappings.length} mapped, ${roster.filter(e => !mappings.some(m => m.roster_employee_id === e.id)).length} unmapped.</p>
      <div style="overflow-x:auto"><table style="width:100%;text-align:left"><thead><tr><th>Roster employee</th><th>Employee record</th><th></th></tr></thead><tbody>${roster.map(e => {
      const m = mappings.find(x => x.roster_employee_id === e.id), hint = suggestMapping(e, roster, records, mappings);
      const r = records.find(x => x.id === m?.employee_id);
      return `<tr data-row="${esc(e.id)}"><td>${esc(e.code)} ${esc(e.name)}</td><td>${m ? `${esc(r?.employee_code)} ${esc(r?.full_name)}` : `<select aria-label="Record for ${esc(e.name)}"><option value="">Not mapped</option>${free.map(x => `<option value="${esc(x.id)}" ${x.id === hint?.id ? 'selected' : ''}>${esc(x.employee_code)} ${esc(x.full_name)}</option>`).join('')}</select>${hint ? ' suggested' : ''}`}</td><td><button type="button" ${m ? `data-remove="${esc(m.id)}">Remove` : 'data-save>Confirm'}</button></td></tr>`;
    }).join('') || '<tr><td colspan="3">The roster has no employees.</td></tr>'}</tbody></table></div>`;
    let busy = false;
    const save = async work => {
      if (busy) return; busy = true;
      try { check(await work()); toast('Saved.'); await mountIdentity(root, client, toast, orgId, roster, schedule, onChange); onChange?.(); }
      catch (e) { toast(e.code === '23505' ? 'That person is already mapped.' : e.message); busy = false; }
    };
    host.querySelectorAll('[data-save]').forEach(b => b.addEventListener('click', () => {
      const row = b.closest('tr'), employee_id = row.querySelector('select').value;
      if (!employee_id) return toast('Choose an employee record first.');
      if (!confirm(impactMessage(schedule, row.dataset.row))) return;
      save(() => client.from('roster_identity').insert({ organization_id: orgId, roster_employee_id: row.dataset.row, employee_id }));
    }));
    host.querySelectorAll('[data-remove]').forEach(b => b.addEventListener('click', () => {
      if (confirm(impactMessage(schedule, mappings.find(m => m.id === b.dataset.remove).roster_employee_id))) save(() => client.from('roster_identity').delete().eq('id', b.dataset.remove));
    }));
  } catch (error) { host.textContent = `Could not load mappings: ${error.message}`; }
}

export function impactMessage(schedule, rosterId) {
  const count = schedule?.assignments?.filter(a => a.employeeId === rosterId).length ?? 0;
  if (!count) return 'Change this mapping?';
  return schedule.status === 'PUBLISHED'
    ? `${count} assignments in the published ${schedule.month} roster use this person. It will not be rewritten; generate a new draft and republish if it is wrong. Change the mapping?`
    : `${count} assignments in the ${schedule.month} draft use this person and will be rechecked. Change the mapping?`;
}
