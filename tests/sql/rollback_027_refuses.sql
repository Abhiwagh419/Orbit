-- A successful run would revoke this grant, so keeping it proves the migration refused.
grant execute on function public.fx_owner() to anon;
\set ON_ERROR_STOP 0
\ir ../../supabase/migrations/027_definer_grants.sql
\set ON_ERROR_STOP 1
do $$ begin assert has_function_privilege('anon', 'public.fx_owner()', 'execute'), 'migration accepted an unsafe schema'; end $$;
revoke execute on function public.fx_owner() from anon;
