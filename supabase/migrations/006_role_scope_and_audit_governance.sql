-- Orbit Phase 3: role governance, pod-scoped normalized-data access, and trusted audit writes.
-- Apply after migrations 001-005. The snapshot workspace remains MANAGER-only until
-- normalized repository cutover; this migration does not expose workspace_state to pod roles.

begin;

-- Resolve a user's scope without recursively invoking profiles RLS.
create or replace function public.current_pod_id()
returns uuid
language sql stable security definer
set search_path = public, pg_temp
as $$
  select pod_id from public.profiles where id = auth.uid()
$$;

create or replace function public.is_pod_lead()
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select coalesce(public.current_role() = 'POD_LEAD', false)
$$;

create or replace function public.can_access_pod(p_pod_id uuid)
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select auth.uid() is not null and (
    public.is_manager()
    or (p_pod_id is not null and public.current_pod_id() = p_pod_id
        and public.current_role() in ('POD_LEAD'::public.app_role, 'VIEWER'::public.app_role))
  )
$$;

revoke all on function public.current_pod_id() from public;
revoke all on function public.is_pod_lead() from public;
revoke all on function public.can_access_pod(uuid) from public;
grant execute on function public.current_pod_id() to authenticated;
grant execute on function public.is_pod_lead() to authenticated;
grant execute on function public.can_access_pod(uuid) to authenticated;

-- A roster version belongs to one pod. Legacy rows remain NULL and are visible only to Managers.
alter table public.rosters add column if not exists pod_id uuid references public.pods(id) on delete restrict;
create index if not exists rosters_pod_month_idx on public.rosters(pod_id, month_start);

-- Scope the existing normalized directory by the pod associated with each record.
drop policy if exists profiles_read on public.profiles;
create policy profiles_read on public.profiles for select to authenticated
using (
  id = auth.uid()
  or public.is_manager()
  or (public.is_pod_lead() and pod_id = public.current_pod_id())
);

drop policy if exists pods_read on public.pods;
create policy pods_read on public.pods for select to authenticated
using (public.can_access_pod(id));

drop policy if exists employees_read on public.employees;
create policy employees_read on public.employees for select to authenticated
using (public.can_access_pod(pod_id));

drop policy if exists brands_read on public.brands;
create policy brands_read on public.brands for select to authenticated
using (public.can_access_pod(pod_id));

drop policy if exists processes_read on public.processes;
create policy processes_read on public.processes for select to authenticated
using (exists (select 1 from public.brands b where b.id = brand_id and public.can_access_pod(b.pod_id)));

drop policy if exists allocations_read on public.resource_allocations;
create policy allocations_read on public.resource_allocations for select to authenticated
using (exists (select 1 from public.employees e where e.id = employee_id and public.can_access_pod(e.pod_id)));

drop policy if exists holidays_read on public.holidays;
create policy holidays_read on public.holidays for select to authenticated
using (public.is_manager() or public.is_pod_lead() or public.current_role() = 'VIEWER');

drop policy if exists absences_read on public.absences;
create policy absences_read on public.absences for select to authenticated
using (exists (select 1 from public.employees e where e.id = employee_id and public.can_access_pod(e.pod_id)));

-- Pod Leads may manage absences only for employees in their own pod. Viewers are read-only.
drop policy if exists absences_manager_write on public.absences;
create policy absences_manager_write on public.absences for all to authenticated
using (
  public.is_manager()
  or (public.is_pod_lead() and exists (select 1 from public.employees e where e.id = employee_id and e.pod_id = public.current_pod_id()))
)
with check (
  public.is_manager()
  or (public.is_pod_lead() and exists (select 1 from public.employees e where e.id = employee_id and e.pod_id = public.current_pod_id()))
);

-- Managers retain global access. Pod roles can only read versions explicitly assigned to their pod.
drop policy if exists rosters_read on public.rosters;
create policy rosters_read on public.rosters for select to authenticated
using (public.can_access_pod(pod_id));
drop policy if exists rosters_manager_write on public.rosters;
create policy rosters_scoped_draft_write on public.rosters for all to authenticated
using (public.is_manager() or (public.is_pod_lead() and pod_id = public.current_pod_id() and status = 'DRAFT'))
with check (public.is_manager() or (public.is_pod_lead() and pod_id = public.current_pod_id() and status = 'DRAFT'));

drop policy if exists assignments_read on public.roster_assignments;
create policy assignments_read on public.roster_assignments for select to authenticated
using (exists (select 1 from public.rosters r where r.id = roster_id and public.can_access_pod(r.pod_id)));
drop policy if exists assignments_manager_write on public.roster_assignments;
create policy assignments_scoped_draft_write on public.roster_assignments for all to authenticated
using (public.is_manager() or exists (
  select 1 from public.rosters r where r.id = roster_id and r.pod_id = public.current_pod_id()
    and r.status = 'DRAFT' and public.is_pod_lead()
))
with check (public.is_manager() or exists (
  select 1 from public.rosters r where r.id = roster_id and r.pod_id = public.current_pod_id()
    and r.status = 'DRAFT' and public.is_pod_lead()
));

drop policy if exists validation_read on public.roster_validation_runs;
create policy validation_read on public.roster_validation_runs for select to authenticated
using (exists (select 1 from public.rosters r where r.id = roster_id and public.can_access_pod(r.pod_id)));
drop policy if exists validation_manager_write on public.roster_validation_runs;
create policy validation_scoped_draft_write on public.roster_validation_runs for all to authenticated
using (public.is_manager() or exists (
  select 1 from public.rosters r where r.id = roster_id and r.pod_id = public.current_pod_id()
    and r.status = 'DRAFT' and public.is_pod_lead()
))
with check (public.is_manager() or exists (
  select 1 from public.rosters r where r.id = roster_id and r.pod_id = public.current_pod_id()
    and r.status = 'DRAFT' and public.is_pod_lead()
));

-- Normalized Phase-1 tables inherit scope from their owning brand, process, employee, or roster.
drop policy if exists work_bundles_manager_all on public.work_bundles;
create policy work_bundles_scoped_read on public.work_bundles for select to authenticated
using (exists (select 1 from public.brands b where b.id = brand_id and public.can_access_pod(b.pod_id)));
create policy work_bundles_manager_write on public.work_bundles for all to authenticated
using (public.is_manager()) with check (public.is_manager());

drop policy if exists bundle_processes_manager_all on public.bundle_processes;
create policy bundle_processes_scoped_read on public.bundle_processes for select to authenticated
using (exists (
  select 1 from public.work_bundles wb join public.brands b on b.id = wb.brand_id
  where wb.id = bundle_id and public.can_access_pod(b.pod_id)
));
create policy bundle_processes_manager_write on public.bundle_processes for all to authenticated
using (public.is_manager()) with check (public.is_manager());

drop policy if exists bundle_eligibility_manager_all on public.bundle_eligibility;
create policy bundle_eligibility_scoped_read on public.bundle_eligibility for select to authenticated
using (exists (
  select 1 from public.work_bundles wb join public.brands b on b.id = wb.brand_id
  where wb.id = bundle_id and public.can_access_pod(b.pod_id)
));
create policy bundle_eligibility_manager_write on public.bundle_eligibility for all to authenticated
using (public.is_manager()) with check (public.is_manager());

drop policy if exists process_date_overrides_manager_all on public.process_date_overrides;
create policy process_date_overrides_scoped_read on public.process_date_overrides for select to authenticated
using (exists (
  select 1 from public.processes p join public.brands b on b.id = p.brand_id
  where p.id = process_id and public.can_access_pod(b.pod_id)
));
create policy process_date_overrides_manager_write on public.process_date_overrides for all to authenticated
using (public.is_manager()) with check (public.is_manager());

drop policy if exists assignment_processes_manager_all on public.assignment_processes;
create policy assignment_processes_scoped_read on public.assignment_processes for select to authenticated
using (exists (
  select 1 from public.roster_assignments ra join public.rosters r on r.id = ra.roster_id
  where ra.id = assignment_id and public.can_access_pod(r.pod_id)
));
create policy assignment_processes_manager_write on public.assignment_processes for all to authenticated
using (public.is_manager()) with check (public.is_manager());

-- Data migration diagnostics may contain cross-pod mappings; keep them Manager-only.
drop policy if exists data_migration_runs_manager_all on public.data_migration_runs;
create policy data_migration_runs_manager_all on public.data_migration_runs for all to authenticated
using (public.is_manager()) with check (public.is_manager());

-- Audit events are server-written. The caller cannot forge actor_id or mutate/delete history.
alter table public.audit_events add column if not exists pod_id uuid references public.pods(id) on delete set null;
create index if not exists audit_events_pod_created_idx on public.audit_events(pod_id, created_at desc);
drop policy if exists audit_read on public.audit_events;
create policy audit_read on public.audit_events for select to authenticated
using (public.is_manager() or (pod_id is not null and public.can_access_pod(pod_id)));
drop policy if exists audit_insert on public.audit_events;
revoke insert, update, delete on public.audit_events from authenticated;
grant select on public.audit_events to authenticated;

create or replace function public.record_audit_event(
  p_action text,
  p_entity_type text,
  p_entity_id text,
  p_details jsonb default '{}'::jsonb,
  p_pod_id uuid default null
) returns bigint
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare v_id bigint;
begin
  if auth.uid() is null then raise exception 'AUTHENTICATION_REQUIRED'; end if;
  if p_action is null or length(trim(p_action)) = 0 or length(p_action) > 120
     or p_entity_type is null or length(trim(p_entity_type)) = 0 or length(p_entity_type) > 80 then
    raise exception 'INVALID_AUDIT_EVENT';
  end if;
  if p_details is null or jsonb_typeof(p_details) <> 'object' then
    raise exception 'AUDIT_DETAILS_MUST_BE_OBJECT';
  end if;
  if not public.is_manager() then
    if not public.is_pod_lead() or p_pod_id is null or p_pod_id <> public.current_pod_id() then
      raise exception 'POD_LEAD_SCOPE_REQUIRED';
    end if;
  end if;
  insert into public.audit_events(actor_id, action, entity_type, entity_id, details, pod_id)
  values (auth.uid(), trim(p_action), trim(p_entity_type), p_entity_id, p_details, p_pod_id)
  returning id into v_id;
  return v_id;
end;
$$;

revoke all on function public.record_audit_event(text,text,text,jsonb,uuid) from public;
revoke all on function public.record_audit_event(text,text,text,jsonb,uuid) from anon;
grant execute on function public.record_audit_event(text,text,text,jsonb,uuid) to authenticated;

-- Explicitly preserve the snapshot boundary: only Managers can read/write via the existing RPCs.
-- save_workspace_state and publish_workspace_state continue to enforce MANAGER_ROLE_REQUIRED.

commit;
