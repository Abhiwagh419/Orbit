-- Apply after 027. Leave types with no stages keep single-step approval.
begin;
create table public.leave_approval_stages (
  id uuid primary key default gen_random_uuid(), organization_id uuid not null, leave_type_id uuid not null, step smallint not null check (step > 0),
  approver text not null check (approver in ('REPORTING_MANAGER','DEPARTMENT_MANAGER','HR_MANAGER','ORG_ADMIN')),
  unique (organization_id, leave_type_id, step), foreign key (organization_id, leave_type_id) references public.leave_types (organization_id, id));
-- Copied from the configuration when a request is made, so later changes leave it alone.
create table public.leave_request_stages (
  organization_id uuid not null, request_id uuid not null references public.leave_requests(id), step smallint not null, approver text not null,
  status text not null default 'PENDING' check (status in ('PENDING','APPROVED','REJECTED')),
  decided_by uuid, decided_at timestamptz, comment text not null default '', overridden boolean not null default false, primary key (request_id, step));

create function public.is_reporting_manager(p uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.employee_records e join public.employee_records m on m.id = e.manager_id
    where e.id = p and m.user_id = auth.uid() and public.org_role(e.organization_id) is not null) $$;
create function public.snapshot_leave_stages() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.leave_request_stages (organization_id, request_id, step, approver)
  select organization_id, new.id, step, approver from public.leave_approval_stages where organization_id = new.organization_id and leave_type_id = new.leave_type_id;
  return null;
end $$;
create function public.require_leave_stages() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (new.status = 'APPROVED' and exists (select 1 from public.leave_request_stages where request_id = new.id and status <> 'APPROVED'))
     or (new.status = 'REJECTED' and exists (select 1 from public.leave_request_stages where request_id = new.id)
       and not exists (select 1 from public.leave_request_stages where request_id = new.id and status = 'REJECTED')) then
    raise exception 'APPROVAL_STAGES_PENDING'; end if;
  return new;
end $$;
create function public.decide_leave(p_request uuid, p_approve boolean, p_comment text) returns void language plpgsql security definer set search_path = '' as $$
declare r public.leave_requests; s public.leave_request_stages; e public.employee_records; role text; matches boolean;
begin
  select * into r from public.leave_requests where id = p_request for update;
  if r.id is null or r.status <> 'PENDING' then raise exception 'LEAVE_ACTION_NOT_ALLOWED'; end if;
  select * into e from public.employee_records where id = r.employee_id;
  role := public.org_role(r.organization_id);
  if role is null then raise exception 'NOT_ALLOWED'; end if;
  if e.user_id = auth.uid() or r.requested_by = auth.uid() then raise exception 'SELF_APPROVAL'; end if;
  select * into s from public.leave_request_stages where request_id = p_request and status = 'PENDING' order by step limit 1;
  if s.step is null then raise exception 'LEAVE_ACTION_NOT_ALLOWED'; end if;
  matches := case s.approver when 'REPORTING_MANAGER' then public.is_reporting_manager(e.id)
    when 'DEPARTMENT_MANAGER' then public.manages_department(e.organization_id, e.department_id) else role = s.approver end;
  -- An Org Admin may act on any current stage, so a missing approver cannot strand a request. It is recorded.
  if not matches and role <> 'ORG_ADMIN' then raise exception 'NOT_CURRENT_APPROVER'; end if;
  if not p_approve and btrim(coalesce(p_comment, '')) = '' then raise exception 'REASON_REQUIRED'; end if;
  update public.leave_request_stages set status = case when p_approve then 'APPROVED' else 'REJECTED' end,
    decided_by = auth.uid(), decided_at = now(), comment = coalesce(p_comment, ''), overridden = not matches where request_id = p_request and step = s.step;
  if not p_approve or not exists (select 1 from public.leave_request_stages where request_id = p_request and status = 'PENDING') then
    update public.leave_requests set status = case when p_approve then 'APPROVED' else 'REJECTED' end, decision_comment = coalesce(p_comment, '') where id = p_request;
  end if;
end $$;
create or replace function public.guard_leave() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if exists (select 1 from public.leave_types where id = new.leave_type_id and archived_at is not null) then raise exception 'LEAVE_TYPE_ARCHIVED'; end if;
    return new;
  end if;
  if not coalesce(
    (old.status = 'PENDING' and new.status in ('APPROVED','REJECTED') and (exists (select 1 from public.leave_request_stages s where s.request_id = old.id and s.decided_by = auth.uid())
      or (not exists (select 1 from public.leave_request_stages s where s.request_id = old.id) and public.can_decide_leave(old.employee_id))))
    or (new.status = 'CANCELLED' and old.status in ('PENDING','APPROVED') and (public.can_decide_leave(old.employee_id)
      or (public.is_own_employee(old.employee_id) and (old.status = 'PENDING' or old.start_date > current_date)))), false) then
    raise exception 'LEAVE_ACTION_NOT_ALLOWED'; end if;
  new.decided_by := auth.uid(); new.decided_at := now(); return new;
end $$;
create trigger snapshot_stages after insert on public.leave_requests for each row execute function public.snapshot_leave_stages();
create trigger require_stages before update of status on public.leave_requests for each row execute function public.require_leave_stages();
create trigger audit_change after insert or delete on public.leave_approval_stages for each row execute function public.audit_org_change();
revoke execute on function public.is_reporting_manager(uuid), public.snapshot_leave_stages(), public.require_leave_stages(), public.decide_leave(uuid, boolean, text) from public, anon;
grant execute on function public.is_reporting_manager(uuid), public.decide_leave(uuid, boolean, text) to authenticated;
alter table public.leave_approval_stages enable row level security;
alter table public.leave_request_stages enable row level security;
revoke all on public.leave_approval_stages, public.leave_request_stages from anon, authenticated;
grant select on public.leave_approval_stages, public.leave_request_stages to authenticated;
grant insert (organization_id, leave_type_id, step, approver), delete on public.leave_approval_stages to authenticated;
create policy read_config on public.leave_approval_stages for select to authenticated using (public.org_role(organization_id) is not null);
create policy write_config on public.leave_approval_stages for all to authenticated using (public.org_role(organization_id) = 'ORG_ADMIN') with check (public.org_role(organization_id) = 'ORG_ADMIN');
create policy read_stages on public.leave_request_stages for select to authenticated using (exists (select 1 from public.leave_requests r where r.id = request_id));
create policy read_reports on public.employee_records for select to authenticated using (public.is_reporting_manager(id));
commit;
