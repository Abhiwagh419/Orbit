import { toCsv } from './csv.js';
import { pageOf } from './teams.js';
const TYPES = ['FULL_TIME', 'PART_TIME', 'CONTRACT', 'TEMPORARY', 'INTERN'];
const STATUSES = ['ACTIVE', 'INACTIVE', 'ON_LEAVE', 'SUSPENDED', 'RESIGNED', 'ARCHIVED'];
const COLUMNS = ['employee_code', 'full_name', 'work_email', 'designation', 'employment_type', 'joined_on', 'department_code'];
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

export function parseEmployee(input) {
  const text = key => String(input[key] ?? '').trim();
  const row = { employee_code: text('employee_code').toUpperCase(), full_name: text('full_name'), work_email: text('work_email').toLowerCase(),
    designation: text('designation'), employment_type: text('employment_type').toUpperCase(), joined_on: text('joined_on') || null };
  if (!/^[A-Z0-9_-]{2,20}$/.test(row.employee_code)) throw new Error('Invalid employee ID.');
  if (!row.full_name) throw new Error('Name is required.');
  if (!/^[^\s@]+@[^\s@]+$/.test(row.work_email)) throw new Error('Invalid email.');
  if (!TYPES.includes(row.employment_type)) throw new Error('Invalid employment type.');
  const d = row.joined_on;
  if (d && !(/^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().startsWith(d))) throw new Error('Joining date must be a real YYYY-MM-DD date.');
  return row;
}

export function parseCsv(text) {
  const rows = [[]]; let cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c !== '"') cell += c; else if (text[i + 1] === '"') { cell += c; i++; } else quoted = false; }
    else if (c === '"') quoted = true;
    else if (c === ',' || c === '\n') { rows.at(-1).push(cell); cell = ''; if (c === '\n') rows.push([]); }
    else if (c !== '\r') cell += c;
  }
  if (quoted) throw new Error('Unclosed quote in CSV.');
  rows.at(-1).push(cell);
  return rows.filter(r => r.some(v => v.trim()));
}

export function validateImport(text, departments, existing) {
  const [header = [], ...lines] = parseCsv(text.replace(/^\uFEFF/, ''));
  const names = header.map(h => h.trim().toLowerCase()), missing = COLUMNS.filter(c => !names.includes(c));
  if (missing.length) return { rows: [], errors: [`Missing columns: ${missing.join(', ')}`] };
  const codes = new Set(existing.map(e => e.employee_code)), emails = new Set(existing.map(e => e.work_email)), rows = [], errors = [];
  lines.forEach((line, i) => {
    try {
      const input = Object.fromEntries(names.map((n, j) => [n, line[j]]));
      const row = parseEmployee(input);
      const department = departments.find(d => !d.archived_at && d.code === String(input.department_code).trim().toUpperCase());
      if (!department) throw new Error('Unknown or archived department code.');
      if (codes.has(row.employee_code) || emails.has(row.work_email)) throw new Error('Duplicate employee ID or email.');
      codes.add(row.employee_code); emails.add(row.work_email);
      rows.push({ ...row, department_id: department.id });
    } catch (error) { errors.push(`Row ${i + 2}: ${error.message}`); }
  });
  return { rows, errors };
}

export async function mountEmployees(root, client, toast, orgId, openId) {
  const host = document.createElement('section');
  host.className = 'panel'; host.textContent = 'Loading employees…'; root.replaceChildren(host);
  const check = ({ data, error }) => { if (error) throw error; return data; };
  const $ = s => host.querySelector(s), all = s => host.querySelectorAll(s);
  try {
    if (!orgId) { host.textContent = 'No organization selected.'; return; }
    const { data: auth } = await client.auth.getUser();
    const from = t => client.from(t).select('*').eq('organization_id', orgId);
    const me = check(await from('org_members').eq('user_id', auth.user.id).eq('active', true))[0];
    if (!me) { host.textContent = 'You no longer have access to this organization.'; return; }
    // ponytail: loads every visible row; page in the database once an organization passes the API row limit.
    const [people, departments, teams, memberships] = (await Promise.all(['employee_records', 'departments', 'teams', 'team_members'].map(from))).map(check);
    const edit = ['ORG_ADMIN', 'HR_MANAGER'].includes(me.role);
    const dept = id => departments.find(d => d.id === id)?.name ?? '—';
    const team = p => teams.find(t => memberships.some(m => m.team_id === t.id && !m.ended_at && m.user_id === p.user_id))?.name ?? '—';
    const boss = id => people.find(p => p.id === id)?.full_name ?? '—';
    const options = (pairs, selected) => pairs.map(([v, l]) => `<option value="${esc(v)}" ${v === selected ? 'selected' : ''}>${esc(l)}</option>`).join('');
    const same = list => list.map(v => [v, v.replace('_', ' ')]);
    let busy = false;
    const save = async (work, next) => {
      if (busy) return; busy = true;
      try { check(await work()); toast('Saved.'); await mountEmployees(root, client, toast, orgId, next); }
      catch (e) { toast(e.code === '23505' ? 'Employee ID, email or account is already in use.' : e.message); busy = false; }
    };
    const person = people.find(p => p.id === openId);
    if (person || openId === 'new') {
      const p = person ?? {}, accounts = edit ? check(await from('org_members').eq('active', true)) : [];
      const history = edit && person ? check(await from('employee_history').eq('employee_id', p.id).order('id', { ascending: false })) : [];
      const input = (name, label, type = 'text', required = '') => `<label>${label} <input name="${name}" type="${type}" value="${esc(p[name])}" ${required}></label>`;
      const select = (name, label, pairs) => `<label>${label} <select name="${name}">${options(pairs, p[name])}</select></label>`;
      host.innerHTML = `<button type="button" data-back>← Directory</button><h3>${esc(p.full_name ?? 'New employee')}</h3>
        ${edit ? `<form>${input('employee_code', 'Employee ID', 'text', 'required')} ${input('full_name', 'Name', 'text', 'required')} ${input('work_email', 'Work email', 'email', 'required')} ${input('designation', 'Designation')} ${input('joined_on', 'Joined', 'date')}
          ${select('employment_type', 'Type', same(TYPES))} ${select('status', 'Status', same(STATUSES))} ${input('status_since', 'Status effective from', 'date')} ${select('department_id', 'Department', departments.filter(d => !d.archived_at || d.id === p.department_id).map(d => [d.id, d.name]))}
          ${select('manager_id', 'Reports to', [['', 'Nobody'], ...people.filter(x => x.id !== p.id).map(x => [x.id, x.full_name])])} ${select('user_id', 'Linked account', [['', 'Not linked'], ...accounts.map(a => [a.user_id, a.user_id])])} <button>Save</button></form>`
        : `<p>${esc(p.employee_code)} · ${esc(p.work_email)} · ${esc(p.designation)} · ${esc(dept(p.department_id))} · ${esc(p.status)}</p>`}
        <p>Team: ${esc(team(p))}</p>
        ${history.length ? `<h4>History</h4><ul>${history.map(h => `<li>${esc(h.changed_at.slice(0, 10))}: ${esc(dept(h.department_id))}, ${esc(h.designation || 'no designation')}, ${esc(h.status)}, reports to ${esc(boss(h.manager_id))}</li>`).join('')}</ul>` : ''}`;
      $('[data-back]').addEventListener('click', () => mountEmployees(root, client, toast, orgId));
      $('form')?.addEventListener('submit', e => {
        e.preventDefault();
        const v = Object.fromEntries(new FormData(e.target));
        if (v.status === 'ARCHIVED' && p.status !== 'ARCHIVED' && !confirm('Archive this employee?')) return;
        save(async () => {
          const row = { ...parseEmployee(v), status: v.status, ...(v.status_since ? { status_since: v.status_since } : {}), department_id: v.department_id, manager_id: v.manager_id || null, user_id: v.user_id || null };
          return person ? client.from('employee_records').update(row).eq('id', p.id) : client.from('employee_records').insert({ ...row, organization_id: orgId });
        });
      });
      return;
    }
    host.innerHTML = `${edit ? `<button type="button" data-new>Add employee</button> <label>Import CSV <input type="file" accept=".csv"></label><p>Columns: ${COLUMNS.join(', ')}</p><div data-preview></div>` : ''}
      <input type="search" placeholder="Search" aria-label="Search employees"> <select data-f="department_id" aria-label="Department">${options([['', 'All departments'], ...departments.map(d => [d.id, d.name])])}</select> <select data-f="status" aria-label="Status">${options([['', 'All statuses'], ...same(STATUSES)])}</select> <select data-f="employment_type" aria-label="Type">${options([['', 'All types'], ...same(TYPES)])}</select> <select data-sort aria-label="Sort">${options([['full_name', 'Name'], ['employee_code', 'Employee ID']])}</select> <button type="button" data-export>Export CSV</button>
      <div style="overflow-x:auto"><table style="width:100%;text-align:left"><thead><tr><th>Name</th><th>ID</th><th>Designation</th><th>Department</th><th>Team</th><th>Reports to</th><th>Status</th></tr></thead><tbody></tbody></table></div><button type="button" data-prev>Previous</button> <span></span> <button type="button" data-next>Next</button>`;
    let page = 0, rows = [];
    const draw = () => {
      const q = $('[type=search]').value.toLowerCase(), key = $('[data-sort]').value;
      rows = people.filter(p => `${p.full_name} ${p.employee_code} ${p.work_email}`.toLowerCase().includes(q) && [...all('[data-f]')].every(f => !f.value || p[f.dataset.f] === f.value)).sort((a, b) => a[key].localeCompare(b[key]));
      const view = pageOf(rows, page); page = view.page;
      $('tbody').innerHTML = view.items.map(p => `<tr><td><button type="button" data-open="${esc(p.id)}">${esc(p.full_name)}</button></td><td>${esc(p.employee_code)}</td><td>${esc(p.designation)}</td><td>${esc(dept(p.department_id))}</td><td>${esc(team(p))}</td><td>${esc(boss(p.manager_id))}</td><td>${esc(p.status)}</td></tr>`).join('') || '<tr><td colspan="7">No employees to show.</td></tr>';
      $('span').textContent = `Page ${view.page + 1} of ${view.pages}`;
      all('[data-open]').forEach(b => b.addEventListener('click', () => mountEmployees(root, client, toast, orgId, b.dataset.open)));
    };
    all('[type=search],[data-f],[data-sort]').forEach(el => el.addEventListener('input', () => { page = 0; draw(); }));
    $('[data-prev]').addEventListener('click', () => { page--; draw(); });
    $('[data-next]').addEventListener('click', () => { page++; draw(); });
    $('[data-new]')?.addEventListener('click', () => mountEmployees(root, client, toast, orgId, 'new'));
    $('[data-export]').addEventListener('click', () => {
      const csv = toCsv([COLUMNS, ...rows.map(p => COLUMNS.map(c => c === 'department_code' ? departments.find(d => d.id === p.department_id)?.code : p[c]))]);
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
      Object.assign(document.createElement('a'), { href: url, download: 'employees.csv' }).click();
      URL.revokeObjectURL(url);
    });
    $('[type=file]')?.addEventListener('change', async e => {
      const out = $('[data-preview]');
      try {
        const result = validateImport(await e.target.files[0].text(), departments, people);
        out.innerHTML = `<p>${result.rows.length} valid, ${result.errors.length} errors.${result.errors.length ? ' Nothing will be imported until all are fixed.' : ''}</p><ul>${(result.errors.length ? result.errors : result.rows.map(r => `${r.employee_code} ${r.full_name}`)).slice(0, 20).map(x => `<li>${esc(x)}</li>`).join('')}</ul>${!result.errors.length && result.rows.length ? '<button type="button">Import all</button>' : ''}`;
        // One insert statement, so the database applies every row or none.
        out.querySelector('button')?.addEventListener('click', () => save(() => client.from('employee_records').insert(result.rows.map(r => ({ ...r, organization_id: orgId })))));
      } catch (error) { out.textContent = error.message; }
    });
    draw();
  } catch (error) { host.textContent = `Could not load employees: ${error.message}`; }
}
