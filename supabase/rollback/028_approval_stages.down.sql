-- Destroys approval configuration and stage history. Pending staged requests become single-step.
begin;
create or replace function public.guard_leave() returns trigger language plpgsql security definer set search_path = '' as $$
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
drop trigger snapshot_stages on public.leave_requests;
drop trigger require_stages on public.leave_requests;
drop policy read_reports on public.employee_records;
drop table public.leave_request_stages, public.leave_approval_stages;
drop function public.is_reporting_manager(uuid), public.snapshot_leave_stages(), public.require_leave_stages(), public.decide_leave(uuid, boolean, text);
commit;
