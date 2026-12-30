begin;
drop trigger rest_team_publication on public.workspace_state;
drop function public.block_rest_and_team_publication();
drop table public.shift_teams;
commit;
