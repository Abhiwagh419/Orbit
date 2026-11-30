-- Save the Orbit workspace in Supabase.
-- Run this after schema.sql.
-- The app currently saves the workspace as JSONB. This keeps its existing IDs unchanged.
-- Only signed-in Managers can access this workspace.

create table if not exists public.workspace_state (
  id text primary key check (id = 'primary-workspace'),
  payload jsonb not null,
  updated_by uuid not null references public.profiles(id),
  updated_at timestamptz not null default now()
);

alter table public.workspace_state enable row level security;

drop policy if exists workspace_state_manager_select on public.workspace_state;
create policy workspace_state_manager_select
  on public.workspace_state for select to authenticated
  using (public.is_manager());

drop policy if exists workspace_state_manager_insert on public.workspace_state;
create policy workspace_state_manager_insert
  on public.workspace_state for insert to authenticated
  with check (public.is_manager() and updated_by = auth.uid());

drop policy if exists workspace_state_manager_update on public.workspace_state;
create policy workspace_state_manager_update
  on public.workspace_state for update to authenticated
  using (public.is_manager())
  with check (public.is_manager() and updated_by = auth.uid());

revoke all on public.workspace_state from anon;
grant select, insert, update on public.workspace_state to authenticated;
