-- Apply after 028. Replaces the unreleased first draft of 029. Calendar leave year.
begin;
do $$ begin
  if (select array_agg(conname::text order by conname::text) from pg_constraint where conrelid = 'public.leave_ledger'::regclass and contype = 'c')
     is distinct from array['leave_ledger_kind_check','ledger_amount'] then raise exception 'UNEXPECTED_LEDGER_CONSTRAINTS'; end if;
end $$;
alter table public.leave_ledger drop constraint leave_ledger_kind_check, drop constraint ledger_amount,
  add constraint leave_ledger_kind_check check (kind in ('OPENING_BALANCE','ACCRUAL','LEAVE_DEDUCTION','REVERSAL','ADJUSTMENT','CARRY_FORWARD','EXPIRY')),
  add constraint ledger_amount check (amount <> 0 or kind in ('ACCRUAL','LEAVE_DEDUCTION','CARRY_FORWARD'));
create unique index one_year_end on public.leave_ledger (employee_id, leave_type_id, effective_on, kind) where kind in ('CARRY_FORWARD','EXPIRY');

-- The rules for a year are written down, never inferred from today's policies. carry_cap null = no cap.
create table public.leave_year_rules (
  organization_id uuid not null, leave_type_id uuid not null, year int not null, carry_cap numeric(6,2) check (carry_cap >= 0),
  expiry_months smallint check (expiry_months between 1 and 11), set_by uuid default auth.uid(), set_at timestamptz not null default now(),
  primary key (leave_type_id, year), foreign key (organization_id, leave_type_id) references public.leave_types (organization_id, id));
create table public.leave_carry_forwards (
  organization_id uuid not null, employee_id uuid not null references public.employee_records(id), leave_type_id uuid not null references public.leave_types(id),
  year int not null, closing numeric(8,2) not null, carried numeric(8,2) not null, forfeited numeric(8,2) not null, expires_on date, expired numeric(8,2),
  run_by uuid default auth.uid(), run_at timestamptz not null default now(), primary key (employee_id, leave_type_id, year));
alter table public.leave_year_rules enable row level security;
alter table public.leave_carry_forwards enable row level security;
revoke all on public.leave_year_rules, public.leave_carry_forwards from anon, authenticated;
grant select on public.leave_year_rules, public.leave_carry_forwards to authenticated;
grant insert (organization_id, leave_type_id, year, carry_cap, expiry_months), delete on public.leave_year_rules to authenticated;
create policy read_rules on public.leave_year_rules for select to authenticated using (public.org_role(organization_id) is not null);
create policy add_rules on public.leave_year_rules for insert to authenticated with check (public.org_role(organization_id) in ('ORG_ADMIN','HR_MANAGER'));
create policy drop_unused_rules on public.leave_year_rules for delete to authenticated using (public.org_role(organization_id) in ('ORG_ADMIN','HR_MANAGER')
  and not exists (select 1 from public.leave_carry_forwards c where c.leave_type_id = leave_year_rules.leave_type_id and c.year = leave_year_rules.year));
create trigger audit_change after insert or delete on public.leave_year_rules for each row execute function public.audit_org_change();
create policy read_carry on public.leave_carry_forwards for select to authenticated using (exists (select 1 from public.employee_records e where e.id = employee_id));

-- Ledger entries with the date they belong to: a reversal belongs to the leave it cancels.
create view public.leave_ledger_dated with (security_invoker = true) as
  select l.*, coalesce((select d.effective_on from public.leave_ledger d where d.request_id = l.request_id and d.kind = 'LEAVE_DEDUCTION' and l.kind = 'REVERSAL'), l.effective_on) as belongs_on
  from public.leave_ledger l;
revoke all on public.leave_ledger_dated from anon, authenticated;

-- Lowest running total of the entries after a date (0 or below). Credits come first on the same day.
create function public.lowest_after(p_employee uuid, p_type uuid, p_after date) returns numeric language sql stable security definer set search_path = '' as $$
  select least(0, coalesce(min(s), 0)) from (select sum(amount) over (order by belongs_on, amount desc, id) as s
    from public.leave_ledger_dated where employee_id = p_employee and leave_type_id = p_type and belongs_on > p_after) x $$;

create function public.run_carry_forward(p_org uuid, p_year int) returns jsonb language plpgsql security definer set search_path = '' as $$
declare r record; rule public.leave_year_rules; closing numeric; kept numeric; why text; expiry date; year_end date := make_date(p_year, 12, 31);
  done jsonb := '[]'; skipped jsonb := '[]';
begin
  if coalesce(public.org_role(p_org) not in ('ORG_ADMIN','HR_MANAGER'), true) then raise exception 'NOT_ALLOWED'; end if;
  if p_year >= extract(year from current_date) then raise exception 'YEAR_NOT_ENDED'; end if;
  for r in select distinct l.employee_id, l.leave_type_id from public.leave_ledger_dated l join public.leave_types t on t.id = l.leave_type_id and t.tracking <> 'UNTRACKED'
      where l.organization_id = p_org and l.belongs_on <= year_end order by 1, 2 loop
    perform pg_advisory_xact_lock(hashtextextended(r.employee_id::text || r.leave_type_id::text, 0));
    continue when exists (select 1 from public.leave_carry_forwards where employee_id = r.employee_id and leave_type_id = r.leave_type_id and year = p_year);
    select * into rule from public.leave_year_rules where leave_type_id = r.leave_type_id and year = p_year;
    select coalesce(sum(amount), 0) into closing from public.leave_ledger_dated where employee_id = r.employee_id and leave_type_id = r.leave_type_id and belongs_on <= year_end;
    kept := least(closing, coalesce(rule.carry_cap, closing));
    why := case
      when rule.year is null then 'No carry rules recorded for this year'
      when exists (select 1 from public.leave_carry_forwards where employee_id = r.employee_id and leave_type_id = r.leave_type_id and year > p_year) then 'A later year is already closed'
      when exists (select 1 from public.leave_requests where employee_id = r.employee_id and leave_type_id = r.leave_type_id and status = 'PENDING' and start_date <= year_end) then 'A leave request from this year is pending'
      when exists (select 1 from public.leave_carry_forwards where employee_id = r.employee_id and leave_type_id = r.leave_type_id and expired is null and expires_on <= year_end) then 'Run expiry for the earlier year first'
      when closing <= 0 then 'No unused days'
      when kept + public.lowest_after(r.employee_id, r.leave_type_id, year_end) < 0 then 'Later leave used more than the cap; reconcile first' end;
    if why is not null then
      skipped := skipped || jsonb_build_object('employee_id', r.employee_id, 'leave_type_id', r.leave_type_id, 'reason', why); continue; end if;
    expiry := case when rule.expiry_months is not null then (year_end + make_interval(months => rule.expiry_months))::date end;
    insert into public.leave_carry_forwards (organization_id, employee_id, leave_type_id, year, closing, carried, forfeited, expires_on)
    values (p_org, r.employee_id, r.leave_type_id, p_year, closing, kept, closing - kept, expiry);
    if closing > kept then insert into public.leave_ledger (organization_id, employee_id, leave_type_id, kind, amount, effective_on, note)
      values (p_org, r.employee_id, r.leave_type_id, 'EXPIRY', kept - closing, year_end, 'Above the cap for ' || p_year); end if;
    insert into public.leave_ledger (organization_id, employee_id, leave_type_id, kind, amount, effective_on, note)
    values (p_org, r.employee_id, r.leave_type_id, 'CARRY_FORWARD', 0, year_end + 1, 'Carried ' || kept || ' days from ' || p_year);
    done := done || jsonb_build_object('employee_id', r.employee_id, 'leave_type_id', r.leave_type_id, 'carried', kept, 'forfeited', closing - kept, 'expires_on', expiry);
  end loop;
  return jsonb_build_object('processed', done, 'skipped', skipped);
end $$;

create function public.run_leave_expiry(p_org uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.leave_carry_forwards; used numeric; through numeric; gone numeric; why text; first_day date; done jsonb := '[]'; skipped jsonb := '[]';
begin
  if coalesce(public.org_role(p_org) not in ('ORG_ADMIN','HR_MANAGER'), true) then raise exception 'NOT_ALLOWED'; end if;
  for r in select * from public.leave_carry_forwards where organization_id = p_org and expired is null and expires_on < current_date order by employee_id, leave_type_id, year loop
    perform pg_advisory_xact_lock(hashtextextended(r.employee_id::text || r.leave_type_id::text, 0));
    continue when exists (select 1 from public.leave_carry_forwards where employee_id = r.employee_id and leave_type_id = r.leave_type_id and year = r.year and expired is not null);
    first_day := make_date(r.year + 1, 1, 1);
    select -coalesce(sum(amount), 0) into used from public.leave_ledger_dated where employee_id = r.employee_id and leave_type_id = r.leave_type_id
      and belongs_on between first_day and r.expires_on and (kind in ('LEAVE_DEDUCTION','REVERSAL') or (kind = 'ADJUSTMENT' and amount < 0));
    select coalesce(sum(amount), 0) into through from public.leave_ledger_dated where employee_id = r.employee_id and leave_type_id = r.leave_type_id and belongs_on <= r.expires_on;
    gone := greatest(r.carried - used, 0);
    why := case
      when exists (select 1 from public.leave_requests where employee_id = r.employee_id and leave_type_id = r.leave_type_id and status = 'PENDING' and start_date <= r.expires_on) then 'A leave request in the carry window is pending'
      when through - gone + public.lowest_after(r.employee_id, r.leave_type_id, r.expires_on) < 0 then 'Other entries already depend on these days; reconcile first' end;
    if why is not null then
      skipped := skipped || jsonb_build_object('employee_id', r.employee_id, 'leave_type_id', r.leave_type_id, 'reason', why); continue; end if;
    if gone > 0 then insert into public.leave_ledger (organization_id, employee_id, leave_type_id, kind, amount, effective_on, note)
      values (p_org, r.employee_id, r.leave_type_id, 'EXPIRY', -gone, r.expires_on, 'Unused days carried from ' || r.year); end if;
    update public.leave_carry_forwards set expired = gone where employee_id = r.employee_id and leave_type_id = r.leave_type_id and year = r.year;
    done := done || jsonb_build_object('employee_id', r.employee_id, 'leave_type_id', r.leave_type_id, 'expired', gone);
  end loop;
  return jsonb_build_object('processed', done, 'skipped', skipped);
end $$;

-- A closed year is final. Approvals and cancellations that would change it are refused.
create function public.protect_closed_year() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status <> old.status and (new.status = 'APPROVED' or (old.status = 'APPROVED' and new.status = 'CANCELLED')) and exists (
    select 1 from public.leave_carry_forwards c where c.employee_id = new.employee_id and c.leave_type_id = new.leave_type_id
      and (extract(year from new.start_date) <= c.year or (new.status = 'CANCELLED' and c.expired is not null and new.start_date <= c.expires_on))) then
    raise exception 'YEAR_CLOSED'; end if;
  return new;
end $$;
create trigger protect_closed_year before update of status on public.leave_requests for each row execute function public.protect_closed_year();
-- Late accrual is recorded as zero, visibly. Other back-dated credits or debits are refused.
create function public.protect_closed_ledger() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.kind in ('OPENING_BALANCE','ACCRUAL','ADJUSTMENT') and exists (select 1 from public.leave_carry_forwards c
      where c.employee_id = new.employee_id and c.leave_type_id = new.leave_type_id and extract(year from new.effective_on) <= c.year) then
    if new.kind <> 'ACCRUAL' then raise exception 'YEAR_CLOSED'; end if;
    new.amount := 0; new.note := 'Not credited: year already closed';
  end if;
  return new;
end $$;
create trigger protect_closed before insert on public.leave_ledger for each row execute function public.protect_closed_ledger();
revoke execute on function public.lowest_after(uuid, uuid, date), public.protect_closed_year(), public.protect_closed_ledger() from public, anon, authenticated;
revoke execute on function public.run_carry_forward(uuid, int), public.run_leave_expiry(uuid) from public, anon;
grant execute on function public.run_carry_forward(uuid, int), public.run_leave_expiry(uuid) to authenticated;
commit;
