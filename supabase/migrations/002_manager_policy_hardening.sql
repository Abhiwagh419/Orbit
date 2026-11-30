-- Orbit security hardening for the single-manager assessment workspace.
-- Apply after 001_workspace_state.sql. Operational tables are not currently used by
-- the browser app, but their starter policies must not expose workforce data to any
-- authenticated non-manager account.

drop policy if exists pods_read on public.pods;
create policy pods_read on public.pods for select to authenticated using (public.is_manager());

drop policy if exists employees_read on public.employees;
create policy employees_read on public.employees for select to authenticated using (public.is_manager());

drop policy if exists brands_read on public.brands;
create policy brands_read on public.brands for select to authenticated using (public.is_manager());

drop policy if exists processes_read on public.processes;
create policy processes_read on public.processes for select to authenticated using (public.is_manager());

drop policy if exists allocations_read on public.resource_allocations;
create policy allocations_read on public.resource_allocations for select to authenticated using (public.is_manager());

drop policy if exists holidays_read on public.holidays;
create policy holidays_read on public.holidays for select to authenticated using (public.is_manager());

drop policy if exists absences_read on public.absences;
create policy absences_read on public.absences for select to authenticated using (public.is_manager());

drop policy if exists rosters_read on public.rosters;
create policy rosters_read on public.rosters for select to authenticated using (public.is_manager());

drop policy if exists assignments_read on public.roster_assignments;
create policy assignments_read on public.roster_assignments for select to authenticated using (public.is_manager());

drop policy if exists validation_read on public.roster_validation_runs;
create policy validation_read on public.roster_validation_runs for select to authenticated using (public.is_manager());

drop policy if exists audit_read on public.audit_events;
create policy audit_read on public.audit_events for select to authenticated using (public.is_manager());

alter table public.workspace_state
  add constraint workspace_state_payload_object
  check (jsonb_typeof(payload) = 'object');
