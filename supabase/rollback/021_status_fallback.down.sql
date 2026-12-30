begin;
create or replace function public.employee_status_on(p uuid, d date) returns text language sql stable security definer set search_path = '' as $$
  select coalesce((select status from public.employee_history where employee_id = p and status_change and effective_on <= d order by effective_on desc, id desc limit 1), 'ACTIVE') $$;
commit;
