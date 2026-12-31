-- Destroys rules and carry records. Posted ledger entries stay, so the wider checks stay.
begin;
do $$ begin
  if exists (select 1 from public.leave_carry_forwards) then raise exception 'YEAR_END_DATA_EXISTS: restore a backup instead; closed years cannot be rebuilt'; end if;
end $$;
drop index public.one_year_end;
drop trigger protect_closed_year on public.leave_requests;
drop trigger protect_closed on public.leave_ledger;
drop function public.run_carry_forward(uuid, int), public.run_leave_expiry(uuid), public.lowest_after(uuid, uuid, date), public.protect_closed_year(), public.protect_closed_ledger();
drop view public.leave_ledger_dated;
drop table public.leave_carry_forwards, public.leave_year_rules;
commit;
