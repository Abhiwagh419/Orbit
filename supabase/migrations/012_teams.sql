-- Additive. Rollback (destroys team data): supabase/rollback/012_teams.down.sql
begin;
create table public.teams (
  id uuid primary key default gen_random_uuid(), organization_id uuid not null, department_id uuid not null,
  code text not null check (code ~ '^[A-Z0-9_-]{2,12}$'), name text not null check (btrim(name) <> ''),
  description text not null default '', lead_user_id uuid, archived_at timestamptz,
  created_at timestamptz not null default now(), created_by uuid default auth.uid(), updated_at timestamptz, updated_by uuid,
  unique (organization_id, department_id, code), unique (organization_id, id),
  foreign key (organization_id, department_id) references public.departments (organization_id, id),
  foreign key (organization_id, lead_user_id) references public.org_members (organization_id, user_id));
do $$ declare t text; begin foreach t in array array['team_members','team_supervisors'] loop
  execute format('create table public.%I (id uuid primary key default gen_random_uuid(), organization_id uuid not null, team_id uuid not null, user_id uuid not null,
    started_at timestamptz not null default now(), ended_at timestamptz check (ended_at >= started_at),
    foreign key (organization_id, team_id) references public.teams (organization_id, id),
    foreign key (organization_id, user_id) references public.org_members (organization_id, user_id))', t);
  execute format('create index on public.%I (team_id)', t);
end loop; end $$;
create unique index one_team on public.team_members (organization_id, user_id) where ended_at is null;
create unique index one_supervision on public.team_supervisors (team_id, user_id) where ended_at is null;

create function public.can_manage_team(p_team uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.teams t where t.id = p_team and (public.org_role(t.organization_id) in ('ORG_ADMIN','HR_MANAGER') or public.manages_department(t.organization_id, t.department_id))) $$;
create function public.supervises_team(p_team uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.team_supervisors s join public.teams t on t.id = s.team_id where s.team_id = p_team and s.user_id = auth.uid()
    and s.ended_at is null and t.archived_at is null and public.org_role(s.organization_id) = 'SUPERVISOR') $$;
create function public.on_team(p_team uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.team_members m join public.teams t on t.id = m.team_id where m.team_id = p_team and m.user_id = auth.uid()
    and m.ended_at is null and t.archived_at is null and public.org_role(m.organization_id) is not null) $$;

create function public.guard_team() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' and exists (select 1 from public.departments where id = new.department_id and archived_at is not null) then raise exception 'DEPARTMENT_ARCHIVED'; end if;
  if new.lead_user_id is not null and (tg_op = 'INSERT' or new.lead_user_id is distinct from old.lead_user_id) and not exists (
    select 1 from public.team_members m join public.org_members o using (organization_id, user_id)
    where m.team_id = new.id and m.user_id = new.lead_user_id and m.ended_at is null and o.active) then raise exception 'LEAD_NOT_TEAM_MEMBER'; end if;
  if tg_op = 'UPDATE' then new.updated_at := now(); new.updated_by := auth.uid(); end if;
  return new;
end $$;
create function public.guard_assignment() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if old.ended_at is not null then raise exception 'HISTORY_IMMUTABLE'; end if;
    new.ended_at := now();
    if tg_table_name = 'team_members' then update public.teams set lead_user_id = null where id = old.team_id and lead_user_id = old.user_id; end if;
  elsif not exists (select 1 from public.org_members o, public.teams t where o.organization_id = new.organization_id and o.user_id = new.user_id and o.active
      and t.id = new.team_id and t.archived_at is null and (tg_table_name = 'team_members' or o.role = 'SUPERVISOR')) then raise exception 'INVALID_ASSIGNMENT';
  end if;
  return new;
end $$;
-- Runs as the caller, so a transfer only ends a membership the caller may manage.
create function public.transfer_member() returns trigger language plpgsql set search_path = '' as $$
begin
  update public.team_members set ended_at = now() where organization_id = new.organization_id and user_id = new.user_id and ended_at is null and team_id <> new.team_id;
  return new;
end $$;
create trigger guard_team before insert or update on public.teams for each row execute function public.guard_team();
create trigger a_guard before insert or update on public.team_members for each row execute function public.guard_assignment();
create trigger b_transfer before insert on public.team_members for each row execute function public.transfer_member();
create trigger a_guard before insert or update on public.team_supervisors for each row execute function public.guard_assignment();

do $$ declare t text; f text; begin
  foreach t in array array['teams','team_members','team_supervisors'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create trigger audit_change after insert or update on public.%I for each row execute function public.audit_org_change()', t);
  end loop;
  foreach f in array array['can_manage_team(uuid)','supervises_team(uuid)','on_team(uuid)','guard_team()','guard_assignment()','transfer_member()'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
grant insert (organization_id, department_id, code, name, description), update (code, name, description, lead_user_id, archived_at) on public.teams to authenticated;
grant insert (organization_id, team_id, user_id), update (ended_at) on public.team_members, public.team_supervisors to authenticated;

create policy read_teams on public.teams for select to authenticated using (public.org_role(organization_id) in ('ORG_ADMIN','HR_MANAGER')
  or public.manages_department(organization_id, department_id) or public.supervises_team(id) or public.on_team(id));
create policy add_teams on public.teams for insert to authenticated with check (public.org_role(organization_id) in ('ORG_ADMIN','HR_MANAGER') or public.manages_department(organization_id, department_id));
create policy edit_teams on public.teams for update to authenticated using (public.org_role(organization_id) in ('ORG_ADMIN','HR_MANAGER') or public.manages_department(organization_id, department_id));
create policy read_tm on public.team_members for select to authenticated using (public.can_manage_team(team_id) or public.supervises_team(team_id) or (user_id = auth.uid() and public.org_role(organization_id) is not null));
create policy write_tm on public.team_members for all to authenticated using (public.can_manage_team(team_id)) with check (public.can_manage_team(team_id));
create policy read_ts on public.team_supervisors for select to authenticated using (public.can_manage_team(team_id) or (user_id = auth.uid() and public.org_role(organization_id) is not null));
create policy write_ts on public.team_supervisors for all to authenticated
  using (public.can_manage_team(team_id) and public.org_role(organization_id) <> 'HR_MANAGER') with check (public.can_manage_team(team_id) and public.org_role(organization_id) <> 'HR_MANAGER');
create policy dm_read_members on public.org_members for select to authenticated using (public.org_role(organization_id) = 'DEPARTMENT_MANAGER');
commit;
