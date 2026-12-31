begin;

-- Prevent a request from being reconciled more than once.
-- Check before INSERT so guard_ledger cannot mask the duplicate with
-- INSUFFICIENT_BALANCE when the second deduction is attempted.
create or replace function public.reconcile_leave(p_request uuid, p_deduct boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.leave_requests;
begin
  select * into r
  from public.leave_requests
  where id = p_request and status = 'APPROVED'
  for update;

  if r.id is null
     or coalesce(public.org_role(r.organization_id) not in ('ORG_ADMIN','HR_MANAGER'), true)
     or exists (
       select 1 from public.employee_records
       where id = r.employee_id and user_id = auth.uid()
     )
  then
    raise exception 'NOT_ALLOWED';
  end if;

  if exists (
    select 1
    from public.leave_ledger
    where request_id = r.id
      and kind = 'LEAVE_DEDUCTION'
  ) then
    raise exception using
      errcode = '23505',
      message = 'LEAVE_ALREADY_RECONCILED';
  end if;

  insert into public.leave_ledger
    (organization_id, employee_id, leave_type_id, kind, amount, effective_on, request_id, note)
  values
    (
      r.organization_id,
      r.employee_id,
      r.leave_type_id,
      'LEAVE_DEDUCTION',
      case when p_deduct then -(r.end_date - r.start_date + 1) else 0 end,
      r.start_date,
      r.id,
      case when p_deduct then 'Reconciled' else 'Already in opening balance' end
    );
end
$$;

commit;