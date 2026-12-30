-- Run on a full clean install. Permitted and denied execution.
set role anon;
do $$ declare c text; begin
  foreach c in array array['public.is_manager()', 'public.current_role()', 'public.current_pod_id()'] loop
    begin execute 'select ' || c; raise exception 'anon executed %', c; exception when insufficient_privilege then null; end;
  end loop;
end $$;
reset role;
set role authenticated;
select public.is_manager(), public.current_role(), public.current_pod_id();
