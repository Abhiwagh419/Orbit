const esc = v => String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

export function parseDepartment({ code, name, description }) {
  const row = { code: String(code ?? '').trim().toUpperCase(), name: String(name ?? '').trim(), description: String(description ?? '').trim() };
  if (!/^[A-Z0-9_-]{2,12}$/.test(row.code)) throw new Error('Code must be 2–12 letters, digits, _ or -.');
  if (!row.name) throw new Error('Name is required.');
  return row;
}

export async function mountDepartments(root, client, toast, orgId) {
  const host = document.createElement('section');
  host.className = 'panel';
  host.textContent = 'Loading departments…';
  root.replaceChildren(host);
  const check = ({ data, error }) => { if (error) throw error; return data; };
  try {
    if (!orgId) { host.textContent = 'No organization selected.'; return; }
    const { data: auth } = await client.auth.getUser();
    const member = check(await client.from('org_members').select('organization_id,role').eq('user_id', auth.user.id).eq('organization_id', orgId).eq('active', true))[0];
    if (!member) { host.textContent = 'You no longer have access to this organization.'; return; }
    const rows = check(await client.from('departments').select('*').eq('organization_id', member.organization_id).order('name'));
    if (!['ORG_ADMIN', 'HR_MANAGER', 'DEPARTMENT_MANAGER'].includes(member.role)) { host.textContent = 'Department screens are not available for your role. See Teams.'; return; }
    const admin = member.role === 'ORG_ADMIN';
    const inOrg = table => client.from(table).select('*').eq('organization_id', member.organization_id);
    const managers = admin ? check(await inOrg('org_members').eq('role', 'DEPARTMENT_MANAGER').eq('active', true)) : [];
    const mappings = admin ? check(await inOrg('manager_departments')) : [];
    const options = (list, value, label) => list.map(x => `<option value="${esc(x[value])}">${esc(x[label])}</option>`).join('');
    host.innerHTML = `${admin ? `<form><input name="code" placeholder="Code" aria-label="Code" required> <input name="name" placeholder="Name" aria-label="Name" required> <input name="description" placeholder="Description" aria-label="Description"> <button class="primary-button">Add department</button></form>` : ''}
      <input type="search" placeholder="Search departments" aria-label="Search departments"> <select data-status aria-label="Status"><option value="">All</option><option>Active</option><option>Archived</option></select>
      <div style="overflow-x:auto"><table style="width:100%;text-align:left"><thead><tr><th>Code</th><th>Name</th><th>Description</th><th>Status</th><th></th></tr></thead><tbody>${rows.map(d => `<tr><td>${esc(d.code)}</td><td>${esc(d.name)}</td><td>${esc(d.description)}</td><td>${d.archived_at ? 'Archived' : 'Active'}</td><td>${admin ? `<button type="button" data-edit="${esc(d.id)}">Edit</button> <button type="button" data-id="${esc(d.id)}">${d.archived_at ? 'Restore' : 'Archive'}</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="5">No departments to show.</td></tr>'}</tbody></table></div>${admin ? `<h3>Manager assignments</h3><form data-assign><select name="user_id" aria-label="Manager" required>${options(managers, 'user_id', 'user_id')}</select> <select name="department_id" aria-label="Department" required>${options(rows.filter(d => !d.archived_at), 'id', 'name')}</select> <button>Assign</button></form><ul>${mappings.map((m, i) => `<li>${esc(m.user_id)}: ${esc(rows.find(d => d.id === m.department_id)?.name)} <button type="button" data-remove="${i}">Remove</button></li>`).join('') || '<li>No assignments yet.</li>'}</ul>` : ''}`;
    const search = host.querySelector('[type=search]'), status = host.querySelector('[data-status]');
    const filter = () => host.querySelectorAll('tbody tr').forEach(tr => {
      tr.hidden = !tr.textContent.toLowerCase().includes(search.value.toLowerCase()) || (status.value !== '' && tr.cells[3]?.textContent !== status.value);
    });
    search.addEventListener('input', filter); status.addEventListener('change', filter);
    let busy = false, editing = null;
    const save = async work => {
      if (busy) return;
      busy = true;
      try { check(await work()); await mountDepartments(root, client, toast, orgId); toast('Saved.'); }
      catch (error) { toast(error.code === '23505' ? 'That code or assignment already exists.' : error.message); }
      finally { busy = false; }
    };
    host.querySelectorAll('[data-edit]').forEach(button => button.addEventListener('click', () => {
      const row = rows.find(d => d.id === button.dataset.edit), form = host.querySelector('form:not([data-assign])');
      editing = row.id;
      for (const key of ['code', 'name', 'description']) form.elements[key].value = row[key];
      form.querySelector('button').textContent = 'Save changes';
      form.elements.code.focus();
    }));
    host.querySelector('[data-assign]')?.addEventListener('submit', e => {
      e.preventDefault();
      save(() => client.from('manager_departments').insert({ ...Object.fromEntries(new FormData(e.target)), organization_id: member.organization_id }));
    });
    host.querySelectorAll('[data-remove]').forEach(button => button.addEventListener('click', () => {
      const { user_id, department_id } = mappings[button.dataset.remove];
      if (confirm('Remove this assignment?')) save(() => client.from('manager_departments').delete().match({ user_id, department_id }));
    }));
    host.querySelector('form:not([data-assign])')?.addEventListener('submit', e => {
      e.preventDefault();
      save(async () => {
        const row = parseDepartment(Object.fromEntries(new FormData(e.target)));
        return editing ? client.from('departments').update(row).eq('id', editing) : client.from('departments').insert({ ...row, organization_id: member.organization_id });
      });
    });
    host.querySelectorAll('[data-id]').forEach(button => button.addEventListener('click', () => {
      const row = rows.find(d => d.id === button.dataset.id);
      if (!row.archived_at && !confirm(`Archive ${row.name}?`)) return;
      save(() => client.from('departments').update({ archived_at: row.archived_at ? null : new Date().toISOString() }).eq('id', row.id));
    }));
  } catch (error) {
    host.textContent = `Could not load departments: ${error.message}`;
  }
}
