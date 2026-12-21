begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

-- Supabase default ACLs can give service_role more privileges than the
-- original migration's explicit grants. Application callers only read and append.
revoke all privileges on table public.behavior_events from service_role;
grant select, insert on table public.behavior_events to service_role;

revoke all privileges on sequence public.behavior_events_id_seq from service_role;
grant usage on sequence public.behavior_events_id_seq to service_role;

-- The insert trigger and the database owner's retention job do not require
-- service_role to execute their functions directly.
revoke execute on function public.validate_behavior() from service_role;
revoke execute on function public.prune_behavior() from service_role;

commit;
