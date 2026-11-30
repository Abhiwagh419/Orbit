-- Migration 007: database-side calendar and coverage validation.
-- Run only after migrations 001 through 006.
-- This preserves the JSONB snapshot architecture while removing trust in
-- client-supplied coverage validation for publication.

begin;

-- Independently recompute calendar-derived demand and coverage in PostgreSQL.
-- This deliberately uses the same JSONB workspace model as the current browser app.
create or replace function public.assert_workspace_roster_coverage(p_payload jsonb)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_data jsonb;
  v_roster jsonb;
  v_overrides jsonb;
  v_bundle jsonb;
  v_brand jsonb;
  v_requirement jsonb;
  v_override jsonb;
  v_assignment jsonb;
  v_month text;
  v_month_start date;
  v_month_end date;
  v_date date;
  v_bundle_id text;
  v_brand_id text;
  v_process_id text;
  v_calendar text;
  v_is_operating boolean;
  v_min_staff integer;
  v_bundle_demand integer;
  v_active_processes text[];
  v_assigned integer;
begin
  if p_payload is null
     or jsonb_typeof(p_payload->'data') <> 'object'
     or jsonb_typeof(p_payload->'roster') <> 'object' then
    raise exception 'INVALID_WORKSPACE_PAYLOAD';
  end if;

  v_data := p_payload->'data';
  v_roster := p_payload->'roster';
  v_month := p_payload->>'month';
  v_month_start := (v_month || '-01')::date;
  v_month_end := (v_month_start + interval '1 month - 1 day')::date;
  v_overrides := coalesce(v_roster->'overrides', '[]'::jsonb);

  if jsonb_typeof(v_data->'brands') <> 'array'
     or jsonb_typeof(v_data->'bundles') <> 'array'
     or jsonb_typeof(v_data->'requirements') <> 'array'
     or jsonb_typeof(v_data->'holidays') <> 'array'
     or jsonb_typeof(v_data->'employees') <> 'array'
     or jsonb_typeof(v_data->'eligibility') <> 'array'
     or jsonb_typeof(v_data->'absences') <> 'array'
     or jsonb_typeof(v_roster->'assignments') <> 'array'
     or jsonb_typeof(v_overrides) <> 'array' then
    raise exception 'INVALID_COVERAGE_DATA_SHAPE';
  end if;

  -- Reject malformed date overrides rather than silently ignoring them.
  for v_override in select value from jsonb_array_elements(v_overrides) loop
    if coalesce(v_override->>'processId', '') = ''
       or coalesce(v_override->>'fromDate', '') !~ '^\d{4}-\d{2}-\d{2}$'
       or coalesce(v_override->>'toDate', '') !~ '^\d{4}-\d{2}-\d{2}$' then
      raise exception 'INVALID_DATE_OVERRIDE';
    end if;
    if (v_override->>'fromDate')::date > (v_override->>'toDate')::date then
      raise exception 'INVALID_DATE_OVERRIDE_RANGE';
    end if;
    if v_override ? 'isOperating'
       and jsonb_typeof(v_override->'isOperating') not in ('boolean', 'null') then
      raise exception 'INVALID_DATE_OVERRIDE_OPERATING_FLAG';
    end if;
    if v_override ? 'minStaff' and v_override->'minStaff' <> 'null'::jsonb then
      if jsonb_typeof(v_override->'minStaff') <> 'number'
         or (v_override->>'minStaff')::numeric <> trunc((v_override->>'minStaff')::numeric)
         or (v_override->>'minStaff')::integer < 1
         or (v_override->>'minStaff')::integer > 50 then
        raise exception 'INVALID_DATE_OVERRIDE_MINIMUM';
      end if;
    end if;
  end loop;

  -- Every active brand/bundle is evaluated for every date in the selected month.
  for v_date in
    select generate_series(v_month_start, v_month_end, interval '1 day')::date
  loop
    for v_bundle in select value from jsonb_array_elements(v_data->'bundles') loop
      v_bundle_id := v_bundle->>'id';
      v_brand_id := v_bundle->>'brandId';
      v_brand := null;
      select value into v_brand
      from jsonb_array_elements(v_data->'brands')
      where value->>'id' = v_brand_id
      limit 1;

      if v_brand is null or coalesce((v_brand->>'isActive')::boolean, false) is not true then
        continue;
      end if;

      v_active_processes := array[]::text[];
      v_bundle_demand := 0;

      for v_process_id in
        select jsonb_array_elements_text(coalesce(v_bundle->'processIds', '[]'::jsonb))
      loop
        v_requirement := null;
        select value into v_requirement
        from jsonb_array_elements(v_data->'requirements')
        where value->>'bundleId' = v_bundle_id
          and value->>'processId' = v_process_id
        limit 1;

        -- Match browser precedence: exact bundle override first, then wildcard;
        -- within the same scope, the last configured override wins.
        v_override := null;
        select item.value into v_override
        from jsonb_array_elements(v_overrides) with ordinality as item(value, ord)
        where item.value->>'processId' = v_process_id
          and (
            item.value->>'bundleId' = v_bundle_id
            or nullif(item.value->>'bundleId', '') is null
          )
          and (item.value->>'fromDate')::date <= v_date
          and (item.value->>'toDate')::date >= v_date
        order by
          case when item.value->>'bundleId' = v_bundle_id then 0 else 1 end,
          item.ord desc
        limit 1;

        v_is_operating := null;
        if v_override is not null and v_override ? 'isOperating'
           and v_override->'isOperating' <> 'null'::jsonb then
          v_is_operating := (v_override->>'isOperating')::boolean;
        end if;

        v_calendar := coalesce(v_requirement->>'calendar', v_brand->>'calendar', '365');
        if v_calendar not in ('365', 'no_sundays', 'no_public_holidays', 'no_sundays_holidays') then
          raise exception 'INVALID_PROCESS_CALENDAR brand=% process=% calendar=%', v_brand_id, v_process_id, v_calendar;
        end if;

        if v_is_operating is false then
          continue;
        elsif v_is_operating is null then
          if v_calendar = 'no_sundays' and extract(dow from v_date) = 0 then
            continue;
          elsif v_calendar = 'no_public_holidays' and exists (
            select 1 from jsonb_array_elements(v_data->'holidays') holiday(value)
            where holiday.value->>'date' = v_date::text
          ) then
            continue;
          elsif v_calendar = 'no_sundays_holidays'
            and (extract(dow from v_date) = 0 or exists (
              select 1 from jsonb_array_elements(v_data->'holidays') holiday(value)
              where holiday.value->>'date' = v_date::text
            )) then
            continue;
          end if;
        end if;

        v_min_staff := coalesce(
          case when v_override is not null and v_override->'minStaff' <> 'null'::jsonb
            then (v_override->>'minStaff')::integer end,
          case when v_requirement is not null and v_requirement->'minStaff' <> 'null'::jsonb
            then (v_requirement->>'minStaff')::integer end,
          (v_bundle->>'defaultMinStaff')::integer,
          1
        );
        if v_min_staff < 1 or v_min_staff > 50 then
          raise exception 'INVALID_MINIMUM_STAFF brand=% process=% minimum=%', v_brand_id, v_process_id, v_min_staff;
        end if;

        v_active_processes := array_append(v_active_processes, v_process_id);
        v_bundle_demand := greatest(v_bundle_demand, v_min_staff);
      end loop;

      -- A shared bundle uses the maximum active-process minimum, matching the
      -- scheduler's shared-staffing rule. Each active process must meet it.
      if coalesce(array_length(v_active_processes, 1), 0) = 0 then
        if exists (
          select 1 from jsonb_array_elements(v_roster->'assignments') assignment(value)
          where assignment.value->>'date' = v_date::text
            and assignment.value->>'bundleId' = v_bundle_id
        ) then
          raise exception 'ASSIGNMENT_ON_CLOSED_BUNDLE date=% bundle=%', v_date, v_bundle_id;
        end if;
        continue;
      end if;

      -- Every assignment in a bundle must contain exactly the processes
      -- operating for that bundle on that date (not a subset or superset).
      for v_assignment in
        select value from jsonb_array_elements(v_roster->'assignments')
        where value->>'date' = v_date::text
          and value->>'bundleId' = v_bundle_id
      loop
        if jsonb_array_length(v_assignment->'processIds') <> array_length(v_active_processes, 1)
           or exists (
             select 1
             from jsonb_array_elements_text(v_assignment->'processIds') assigned_process(process_id)
             where not (assigned_process.process_id = any(v_active_processes))
           ) then
          raise exception 'ASSIGNMENT_PROCESS_SET_MISMATCH date=% bundle=% employee=%',
            v_date, v_bundle_id, v_assignment->>'employeeId';
        end if;
      end loop;

      foreach v_process_id in array v_active_processes loop
        select count(*) into v_assigned
        from jsonb_array_elements(v_roster->'assignments') assignment(value)
        where assignment.value->>'date' = v_date::text
          and assignment.value->>'bundleId' = v_bundle_id
          and (assignment.value->'processIds' ? v_process_id);

        if v_assigned < v_bundle_demand then
          raise exception 'INSUFFICIENT_COVERAGE date=% brand=% bundle=% process=% required=% assigned=%',
            v_date, v_brand_id, v_bundle_id, v_process_id, v_bundle_demand, v_assigned;
        end if;
      end loop;
    end loop;
  end loop;
end;
$$;

revoke all on function public.assert_workspace_roster_coverage(jsonb) from public;
revoke all on function public.assert_workspace_roster_coverage(jsonb) from anon;
revoke all on function public.assert_workspace_roster_coverage(jsonb) from authenticated;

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
  if v_roster->>'status' is distinct from 'PUBLISHED' then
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
     or jsonb_typeof(v_data->'absences') <> 'array'
     or jsonb_typeof(v_data->'requirements') <> 'array'
     or jsonb_typeof(v_data->'holidays') <> 'array' then
    raise exception 'INVALID_ROSTER_DATA_SHAPE';
  end if;
  if jsonb_array_length(v_data->'employees')=0 or jsonb_array_length(v_data->'brands')=0 then
    raise exception 'EMPTY_WORKFORCE_OR_BRAND_CATALOG';
  end if;

  -- Check each assignment before publishing.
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

  -- A person can only have one full-shift assignment per day.
  if exists (
    select 1
    from jsonb_array_elements(v_roster->'assignments') as assignment(value)
    group by assignment.value->>'employeeId',assignment.value->>'date'
    having count(*)>1
  ) then raise exception 'DOUBLE_BOOKING'; end if;

  -- Recompute operating calendars and required coverage from trusted payload data.
  perform public.assert_workspace_roster_coverage(p_payload);

  -- Lock the current revision so another save cannot publish over it.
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
