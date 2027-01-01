-- Forward-only migration: add internal admin-only remark column on agent_applications.
-- Never expose `admin_remark` to public, user, or merchant APIs.

begin;

set local lock_timeout = '5s';
set local statement_timeout = '30s';

alter table if exists public.agent_applications
  add column if not exists admin_remark text;

comment on column public.agent_applications.admin_remark is
  'Internal admin-only remark for agent application/merchant management; never expose to public/merchant APIs.';

commit;
