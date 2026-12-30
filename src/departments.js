const esc = v => String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

export function parseDepartment({ code, name, description }) {
  const row = {
    code: String(code ?? '').trim().toUpperCase(),
    name: String(name ?? '').trim(),
    description: String(description ?? '').trim()
  };
  if (!/^[A-Z0-9_-]{2,12}$/.test(row.code)) {
    throw new Error('Code must be 2–12 letters, digits, _ or -.');
  }
  if (!row.name) throw new Error('Name is required.');
  return row;
}

export async function mountDepartments(
  root,
  client,
  toast,
  memberships = [],
  selectedOrganizationId = null,
  onOrganizationChange = () => {}
) {
  const host = document.createElement('section');
  host.className = 'panel';
  host.textContent = 'Loading departments…';
  root.replaceChildren(host);

  const check = ({ data, error }) => {
    if (error) throw error;
    return data;
  };

  try {
    const { data: auth, error: authError } = await client.auth.getUser();
    if (authError) throw authError;
    if (!auth?.user) throw new Error('Your session has expired. Sign in again.');

    // Revalidate active membership. The client-side list is for presentation,
    // not an authorization boundary; Supabase RLS remains authoritative.
    const activeMemberships = check(await client
      .from('org_members')
      .select('organization_id, role')
      .eq('user_id', auth.user.id)
      .eq('active', true));

    const available = memberships.filter(m =>
      activeMemberships.some(active =>
        active.organization_id === m.organization_id &&
        active.role === m.role
      )
    );

    if (!available.length) {
      host.textContent = 'You do not have an active organization membership. Contact your workspace administrator.';
      return;
    }

    const selected = available.find(m =>
      m.organization_id === selectedOrganizationId
    );

    const selectorMarkup = available.length > 1
      ? `<div style="margin-bottom:18px">
          <label for="organizationSelector"><strong>Organization</strong></label>
          <select id="organizationSelector" aria-label="Select organization" style="display:block;max-width:100%;margin-top:6px">
            <option value="">Select an organization</option>
            ${available.map(m =>
              `<option value="${esc(m.organization_id)}" ${m.organization_id === selectedOrganizationId ? 'selected' : ''}>${esc(m.name)}</option>`
            ).join('')}
          </select>
        </div>`
      : `<div style="margin-bottom:18px"><strong>Organization:</strong> ${esc(available[0].name)}</div>`;

    host.innerHTML = selectorMarkup;

    const selector = host.querySelector('#organizationSelector');
    selector?.addEventListener('change', () => {
      const nextId = selector.value;
      if (available.some(m => m.organization_id === nextId)) {
        onOrganizationChange(nextId);
      }
    });

    if (!selected) {
      const message = document.createElement('p');
      message.textContent = 'Select an organization to view its departments.';
      host.append(message);
      return;
    }

    const member = selected;
    const organizationId = member.organization_id;

    const rows = check(await client
      .from('departments')
      .select('*')
      .eq('organization_id', organizationId)
      .order('name'));

    if (!['ORG_ADMIN', 'HR_MANAGER', 'DEPARTMENT_MANAGER'].includes(member.role)) {
      const message = document.createElement('p');
      message.textContent = 'No department screens are available for your role yet.';
      host.append(message);
      return;
    }

    const admin = member.role === 'ORG_ADMIN';
    const inOrg = table => client
      .from(table)
      .select('*')
      .eq('organization_id', organizationId);

    const managers = admin
      ? check(await inOrg('org_members')
          .eq('role', 'DEPARTMENT_MANAGER')
          .eq('active', true))
      : [];

    const mappings = admin
      ? check(await inOrg('manager_departments'))
      : [];

    const options = (list, value, label) => list
      .map(x => `<option value="${esc(x[value])}">${esc(x[label])}</option>`)
      .join('');

    const content = document.createElement('div');
    content.innerHTML = `
      ${admin ? `<form>
        <input name="code" placeholder="Code" aria-label="Code" required>
        <input name="name" placeholder="Name" aria-label="Name" required>
        <input name="description" placeholder="Description" aria-label="Description">
        <button class="primary-button">Add department</button>
      </form>` : ''}
      <input type="search" placeholder="Search departments" aria-label="Search departments">
      <select data-status aria-label="Status">
        <option value="">All</option>
        <option>Active</option>
        <option>Archived</option>
      </select>
      <div style="overflow-x:auto">
        <table style="width:100%;text-align:left">
          <thead>
            <tr><th>Code</th><th>Name</th><th>Description</th><th>Status</th><th></th></tr>
          </thead>
          <tbody>
            ${rows.map(d => `
              <tr>
                <td>${esc(d.code)}</td>
                <td>${esc(d.name)}</td>
                <td>${esc(d.description)}</td>
                <td>${d.archived_at ? 'Archived' : 'Active'}</td>
                <td>${admin ? `
                  <button type="button" data-edit="${esc(d.id)}">Edit</button>
                  <button type="button" data-id="${esc(d.id)}">${d.archived_at ? 'Restore' : 'Archive'}</button>
                ` : ''}</td>
              </tr>
            `).join('') || '<tr><td colspan="5">No departments to show.</td></tr>'}
          </tbody>
        </table>
      </div>
      ${admin ? `
        <h3>Manager assignments</h3>
        <form data-assign>
          <select name="user_id" aria-label="Manager" required>
            ${options(managers, 'user_id', 'user_id')}
          </select>
          <select name="department_id" aria-label="Department" required>
            ${options(rows.filter(d => !d.archived_at), 'id', 'name')}
          </select>
          <button>Assign</button>
        </form>
        <ul>
          ${mappings.map((m, i) => `
            <li>
              ${esc(m.user_id)}:
              ${esc(rows.find(d => d.id === m.department_id)?.name ?? 'Unknown department')}
              <button type="button" data-remove="${i}">Remove</button>
            </li>
          `).join('') || '<li>No assignments yet.</li>'}
        </ul>
      ` : ''}
    `;
    host.append(content);

    const search = content.querySelector('[type=search]');
    const status = content.querySelector('[data-status]');

    const filter = () => content.querySelectorAll('tbody tr').forEach(tr => {
      tr.hidden =
        !tr.textContent.toLowerCase().includes(search.value.toLowerCase()) ||
        (status.value !== '' && tr.cells[3]?.textContent !== status.value);
    });

    search.addEventListener('input', filter);
    status.addEventListener('change', filter);

    let busy = false;
    let editing = null;

    const reload = () => mountDepartments(
      root,
      client,
      toast,
      memberships,
      organizationId,
      onOrganizationChange
    );

const save = async work => {
  if (busy) return;
  busy = true;

  try {
    check(await work());

    const refreshed = await reload();

    if (!refreshed) {
      toast('Saved, but the department list could not be refreshed. Reload the page.');
      return;
    }

    toast('Saved.');
  } catch (error) {
    toast(error.code === '23505'
      ? 'That code or assignment already exists.'
      : error.message);
  } finally {
    busy = false;
  }
};

    content.querySelectorAll('[data-edit]').forEach(button =>
      button.addEventListener('click', () => {
        const row = rows.find(d => d.id === button.dataset.edit);
        const form = content.querySelector('form:not([data-assign])');
        editing = row.id;

        for (const key of ['code', 'name', 'description']) {
          form.elements[key].value = row[key];
        }

        form.querySelector('button').textContent = 'Save changes';
        form.elements.code.focus();
      })
    );

    content.querySelector('[data-assign]')?.addEventListener('submit', e => {
      e.preventDefault();
      save(() => client
        .from('manager_departments')
        .insert({
          ...Object.fromEntries(new FormData(e.target)),
          organization_id: organizationId
        }));
    });

    content.querySelectorAll('[data-remove]').forEach(button =>
      button.addEventListener('click', () => {
        const { user_id, department_id } = mappings[button.dataset.remove];

        if (confirm('Remove this assignment?')) {
          save(() => client
            .from('manager_departments')
            .delete()
            .match({
              organization_id: organizationId,
              user_id,
              department_id
            }));
        }
      })
    );

    content.querySelector('form:not([data-assign])')?.addEventListener('submit', e => {
      e.preventDefault();

      save(() => {
        const row = parseDepartment(Object.fromEntries(new FormData(e.target)));

        return editing
          ? client.from('departments').update(row)
              .eq('organization_id', organizationId)
              .eq('id', editing)
          : client.from('departments').insert({
              ...row,
              organization_id: organizationId
            });
      });
    });

    content.querySelectorAll('[data-id]').forEach(button =>
      button.addEventListener('click', () => {
        const row = rows.find(d => d.id === button.dataset.id);

        if (!row.archived_at && !confirm(`Archive ${row.name}?`)) return;

        save(() => client
          .from('departments')
          .update({
            archived_at: row.archived_at ? null : new Date().toISOString()
          })
          .eq('organization_id', organizationId)
          .eq('id', row.id));
      })
    );
return true;
  } catch (error) {
    host.textContent = `Could not load departments: ${error.message}`;
    return false;
  }
}
