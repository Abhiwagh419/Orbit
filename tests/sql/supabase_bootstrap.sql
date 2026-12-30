-- Minimal stand-in for what Supabase provides. Scratch databases only; it is not real Supabase Auth.
do $$ declare r text; begin foreach r in array array['anon','authenticated','service_role'] loop
  begin execute format('create role %I nologin', r); exception when duplicate_object then null; end;
end loop; end $$;
create schema auth;
create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}', created_at timestamptz default now());
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
grant usage on schema auth, public to anon, authenticated, service_role;
-- Supabase grants these by default, so the migrations' revokes are really exercised.
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
