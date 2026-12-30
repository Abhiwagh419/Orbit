begin;
drop trigger if exists leave_publication on public.workspace_state;
drop function if exists public.block_leave_publication();
commit;
