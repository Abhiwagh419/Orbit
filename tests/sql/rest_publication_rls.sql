-- SCRATCH plain PostgreSQL only; runs the 009-021 chain first.
\ir status_fallback_rls.sql
\ir ../../supabase/migrations/022_rest_and_team_shifts.sql
do $$ begin perform public.must_fail(format('update public.workspace_state set payload = %L', '{"data":{"settings":{"minRestHours":11},"employees":[{"id":"z","shiftId":"n"}],"shifts":[{"id":"n","start":"18:00","end":"08:00"}]},"roster":{"month":"2030-01","status":"PUBLISHED","assignments":[{"employeeId":"z","date":"2030-01-01"},{"employeeId":"z","date":"2030-01-02"}]}}'), 'P0001'); end $$;
