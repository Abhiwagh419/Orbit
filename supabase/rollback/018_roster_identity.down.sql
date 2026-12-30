-- Re-run 017 afterwards to restore its function.
begin;
drop trigger if exists leave_publication on public.workspace_state;
drop table public.roster_identity;
commit;
