-- Destroys shift data.
begin;
drop trigger prune_shifts on public.employee_records;
drop table public.employee_shifts, public.shifts cascade;
drop function public.guard_eligibility(), public.prune_eligibility();
commit;
