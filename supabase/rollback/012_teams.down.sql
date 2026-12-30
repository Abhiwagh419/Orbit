begin;
drop policy dm_read_members on public.org_members;
drop table public.team_supervisors, public.team_members, public.teams cascade;
drop function public.can_manage_team(uuid), public.supervises_team(uuid), public.on_team(uuid), public.guard_team(), public.guard_assignment(), public.transfer_member();
commit;
