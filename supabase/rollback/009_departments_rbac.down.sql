-- DESTROYS all data in the tables added by 009. Back it up first.
begin;
drop table public.org_audit_events, public.manager_departments, public.departments, public.org_members, public.organizations cascade;
drop function public.audit_org_change(), public.manages_department(uuid, uuid), public.org_role(uuid);
commit;
