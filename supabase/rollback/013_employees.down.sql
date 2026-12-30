-- Destroys employee records and history.
begin;
drop table public.employee_history, public.employee_records cascade;
drop function public.guard_employee(), public.record_employee_history();
commit;
