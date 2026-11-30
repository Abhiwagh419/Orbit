-- Orbit Phase 2: trusted publication boundary.
-- Apply after 001-004. The workspace remains snapshot-backed during the repository cutover.
-- Publication checks are performed in PostgreSQL and committed with the revision update + audit event.

begin;

create or replace function public.save_workspace_state(
  p_payload jsonb,
  p_expected_revision bigint
) returns bigint
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_revision bigint;
  v_rows integer;
  v_existing jsonb;
  v_incoming_roster jsonb;
  v_existing_roster jsonb;
begin
  if auth.uid() is null or not public.is_manager() then
    raise exception 'MANAGER_ROLE_REQUIRED';
  end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception 'WORKSPACE_PAYLOAD_MUST_BE_OBJECT';
  end if;

  select payload into v_existing from public.workspace_state where id='primary-workspace' for update;
  v_incoming_roster := p_payload->'roster';
  v_existing_roster := v_existing->'roster';
  if coalesce(v_existing_roster->>'status','') = 'PUBLISHED'
     and v_existing_roster->>'id' = v_incoming_roster->>'id'
     and v_existing_roster is distinct from v_incoming_roster then
    raise exception 'PUBLISHED_ROSTER_IMMUTABLE';
  end if;

  if p_expected_revision = 0 then
    insert into public.workspace_state (id, payload, updated_by, updated_at, revision)
    values ('primary-workspace', p_payload, auth.uid(), now(), 1)
    on conflict (id) do nothing;
    get diagnostics v_rows = row_count;
    if v_rows = 1 then return 1; end if;
    raise exception 'WORKSPACE_VERSION_CONFLICT';
  end if;

  update public.workspace_state
     set payload=p_payload, updated_by=auth.uid(), updated_at=now(), revision=revision+1
   where id='primary-workspace' and revision=p_expected_revision
  returning revision into v_revision;
  if v_revision is null then raise exception 'WORKSPACE_VERSION_CONFLICT'; end if;
  return v_revision;
end;
$$;

create or replace function public.publish_workspace_state(
  p_payload jsonb,
  p_expected_revision bigint
) returns bigint
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_revision bigint;
  v_current jsonb;
  v_data jsonb;
  v_roster jsonb;
  v_assignment jsonb;
  v_employee jsonb;
  v_brand jsonb;
  v_bundle jsonb;
  v_emp_id text;
  v_date date;
  v_month text;
  v_process text;
  v_process_ids jsonb;
  v_dow integer;
  v_rows integer;
  v_issues jsonb := '[]'::jsonb;
begin
  if auth.uid() is null or not public.is_manager() then
    raise exception 'MANAGER_ROLE_REQUIRED';
  end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object'
     or jsonb_typeof(p_payload->'data') <> 'object'
     or jsonb_typeof(p_payload->'roster') <> 'object' then
    raise exception 'INVALID_WORKSPACE_PAYLOAD';
  end if;

  v_data := p_payload->'data';
  v_roster := p_payload->'roster';
  v_month := p_payload->>'month';
  if v_month is null or v_month !~ '^20[0-9]{2}-(0[1-9]|1[0-2])$'
     or v_roster->>'month' is distinct from v_month then
    raise exception 'INVALID_ROSTER_MONTH';
  end if;
  if v_roster->>'status' <> 'PUBLISHED' then
    raise exception 'ROSTER_MUST_BE_MARKED_PUBLISHED';
  end if;
  if coalesce((v_roster->'validation'->>'valid')::boolean,false) is not true
     or coalesce((v_roster->'validation'->>'hardCount')::integer,1) <> 0 then
    raise exception 'CLIENT_VALIDATION_NOT_CLEAR';
  end if;
  if jsonb_typeof(v_roster->'assignments') <> 'array'
     or jsonb_typeof(v_data->'employees') <> 'array'
     or jsonb_typeof(v_data->'brands') <> 'array'
     or jsonb_typeof(v_data->'bundles') <> 'array'
     or jsonb_typeof(v_data->'eligibility') <> 'array'
     or jsonb_typeof(v_data->'absences') <> 'array' then
    raise exception 'INVALID_ROSTER_DATA_SHAPE';
  end if;
  if jsonb_array_length(v_data->'employees')=0 or jsonb_array_length(v_data->'brands')=0 then
    raise exception 'EMPTY_WORKFORCE_OR_BRAND_CATALOG';
  end if;

  -- Independent database-side hard checks for every assignment.
  for v_assignment in select value from jsonb_array_elements(v_roster->'assignments') loop
    begin
      v_date := (v_assignment->>'date')::date;
    exception when others then
      raise exception 'INVALID_ASSIGNMENT_DATE';
    end;
    if to_char(v_date,'YYYY-MM') <> v_month then
      raise exception 'OUT_OF_MONTH_ASSIGNMENT';
    end if;
    v_emp_id := v_assignment->>'employeeId';
    select value into v_employee from jsonb_array_elements(v_data->'employees') where value->>'id'=v_emp_id limit 1;
    if v_employee is null or coalesce((v_employee->>'isRostered')::boolean,false) is not true then
      raise exception 'UNKNOWN_OR_NON_ROSTERED_EMPLOYEE';
    end if;
    if (v_employee->>'joinedOn' is not null and v_date < (v_employee->>'joinedOn')::date)
       or (v_employee->>'exitedOn' is not null and v_date > (v_employee->>'exitedOn')::date) then
      raise exception 'EMPLOYEE_OUTSIDE_EMPLOYMENT_DATES';
    end if;
    v_dow := extract(dow from v_date)::integer;
    if (v_employee->>'weeklyOffDay') is not null and (v_employee->>'weeklyOffDay')::integer=v_dow then
      raise exception 'WEEKLY_OFF_ASSIGNMENT_CONFLICT';
    end if;
    if exists (
      select 1 from jsonb_array_elements(v_data->'absences') as absence(value)
      where absence.value->>'employeeId'=v_emp_id and absence.value->>'date'=v_date::text
    ) then raise exception 'EMPLOYEE_ABSENCE_CONFLICT'; end if;

    select value into v_brand from jsonb_array_elements(v_data->'brands') where value->>'id'=v_assignment->>'brandId' limit 1;
    select value into v_bundle from jsonb_array_elements(v_data->'bundles') where value->>'id'=v_assignment->>'bundleId' limit 1;
    if v_brand is null or v_bundle is null
       or v_bundle->>'brandId' is distinct from v_brand->>'id'
       or coalesce((v_brand->>'isActive')::boolean,false) is not true then
      raise exception 'UNKNOWN_OR_INACTIVE_BRAND_OR_BUNDLE';
    end if;
    v_process_ids := v_assignment->'processIds';
    if jsonb_typeof(v_process_ids)<>'array' or jsonb_array_length(v_process_ids)=0 then
      raise exception 'ASSIGNMENT_REQUIRES_PROCESSES';
    end if;
    for v_process in select jsonb_array_elements_text(v_process_ids) loop
      if not (v_bundle->'processIds' ? v_process) then
        raise exception 'PROCESS_OUTSIDE_BUNDLE';
      end if;
      if not exists (
        select 1 from jsonb_array_elements(v_data->'eligibility') as eligibility(value)
        where eligibility.value->>'employeeId'=v_emp_id and eligibility.value->>'bundleId'=v_assignment->>'bundleId'
          and eligibility.value->>'processId'=v_process
      ) then raise exception 'EMPLOYEE_NOT_ELIGIBLE_FOR_PROCESS'; end if;
    end loop;
    if (select count(*) from jsonb_array_elements_text(v_process_ids)) <>
       (select count(distinct value) from jsonb_array_elements_text(v_process_ids)) then
      raise exception 'DUPLICATE_PROCESS_IN_ASSIGNMENT';
    end if;
  end loop;

  -- A person can only hold one full-shift bundle on a date.
  if exists (
    select 1
    from jsonb_array_elements(v_roster->'assignments') as assignment(value)
    group by assignment.value->>'employeeId',assignment.value->>'date'
    having count(*)>1
  ) then raise exception 'DOUBLE_BOOKING'; end if;

  -- Serialize the publication against every other workspace writer.
  select payload into v_current from public.workspace_state
   where id='primary-workspace' and revision=p_expected_revision for update;
  if not found then raise exception 'WORKSPACE_VERSION_CONFLICT'; end if;
  if coalesce(v_current->'roster'->>'status','')='PUBLISHED'
     and v_current->'roster'->>'id'=v_roster->>'id' then
    raise exception 'PUBLISHED_ROSTER_IMMUTABLE';
  end if;

  update public.workspace_state
     set payload=p_payload, updated_by=auth.uid(), updated_at=now(), revision=revision+1
   where id='primary-workspace' and revision=p_expected_revision
  returning revision into v_revision;
  if v_revision is null then raise exception 'WORKSPACE_VERSION_CONFLICT'; end if;

  insert into public.audit_events(actor_id,action,entity_type,entity_id,details)
  values(auth.uid(),'ROSTER_PUBLISHED','ROSTER',v_roster->>'id',
    jsonb_build_object('month',v_month,'assignment_count',jsonb_array_length(v_roster->'assignments'),'revision',v_revision));
  return v_revision;
end;
$$;

revoke all on function public.publish_workspace_state(jsonb,bigint) from public;
revoke all on function public.publish_workspace_state(jsonb,bigint) from anon;
grant execute on function public.publish_workspace_state(jsonb,bigint) to authenticated;

commit;
