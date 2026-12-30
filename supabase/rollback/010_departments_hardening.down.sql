-- Removes the guards. Execute permissions stay restricted on purpose; the index is harmless.
begin;
drop function public.guard_org_member(), public.guard_manager_mapping() cascade;
commit;
