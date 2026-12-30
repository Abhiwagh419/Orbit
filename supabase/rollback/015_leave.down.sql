-- Destroys leave data.
begin;
drop table public.leave_requests, public.leave_types;
drop function public.guard_leave(), public.is_own_employee(uuid), public.can_decide_leave(uuid);
commit;
