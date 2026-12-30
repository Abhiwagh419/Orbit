const esc = v => String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const code = v => String(v ?? '').trim().toUpperCase();

// The roster is day-based, so ineligibility becomes unavailable days that generation, edits, replacements and validation already honour.
export function syncShifts(data, db, month, absences) {
  const result = absences.filter(a => a.source !== 'SHIFT'), problems = [];
  for (const e of data.employees) {
    const link = db.links.find(l => l.roster_shift_id === e.shiftId);
    if (!link) continue;
    const mapped = db.identity.find(m => m.roster_employee_id === e.id);
    const record = mapped ? db.records.find(r => r.id === mapped.employee_id)
      : data.employees.filter(x => code(x.code) === code(e.code)).length === 1
        ? db.records.find(r => r.employee_code === code(e.code) && !db.identity.some(m => m.employee_id === r.id)) : undefined;
    const shift = db.shifts.find(s => s.id === link.shift_id);
    const reason = !record ? 'no employee record' : !shift || shift.archived_at ? 'shift archived'
      : shift.department_id && shift.department_id !== record.department_id ? 'shift belongs to another department'
      : (db.shiftTeams ?? []).some(t => t.shift_id === shift.id) && !db.teamMembers.some(m => !m.ended_at && m.user_id && m.user_id === record.user_id && db.shiftTeams.some(t => t.shift_id === shift.id && t.team_id === m.team_id)) ? 'not in a team allowed for the shift'
      : !db.eligibility.some(x => x.employee_id === record.id && x.shift_id === shift.id) ? 'not eligible for the shift' : null;
    if (!reason) continue;
    problems.push(`${e.name ?? e.code}: ${reason}`);
    for (let t = Date.parse(`${month}-01`); new Date(t).toISOString().startsWith(month); t += 864e5) {
      const date = new Date(t).toISOString().slice(0, 10);
      if (!result.some(a => a.employeeId === e.id && a.date === date)) result.push({ id: `shift-${e.id}-${date}`, employeeId: e.id, date, type: 'SHIFT_INELIGIBLE', source: 'SHIFT' });
    }
  }
  // Rebuilt from the roster's own times on every sync, so removing a link leaves nothing stale.
  const shifts = data.shifts.map(({ original, originalUnknown, breakMinutes, paidMinutes, ...own }) => {
    // Copies made before originals were kept cannot be recovered, so they are flagged, never guessed.
    const unknown = originalUnknown || (!original && paidMinutes != null);
    const base = { ...own, ...original, ...(unknown ? { originalUnknown: true } : {}) };
    const def = db.shifts.find(d => d.id === db.links.find(l => l.roster_shift_id === base.id)?.shift_id);
    return def ? { ...base, ...(unknown ? {} : { original: { start: base.start, end: base.end } }), start: def.start_time.slice(0, 5), end: def.end_time.slice(0, 5), breakMinutes: def.break_minutes, paidMinutes: def.paid_minutes } : base;
  });
  return { absences: result, shifts, problems };
}

export async function mountShiftLinks(host, client, toast, orgId, roster, definitions, reload) {
  const rows = await Promise.all(['shift_identity', 'employee_records', 'roster_identity', 'employee_shifts', 'shift_teams', 'team_members', 'teams'].map(t => client.from(t).select('*').eq('organization_id', orgId)));
  const failed = rows.find(r => r.error);
  if (failed) throw failed.error;
  const [links, records, identity, eligibility, shiftTeams, teamMembers, teams] = rows.map(r => r.data);
  const { problems } = syncShifts(roster.data, { links, records, identity, eligibility, shiftTeams, teamMembers, shifts: definitions }, roster.month, []);
  const box = document.createElement('div');
  const free = definitions.filter(d => !d.archived_at && !links.some(l => l.shift_id === d.id));
  box.innerHTML = `<h3>Roster shift links</h3><ul>${roster.data.shifts.map(s => {
    const link = links.find(l => l.roster_shift_id === s.id);
    return `<li data-row="${esc(s.id)}">${esc(s.name)} (${esc(s.start)}–${esc(s.end)}): ${link ? `${esc(definitions.find(d => d.id === link.shift_id)?.name)} <button type="button" data-unlink="${esc(link.id)}">Remove</button>`
      : `<select aria-label="Shift for ${esc(s.name)}"><option value="">Not linked</option>${free.map(d => `<option value="${esc(d.id)}">${esc(d.code)} ${esc(d.name)}</option>`).join('')}</select> <button type="button" data-link>Confirm</button>`}${s.originalUnknown ? ` <span>Original times unknown.</span> <input type="time" aria-label="Original start"> <input type="time" aria-label="Original end"> <button type="button" data-fix>Set original times</button>` : ''}</li>`;
  }).join('')}</ul><h4>Eligibility problems</h4><ul>${problems.map(p => `<li>${esc(p)}</li>`).join('') || '<li>None among linked shifts.</li>'}</ul>`;
  const opts = list => list.map(x => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('');
  box.insertAdjacentHTML('beforeend', `<h4>Team restrictions</h4><p>A shift with no teams listed is open to its whole department.</p><form><select name="shift_id" aria-label="Shift" required>${opts(definitions.filter(d => !d.archived_at))}</select> <select name="team_id" aria-label="Team" required>${opts(teams.filter(t => !t.archived_at))}</select> <button>Restrict to team</button></form><ul>${shiftTeams.map(x => `<li>${esc(definitions.find(d => d.id === x.shift_id)?.name)}: ${esc(teams.find(t => t.id === x.team_id)?.name)} <button type="button" data-unteam="${esc(x.id)}">Remove</button></li>`).join('')}</ul>`);
  const changeTeams = async work => {
    if (!confirm('This changes who may work the shift. Published rosters are not rewritten. Continue?')) return;
    const { error } = await work();
    if (error) return toast(error.message);
    await reload(); roster.onChange();
  };
  box.querySelector('form').addEventListener('submit', e => { e.preventDefault(); const row = Object.fromEntries(new FormData(e.target)); changeTeams(() => client.from('shift_teams').insert({ ...row, organization_id: orgId })); });
  box.querySelectorAll('[data-unteam]').forEach(b => b.addEventListener('click', () => changeTeams(() => client.from('shift_teams').delete().eq('id', b.dataset.unteam))));
  host.append(box);
  box.querySelectorAll('[data-fix]').forEach(b => b.addEventListener('click', async () => {
    const row = b.closest('li'), [start, end] = [...row.querySelectorAll('input')].map(i => i.value);
    if (!start || !end) return toast('Enter both times.');
    roster.setOriginal(row.dataset.row, { start, end }); await reload();
  }));
  const save = async (rosterShift, work) => {
    const ids = new Set(roster.data.employees.filter(e => e.shiftId === rosterShift).map(e => e.id));
    const used = roster.schedule?.assignments.filter(a => ids.has(a.employeeId)).length ?? 0;
    if (!confirm(`${used} assignments in the current ${roster.schedule?.status ?? ''} roster use this shift. A published roster is not rewritten. Change the link?`)) return;
    const { error } = await work();
    if (error) return toast(error.message);
    await reload(); roster.onChange();
  };
  box.querySelectorAll('[data-link]').forEach(b => b.addEventListener('click', () => {
    const row = b.closest('li'), shift_id = row.querySelector('select').value;
    if (shift_id) save(row.dataset.row, () => client.from('shift_identity').insert({ organization_id: orgId, roster_shift_id: row.dataset.row, shift_id }));
  }));
  box.querySelectorAll('[data-unlink]').forEach(b => b.addEventListener('click', () => save(b.closest('li').dataset.row, () => client.from('shift_identity').delete().eq('id', b.dataset.unlink))));
}

export function applyOriginal({ originalUnknown, ...shift }, times) {
  return shift.paidMinutes != null ? { ...shift, original: times } : { ...shift, ...times };
}
