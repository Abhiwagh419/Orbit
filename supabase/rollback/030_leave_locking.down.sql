begin;
drop function public.run_carry_forward(uuid, int);
alter function public.run_carry_forward_unlocked(uuid, int) rename to run_carry_forward;
grant execute on function public.run_carry_forward(uuid, int) to authenticated;
drop function public.run_leave_expiry(uuid);
alter function public.run_leave_expiry_unlocked(uuid) rename to run_leave_expiry;
grant execute on function public.run_leave_expiry(uuid) to authenticated;
create or replace function public.protect_closed_ledger() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.kind in ('OPENING_BALANCE','ACCRUAL','ADJUSTMENT') and exists (select 1 from public.leave_carry_forwards c
      where c.employee_id = new.employee_id and c.leave_type_id = new.leave_type_id and extract(year from new.effective_on) <= c.year) then
    if new.kind <> 'ACCRUAL' then raise exception 'YEAR_CLOSED'; end if;
    new.amount := 0; new.note := 'Not credited: year already closed';
  end if;
  return new;
end $$;
drop trigger aaa_leave_lock on public.leave_requests;
drop trigger aaa_leave_lock on public.leave_ledger;
drop trigger aaa_year_lock on public.leave_year_rules;
drop function public.lock_leave_row(), public.lock_year_rules(), public.lock_year_end(uuid);
commit;
