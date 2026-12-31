-- Apply after 029. One lock protocol: request row (if any), then organization year-end, then employee and leave type.
begin;
-- Waiting only helps if the next statement sees what was committed meanwhile.
create function public.lock_leave_row() returns trigger language plpgsql set search_path = '' as $$
begin
  if current_setting('transaction_isolation') <> 'read committed' then raise exception 'UNSUPPORTED_ISOLATION'; end if;
  perform pg_advisory_xact_lock(hashtextextended(new.employee_id::text || new.leave_type_id::text, 0));
  return new;
end $$;
-- Named to fire before every other BEFORE trigger, so all their checks run under the lock.
create trigger aaa_leave_lock before insert or update on public.leave_requests for each row execute function public.lock_leave_row();
create trigger aaa_leave_lock before insert on public.leave_ledger for each row execute function public.lock_leave_row();
create function public.lock_year_end(p_org uuid) returns void language plpgsql set search_path = '' as $$
begin
  if current_setting('transaction_isolation') <> 'read committed' then raise exception 'UNSUPPORTED_ISOLATION'; end if;
  perform pg_advisory_xact_lock(hashtextextended('year-end:' || p_org::text, 0));
end $$;
create function public.lock_year_rules() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then perform public.lock_year_end(new.organization_id); return new; end if;
  perform public.lock_year_end(old.organization_id);
  if exists (select 1 from public.leave_carry_forwards where leave_type_id = old.leave_type_id and year = old.year) then raise exception 'YEAR_CLOSED'; end if;
  return old;
end $$;
create trigger aaa_year_lock before insert or delete on public.leave_year_rules for each row execute function public.lock_year_rules();
revoke execute on function public.lock_leave_row(), public.lock_year_end(uuid), public.lock_year_rules() from public, anon, authenticated;
create or replace function public.protect_closed_ledger() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (new.kind in ('OPENING_BALANCE','ACCRUAL','ADJUSTMENT') or (new.kind = 'LEAVE_DEDUCTION' and new.amount <> 0)) and exists (select 1 from public.leave_carry_forwards c
      where c.employee_id = new.employee_id and c.leave_type_id = new.leave_type_id and extract(year from new.effective_on) <= c.year) then
    if new.kind <> 'ACCRUAL' then raise exception 'YEAR_CLOSED'; end if;
    new.amount := 0; new.note := 'Not credited: year already closed';
  end if;
  return new;
end $$;
alter function public.run_carry_forward(uuid, int) rename to run_carry_forward_unlocked;
revoke execute on function public.run_carry_forward_unlocked(uuid, int) from public, anon, authenticated;
create function public.run_carry_forward(p_org uuid, p_year int) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(public.org_role(p_org) not in ('ORG_ADMIN','HR_MANAGER'), true) then raise exception 'NOT_ALLOWED'; end if;
  perform public.lock_year_end(p_org);
  return public.run_carry_forward_unlocked(p_org, p_year);
end $$;
revoke execute on function public.run_carry_forward(uuid, int) from public, anon;
grant execute on function public.run_carry_forward(uuid, int) to authenticated;
alter function public.run_leave_expiry(uuid) rename to run_leave_expiry_unlocked;
revoke execute on function public.run_leave_expiry_unlocked(uuid) from public, anon, authenticated;
create function public.run_leave_expiry(p_org uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(public.org_role(p_org) not in ('ORG_ADMIN','HR_MANAGER'), true) then raise exception 'NOT_ALLOWED'; end if;
  perform public.lock_year_end(p_org);
  return public.run_leave_expiry_unlocked(p_org);
end $$;
revoke execute on function public.run_leave_expiry(uuid) from public, anon;
grant execute on function public.run_leave_expiry(uuid) to authenticated;
commit;
