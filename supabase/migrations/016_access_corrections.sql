-- Corrective, apply after 015. Rollback: supabase/rollback/016_access_corrections.down.sql
begin;
-- 1. Remember who asked, so unlinking the account cannot enable self-approval.
alter table public.leave_requests add column requested_by uuid default auth.uid();
alter table public.leave_requests disable trigger guard;
update public.leave_requests r set requested_by = (select user_id from public.employee_records e where e.id = r.employee_id);
alter table public.leave_requests enable trigger guard;
create function public.block_self_decision() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status in ('APPROVED','REJECTED') and old.requested_by = auth.uid() then raise exception 'SELF_APPROVAL'; end if;
  return new;
end $$;
create trigger no_self_decision before update on public.leave_requests for each row execute function public.block_self_decision();

-- 2. A team may not hold an employee whose record is in another department.
create function public.guard_member_department() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.employee_records e join public.teams t on t.organization_id = e.organization_id
      where t.id = new.team_id and e.user_id = new.user_id and e.department_id <> t.department_id) then raise exception 'DEPARTMENT_MISMATCH'; end if;
  return new;
end $$;
create function public.end_mismatched_memberships() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.team_members m set ended_at = now() from public.teams t
  where t.id = m.team_id and m.organization_id = new.organization_id and m.user_id = new.user_id and m.ended_at is null and t.department_id <> new.department_id;
  return null;
end $$;
create trigger c_department before insert on public.team_members for each row execute function public.guard_member_department();
create trigger end_memberships after insert or update of department_id, user_id on public.employee_records for each row execute function public.end_mismatched_memberships();
update public.team_members m set ended_at = now() from public.teams t, public.employee_records e
  where t.id = m.team_id and e.organization_id = m.organization_id and e.user_id = m.user_id and m.ended_at is null and t.department_id <> e.department_id;
revoke execute on function public.block_self_decision(), public.guard_member_department(), public.end_mismatched_memberships() from public, anon, authenticated;
commit;
