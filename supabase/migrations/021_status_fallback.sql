-- Apply after 020. With no status history, use the record's status, as the app does.
begin;
create or replace function public.employee_status_on(p uuid, d date) returns text language sql stable security definer set search_path = '' as $$
  select case when exists (select 1 from public.employee_history where employee_id = p and status_change)
    then coalesce((select status from public.employee_history where employee_id = p and status_change and effective_on <= d order by effective_on desc, id desc limit 1), 'ACTIVE')
    else coalesce((select status from public.employee_records where id = p), 'ACTIVE') end $$;
commit;
