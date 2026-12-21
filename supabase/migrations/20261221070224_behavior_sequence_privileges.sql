-- Only the application service inserts events. Supabase can grant sequence
-- privileges to API roles independently of the table's RLS and grants.
revoke all privileges on sequence public.behavior_events_id_seq
  from public, anon, authenticated;
grant usage on sequence public.behavior_events_id_seq to service_role;
