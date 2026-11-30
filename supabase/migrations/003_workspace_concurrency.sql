-- Stop an old browser session from overwriting newer workspace data.
-- Run after migrations 001 and 002.
-- Each save must include the latest workspace revision.

alter table public.workspace_state
  add column if not exists revision bigint not null default 1;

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
begin
  if auth.uid() is null or not public.is_manager() then
    raise exception 'MANAGER_ROLE_REQUIRED';
  end if;

  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception 'WORKSPACE_PAYLOAD_MUST_BE_OBJECT';
  end if;

  if p_expected_revision = 0 then
    insert into public.workspace_state (id, payload, updated_by, updated_at, revision)
    values ('primary-workspace', p_payload, auth.uid(), now(), 1)
    on conflict (id) do nothing;

    get diagnostics v_rows = row_count;
    if v_rows = 1 then
      return 1;
    end if;
    raise exception 'WORKSPACE_VERSION_CONFLICT';
  end if;

  update public.workspace_state
     set payload = p_payload,
         updated_by = auth.uid(),
         updated_at = now(),
         revision = revision + 1
   where id = 'primary-workspace'
     and revision = p_expected_revision
  returning revision into v_revision;

  if v_revision is null then
    raise exception 'WORKSPACE_VERSION_CONFLICT';
  end if;

  return v_revision;
end;
$$;

-- Use the function for saves so the revision check is not skipped.
revoke insert, update, delete on public.workspace_state from authenticated;
grant select on public.workspace_state to authenticated;

revoke all on function public.save_workspace_state(jsonb, bigint) from public;
revoke all on function public.save_workspace_state(jsonb, bigint) from anon;
grant execute on function public.save_workspace_state(jsonb, bigint) to authenticated;
