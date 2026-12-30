const esc = v => String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
export function pageOf(rows, page, size = 10) {
  const pages = Math.max(1, Math.ceil(rows.length / size)), current = Math.min(Math.max(page, 0), pages - 1);
  return { items: rows.slice(current * size, (current + 1) * size), page: current, pages };
}

export async function mountTeams(root, client, toast, orgId, openId) {
  const host = document.createElement('section');
  host.className = 'panel'; host.textContent = 'Loading teams…'; root.replaceChildren(host);
  const check = ({ data, error }) => { if (error) throw error; return data; };
  const $ = s => host.querySelector(s), all = s => host.querySelectorAll(s);
  try {
    if (!orgId) { host.textContent = 'No organization selected.'; return; }
    const { data: auth } = await client.auth.getUser();
    const from = t => client.from(t).select('*').eq('organization_id', orgId);
    const me = check(await from('org_members').eq('user_id', auth.user.id).eq('active', true))[0];
    if (!me) { host.textContent = 'You no longer have access to this organization.'; return; }
    const [teams, departments, members, supervisors] = (await Promise.all(['teams', 'departments', 'team_members', 'team_supervisors'].map(from))).map(check);
    const manage = ['ORG_ADMIN', 'HR_MANAGER', 'DEPARTMENT_MANAGER'].includes(me.role), assignSupervisors = manage && me.role !== 'HR_MANAGER';
    const people = manage ? check(await from('org_members').eq('active', true)) : [];
    const dept = id => departments.find(d => d.id === id)?.name ?? '—';
    const current = (list, id) => list.filter(x => x.team_id === id && !x.ended_at);
    const options = (ids, selected) => ids.map(([v, l]) => `<option value="${esc(v)}" ${v === selected ? 'selected' : ''}>${esc(l)}</option>`).join('');
    const fields = t => `<input name="code" placeholder="Code" aria-label="Code" pattern="[A-Za-z0-9_\\-]{2,12}" required value="${esc(t?.code)}"> <input name="name" placeholder="Name" aria-label="Name" required value="${esc(t?.name)}"> <input name="description" placeholder="Description" aria-label="Description" value="${esc(t?.description)}">`;
    const reload = id => mountTeams(root, client, toast, orgId, id);
    let busy = false;
    const save = async work => {
      if (busy) return; busy = true;
      try { check(await work()); toast('Saved.'); await reload(openId); }
      catch (e) { toast(e.code === '23505' ? 'That code or assignment already exists.' : e.message); busy = false; }
    };
    const submit = (selector, work) => $(selector)?.addEventListener('submit', e => {
      e.preventDefault();
      const values = Object.fromEntries(new FormData(e.target));
      if (values.code) values.code = values.code.trim().toUpperCase();
      save(() => work(values));
    });
    const team = teams.find(t => t.id === openId);
    if (team) {
      const mine = current(members, team.id), leads = current(supervisors, team.id);
      const audit = me.role === 'ORG_ADMIN' ? check(await from('org_audit_events').in('entity_type', ['teams', 'team_members', 'team_supervisors']).order('id', { ascending: false }).limit(200))
        .filter(a => a.entity_id === team.id || a.after_data?.team_id === team.id).slice(0, 10) : [];
      const list = (rows, table, can) => rows.map(r => `<li>${esc(r.user_id)} ${can ? `<button type="button" data-end="${table}:${esc(r.id)}">Remove</button>` : ''}</li>`).join('') || '<li>None.</li>';
      const add = (name, ids, label) => `<form data-add="${name}"><select name="user_id" aria-label="${label}" required>${options(ids.map(p => [p.user_id, p.user_id]))}</select> <button>${label}</button></form>`;
      host.innerHTML = `<button type="button" data-back>← All teams</button>
        <h3>${esc(team.name)} (${esc(team.code)})</h3><p>${esc(dept(team.department_id))} · ${team.archived_at ? 'Archived' : 'Active'} · ${esc(team.description)}</p><p>Lead: ${esc(team.lead_user_id ?? 'None')}</p>
        ${manage ? `<form data-edit>${fields(team)} <button>Save changes</button></form><form data-lead><select name="lead_user_id" aria-label="Team lead">${options([['', 'No lead'], ...mine.map(m => [m.user_id, m.user_id])], team.lead_user_id)}</select> <button>Set lead</button></form><button type="button" data-archive>${team.archived_at ? 'Restore' : 'Archive'}</button>` : ''}
        <h4>Members</h4><ul>${list(mine, 'team_members', manage)}</ul>${manage && !team.archived_at ? add('team_members', people, 'Add or transfer member') : ''}
        <h4>Supervisors</h4><ul>${list(leads, 'team_supervisors', assignSupervisors)}</ul>${assignSupervisors && !team.archived_at ? add('team_supervisors', people.filter(p => p.role === 'SUPERVISOR'), 'Assign supervisor') : ''}
        <h4>Membership history</h4><ul>${members.filter(m => m.team_id === team.id && m.ended_at).map(m => `<li>${esc(m.user_id)}: ${esc(m.started_at.slice(0, 10))} to ${esc(m.ended_at.slice(0, 10))}</li>`).join('') || '<li>None.</li>'}</ul>
        ${me.role === 'ORG_ADMIN' ? `<h4>Recent audit events</h4><ul>${audit.map(a => `<li>${esc(a.created_at.slice(0, 16))} ${esc(a.action)} ${esc(a.entity_type)} by ${esc(a.actor_id)}</li>`).join('') || '<li>None.</li>'}</ul>` : ''}`;
      $('[data-back]').addEventListener('click', () => reload());
      const update = values => client.from('teams').update(values).eq('id', team.id);
      submit('[data-edit]', update);
      submit('[data-lead]', v => update({ lead_user_id: v.lead_user_id || null }));
      $('[data-archive]')?.addEventListener('click', () => { if (team.archived_at || confirm(`Archive ${team.name}?`)) save(() => update({ archived_at: team.archived_at ? null : new Date().toISOString() })); });
      for (const name of ['team_members', 'team_supervisors']) submit(`[data-add="${name}"]`, v => client.from(name).insert({ ...v, team_id: team.id, organization_id: orgId }));
      all('[data-end]').forEach(b => b.addEventListener('click', () => {
        const [table, id] = b.dataset.end.split(':');
        if (confirm('Remove this assignment? History is kept.')) save(() => client.from(table).update({ ended_at: new Date().toISOString() }).eq('id', id));
      }));
      return;
    }
    const active = teams.filter(t => !t.archived_at), open = departments.filter(d => !d.archived_at);
    host.innerHTML = `<p>${teams.length} teams · ${active.length} active · ${teams.length - active.length} archived${manage ? ` · ${active.filter(t => !t.lead_user_id).length} without a lead · ${active.filter(t => current(supervisors, t.id).length).length} with supervisors` : ''}</p>
      <p>${departments.map(d => `${esc(d.name)}: ${teams.filter(t => t.department_id === d.id).length}`).join(' · ')}</p>
      ${manage ? `<form data-create><select name="department_id" aria-label="Department" required>${options(open.map(d => [d.id, d.name]))}</select> ${fields()} <button>Create team</button></form>` : ''}
      <input type="search" placeholder="Search teams" aria-label="Search teams"> <select data-dept aria-label="Department filter">${options([['', 'All departments'], ...departments.map(d => [d.id, d.name])])}</select> <select data-status aria-label="Status">${options([['', 'All'], ['active', 'Active'], ['archived', 'Archived']])}</select> <select data-sort aria-label="Sort by">${options([['name', 'Name'], ['code', 'Code'], ['created_at', 'Created']])}</select>
      <div style="overflow-x:auto"><table style="width:100%;text-align:left"><thead><tr><th>Name</th><th>Code</th><th>Department</th><th>Lead</th><th>Supervisors</th><th>Members</th><th>Status</th><th>Created</th></tr></thead><tbody></tbody></table></div><button type="button" data-prev>Previous</button> <span></span> <button type="button" data-next>Next</button>`;
    submit('[data-create]', v => client.from('teams').insert({ ...v, organization_id: orgId }));
    let page = 0;
    const draw = () => {
      const q = $('[type=search]').value.toLowerCase(), d = $('[data-dept]').value, s = $('[data-status]').value, key = $('[data-sort]').value;
      const rows = teams.filter(t => `${t.name} ${t.code}`.toLowerCase().includes(q) && (!d || t.department_id === d) && (!s || (s === 'archived') === Boolean(t.archived_at))).sort((a, b) => a[key].localeCompare(b[key]));
      const view = pageOf(rows, page); page = view.page;
      $('tbody').innerHTML = view.items.map(t => `<tr><td><button type="button" data-open="${esc(t.id)}">${esc(t.name)}</button></td><td>${esc(t.code)}</td><td>${esc(dept(t.department_id))}</td><td>${esc(t.lead_user_id ?? '—')}</td><td>${manage ? current(supervisors, t.id).length : '—'}</td><td>${manage || me.role === 'SUPERVISOR' ? current(members, t.id).length : '—'}</td><td>${t.archived_at ? 'Archived' : 'Active'}</td><td>${esc(t.created_at.slice(0, 10))}</td></tr>`).join('') || '<tr><td colspan="8">No teams to show.</td></tr>';
      $('span').textContent = `Page ${page + 1} of ${view.pages}`;
      all('[data-open]').forEach(b => b.addEventListener('click', () => reload(b.dataset.open)));
    };
    for (const el of all('[type=search],[data-dept],[data-status],[data-sort]')) el.addEventListener('input', () => { page = 0; draw(); });
    $('[data-prev]').addEventListener('click', () => { page--; draw(); });
    $('[data-next]').addEventListener('click', () => { page++; draw(); });
    draw();
  } catch (error) { host.textContent = `Could not load teams: ${error.message}`; }
}
