-- Forward-only migration: 5mail.io API OTP service catalog & proxied mailbox registry
-- Security boundary:
--   - `api_otp_mailboxes.upstream_uid` and `upstream_url` NEVER leave the server (RLS denies direct client reads).
--   - Public proxy `/api/otp/[token]` resolves `public_token` via service_role only.
--   - `fivemail_services` public SELECT exposes catalog metadata/prices; writes require service_role.

begin;

set local lock_timeout = '10s';
set local statement_timeout = '30s';

create table if not exists public.fivemail_services (
  code text primary key,
  name text not null,
  category text not null default 'cloud',
  badge text not null default 'Gmail API',
  description text not null default '',
  abbr text not null default 'GM',
  color text not null default '#df7334',
  aliases text[] not null default '{}',
  upstream_price_usd numeric(12,6) not null default 0.045000,
  markup_usd numeric(12,6) not null default 0.010000,
  sell_price_usd numeric(12,6) not null default 0.055000,
  exchange_rate numeric(12,4) not null default 6.8000,
  sell_price_cny numeric(12,2) not null default 0.38,
  stock integer not null default 999,
  is_hot boolean not null default false,
  enabled boolean not null default true,
  sort_order integer not null default 100,
  product_id uuid references public.products(id) on delete set null,
  sku_id uuid references public.product_skus(id) on delete set null,
  synced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_fivemail_services_enabled_sort
  on public.fivemail_services (enabled, sort_order, code);

alter table public.fivemail_services enable row level security;

drop policy if exists "fivemail_services_public_read" on public.fivemail_services;
create policy "fivemail_services_public_read"
  on public.fivemail_services
  for select
  to anon, authenticated
  using (enabled = true);

revoke all on table public.fivemail_services from public, anon, authenticated;
grant select on table public.fivemail_services to anon, authenticated;
grant all on table public.fivemail_services to service_role;

create table if not exists public.api_otp_mailboxes (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  order_item_id uuid,
  order_no text not null,
  user_id uuid not null,
  service_code text not null,
  service_name text not null,
  seq_no integer not null default 1,
  upstream_uid text not null,
  upstream_url text,
  email text not null,
  public_token text not null unique,
  separator text not null default '----',
  otp_code text,
  otp_status text not null default 'waiting' check (otp_status in ('waiting', 'done', 'expired', 'error')),
  last_error text,
  fetch_count integer not null default 0,
  last_fetched_at timestamptz,
  received_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (order_id, seq_no)
);

create index if not exists idx_api_otp_mailboxes_user_created
  on public.api_otp_mailboxes (user_id, created_at desc);
create index if not exists idx_api_otp_mailboxes_order_seq
  on public.api_otp_mailboxes (order_id, seq_no);
create index if not exists idx_api_otp_mailboxes_order_no
  on public.api_otp_mailboxes (order_no);
create index if not exists idx_api_otp_mailboxes_email
  on public.api_otp_mailboxes (email);

alter table public.api_otp_mailboxes enable row level security;

-- Strict fail-closed RLS: clients NEVER read upstream_uid/upstream_url directly;
-- all buyer reads go through authenticated server APIs with ownership checks.
revoke all on table public.api_otp_mailboxes from public, anon, authenticated;
grant all on table public.api_otp_mailboxes to service_role;

commit;
