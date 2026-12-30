-- Destroys holidays and calendar settings. Past ledger entries stay.
begin;
create or replace function public.post_leave() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'APPROVED' and old.status <> 'APPROVED' and exists (select 1 from public.leave_types where id = new.leave_type_id and tracking <> 'UNTRACKED') then
    insert into public.leave_ledger (organization_id, employee_id, leave_type_id, kind, amount, effective_on, request_id)
    values (new.organization_id, new.employee_id, new.leave_type_id, 'LEAVE_DEDUCTION', -(new.end_date - new.start_date + 1), new.start_date, new.id);
  elsif old.status = 'APPROVED' and new.status = 'CANCELLED' then
    insert into public.leave_ledger (organization_id, employee_id, leave_type_id, kind, amount, effective_on, request_id)
    select organization_id, employee_id, leave_type_id, 'REVERSAL', -amount, current_date, request_id
    from public.leave_ledger where request_id = new.id and kind = 'LEAVE_DEDUCTION' and amount <> 0;
  end if;
  return null;
end $$;
create or replace function public.reconcile_leave(p_request uuid, p_deduct boolean) returns void language plpgsql security definer set search_path = '' as $$
declare r public.leave_requests;
begin
  select * into r from public.leave_requests where id = p_request and status = 'APPROVED' for update;
  if r.id is null or coalesce(public.org_role(r.organization_id) not in ('ORG_ADMIN','HR_MANAGER'), true)
     or exists (select 1 from public.employee_records where id = r.employee_id and user_id = auth.uid()) then raise exception 'NOT_ALLOWED'; end if;
  insert into public.leave_ledger (organization_id, employee_id, leave_type_id, kind, amount, effective_on, request_id, note)
  values (r.organization_id, r.employee_id, r.leave_type_id, 'LEAVE_DEDUCTION', case when p_deduct then -(r.end_date - r.start_date + 1) else 0 end,
    r.start_date, r.id, case when p_deduct then 'Reconciled' else 'Already in opening balance' end);
end $$;
drop function public.leave_days(uuid, uuid, uuid, date, date);
drop table public.org_holidays;
alter table public.leave_policies drop constraint work_days_needed, drop column deduction, drop column unscheduled_fallback, drop column work_days, drop column exclude_holidays;
commit;
