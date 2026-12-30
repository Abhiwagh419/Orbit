-- Additive, apply after 014. Single-step approval; no balances.
begin;
create extension if not exists btree_gist;
create table public.leave_types (id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id),
  code text not null check (code ~ '^[A-Z0-9_-]{2,12}$'), name text not null check (btrim(name) <> ''), paid boolean not null default true,
  archived_at timestamptz, unique (organization_id, code), unique (organization_id, id));
create table public.leave_requests (id uuid primary key default gen_random_uuid(), organization_id uuid not null, employee_id uuid not null, leave_type_id uuid not null,
  start_date date not null, end_date date not null check (end_date >= start_date), note text not null default '',
  status text not null default 'PENDING' check (status in ('PENDING','APPROVED','REJECTED','CANCELLED')),
  decided_by uuid, decided_at timestamptz, decision_comment text not null default '', created_at timestamptz not null default now(),
  foreign key (organization_id, employee_id) references public.employee_records (organization_id, id),
  foreign key (organization_id, leave_type_id) references public.leave_types (organization_id, id),
  exclude using gist (employee_id with =, daterange(start_date, end_date, '[]') with &&) where (status in ('PENDING','APPROVED')));
create function public.is_own_employee(p uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.employee_records e where e.id = p and e.user_id = auth.uid() and e.status in ('ACTIVE','ON_LEAVE') and public.org_role(e.organization_id) is not null) $$;
create function public.can_decide_leave(p uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.employee_records e where e.id = p and e.user_id is distinct from auth.uid() and (
    public.org_role(e.organization_id) in ('ORG_ADMIN','HR_MANAGER') or public.manages_department(e.organization_id, e.department_id)
    or exists (select 1 from public.team_members m where m.organization_id = e.organization_id and m.user_id = e.user_id and m.ended_at is null and public.supervises_team(m.team_id)))) $$;
create function public.guard_leave() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if exists (select 1 from public.leave_types where id = new.leave_type_id and archived_at is not null) then raise exception 'LEAVE_TYPE_ARCHIVED'; end if;
    return new;
  end if;
  if not coalesce(
    (old.status = 'PENDING' and new.status in ('APPROVED','REJECTED') and public.can_decide_leave(old.employee_id))
    or (new.status = 'CANCELLED' and old.status in ('PENDING','APPROVED') and (public.can_decide_leave(old.employee_id)
      or (public.is_own_employee(old.employee_id) and (old.status = 'PENDING' or old.start_date > current_date)))), false) then
    raise exception 'LEAVE_ACTION_NOT_ALLOWED'; end if;
  new.decided_by := auth.uid(); new.decided_at := now(); return new;
end $$;
create trigger guard before insert or update on public.leave_requests for each row execute function public.guard_leave();
create trigger audit_change after insert or update on public.leave_types for each row execute function public.audit_org_change();
create trigger audit_change after insert or update on public.leave_requests for each row execute function public.audit_org_change();
revoke execute on function public.is_own_employee(uuid), public.can_decide_leave(uuid), public.guard_leave() from public, anon;
grant execute on function public.is_own_employee(uuid), public.can_decide_leave(uuid) to authenticated;
alter table public.leave_types enable row level security;
alter table public.leave_requests enable row level security;
revoke all on public.leave_types, public.leave_requests from anon, authenticated;
grant select on public.leave_types, public.leave_requests to authenticated;
grant insert (organization_id, code, name, paid) on public.leave_types to authenticated;
grant insert (organization_id, employee_id, leave_type_id, start_date, end_date, note), update (status, decision_comment) on public.leave_requests to authenticated;
create policy read_types on public.leave_types for select to authenticated using (public.org_role(organization_id) is not null);
create policy add_types on public.leave_types for insert to authenticated with check (public.org_role(organization_id) in ('ORG_ADMIN','HR_MANAGER'));
create policy read_leave on public.leave_requests for select to authenticated using (exists (select 1 from public.employee_records e where e.id = employee_id));
create policy add_leave on public.leave_requests for insert to authenticated with check (public.is_own_employee(employee_id));
create policy act_leave on public.leave_requests for update to authenticated using (public.is_own_employee(employee_id) or public.can_decide_leave(employee_id));
commit;
