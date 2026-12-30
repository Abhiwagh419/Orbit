begin;
drop trigger shift_publication on public.workspace_state;
drop function public.block_shift_publication();
drop table public.shift_identity;
-- status_change stays: the history function writes it.
create or replace function public.employee_status_on(p uuid, d date) returns text language sql stable security definer set search_path = '' as $$ select coalesce((select status from public.employee_history where employee_id = p and effective_on <= d order by id desc limit 1), 'ACTIVE') $$;
commit;
