-- Reopens both holes. Memberships ended by 016 stay ended.
begin;
drop function public.block_self_decision(), public.guard_member_department(), public.end_mismatched_memberships() cascade;
alter table public.leave_requests drop column requested_by;
commit;
