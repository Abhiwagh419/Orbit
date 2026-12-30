const esc = v => String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

export function parseDepartment({ code, name, description }) {
  const row = { code: String(code ?? '').trim().toUpperCase(), name: String(name ?? '').trim(), description: String(description ?? '').trim() };
  if (!/^[A-Z0-9_-]{2,12}$/.test(row.code)) throw new Error('Code must be 2–12 letters, digits, _ or -.');
  if (!row.name) throw new Error('Name is required.');
  return row;
}

export async function mountDepartments(root, client, toast) {
  const host = document.createElement('section');
  host.className = 'panel';
  host.textContent = 'Loading departments…';
  root.replaceChildren(host);
  const check = ({ data, error }) => { if (error) throw error; return data; };
  try {
    const { data: auth } = await client.auth.getUser();
    const member = check(await client.from('org_members').select('organization_id,role').eq('user_id', auth.user.id).eq('active', true).limit(1))[0];
    if (!member) { host.textContent = 'Your account is not in an organization yet. See docs/DEPARTMENTS.md.'; return; }
    const rows = check(await client.from('departments').select('*').eq('organization_id', member.organization_id).order('name'));
    const admin = member.role === 'ORG_ADMIN';
    host.innerHTML = `${admin ? `<form><input name="code" placeholder="Code" aria-label="Code" required> <input name="name" placeholder="Name" aria-label="Name" required> <input name="description" placeholder="Description" aria-label="Description"> <button class="primary-button">Add department</button></form>` : ''}
      <input type="search" placeholder="Search departments" aria-label="Search departments">
      <div style="overflow-x:auto"><table style="width:100%;text-align:left"><thead><tr><th>Code</th><th>Name</th><th>Description</th><th>Status</th><th></th></tr></thead><tbody>${rows.map(d => `<tr><td>${esc(d.code)}</td><td>${esc(d.name)}</td><td>${esc(d.description)}</td><td>${d.archived_at ? 'Archived' : 'Active'}</td><td>${admin ? `<button data-id="${esc(d.id)}">${d.archived_at ? 'Restore' : 'Archive'}</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="5">No departments to show.</td></tr>'}</tbody></table></div>`;
    host.querySelector('[type=search]').addEventListener('input', e => {
      const q = e.target.value.toLowerCase();
      host.querySelectorAll('tbody tr').forEach(tr => { tr.hidden = !tr.textContent.toLowerCase().includes(q); });
    });
    const save = async work => {
      try { check(await work()); await mountDepartments(root, client, toast); toast('Department saved.'); }
      catch (error) { toast(error.code === '23505' ? 'That department code already exists.' : error.message); }
    };
    host.querySelector('form')?.addEventListener('submit', e => {
      e.preventDefault();
      save(async () => client.from('departments').insert({ ...parseDepartment(Object.fromEntries(new FormData(e.target))), organization_id: member.organization_id }));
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
