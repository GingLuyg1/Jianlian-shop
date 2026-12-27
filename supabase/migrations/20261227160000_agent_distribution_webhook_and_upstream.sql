-- ============================================================================
-- Migration: 20261227160000_agent_distribution_webhook_and_upstream.sql
-- Purpose (Idempotent, Forward-Only, Additive):
--   Store encrypted HMAC secrets (for Dujiao-Next 1.0 /api/v1/upstream/*),
--   merchant Webhook configuration, and sanitized Webhook delivery logs.
--
-- Security Model:
--   - Does NOT modify existing public.agent_applications (which allows
--     authenticated users to SELECT their own row).
--   - Both new tables are strictly service_role-only (deny-all RLS for
--     anon/authenticated; REVOKE ALL from public, anon, authenticated).
--   - Sensitive secrets are stored ONLY as AES-256-GCM ciphertext.
--   - Delivery logs store ONLY sanitized metadata (never plaintext card codes).
-- ============================================================================

begin;

set local lock_timeout = '5s';
set local statement_timeout = '30s';

create table if not exists public.agent_api_credentials (
  application_id uuid primary key references public.agent_applications(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  app_id text not null unique,
  hmac_secret_enc text,
  webhook_url text,
  webhook_secret_enc text,
  webhook_secret_prefix text,
  webhook_enabled boolean not null default false,
  webhook_events text[] not null default array['order.delivered', 'order.refunded']::text[],
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_agent_api_credentials_user_id
  on public.agent_api_credentials (user_id);

create table if not exists public.agent_webhook_deliveries (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.agent_applications(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  app_id text not null,
  order_id uuid references public.orders(id) on delete set null,
  order_no text not null,
  event_type text not null
    check (event_type in ('order.delivered', 'order.refunded', 'webhook.test')),
  target_url text not null,
  payload_summary jsonb not null default '{}'::jsonb,
  status text not null default 'pending'
    check (status in ('pending', 'succeeded', 'failed')),
  attempt_count integer not null default 0
    check (attempt_count >= 0),
  max_attempts integer not null default 3
    check (max_attempts between 1 and 10),
  last_http_status integer,
  last_error text,
  next_retry_at timestamptz,
  delivered_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_agent_webhook_deliveries_app_created
  on public.agent_webhook_deliveries (app_id, created_at desc);

create index if not exists idx_agent_webhook_deliveries_retry
  on public.agent_webhook_deliveries (next_retry_at)
  where status = 'pending';

create index if not exists idx_agent_webhook_deliveries_order_event
  on public.agent_webhook_deliveries (application_id, order_no, event_type);

alter table public.agent_api_credentials enable row level security;
alter table public.agent_webhook_deliveries enable row level security;

revoke all on public.agent_api_credentials from public, anon, authenticated;
revoke all on public.agent_webhook_deliveries from public, anon, authenticated;
grant all on public.agent_api_credentials to service_role;
grant all on public.agent_webhook_deliveries to service_role;

commit;
