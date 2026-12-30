-- Destroys policies and ledger history. Back them up first.
begin;
drop trigger post_leave on public.leave_requests;
drop table public.leave_ledger, public.leave_policies;
drop function public.guard_ledger(), public.post_leave(), public.run_leave_accrual(uuid, date);
commit;
