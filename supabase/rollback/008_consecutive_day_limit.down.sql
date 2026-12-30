-- Removes only what migration 008 added; no data changes.
begin;
drop trigger if exists workspace_day_limit on public.workspace_state;
drop function if exists public.enforce_consecutive_day_limit();
commit;
