-- ============================================================================
-- 5SIM Temporary Phone Number System (临时号码 / 5SIM 短信接码)
-- Forward-only, transactional migration with fail-closed preflight & postcheck.
-- Manual execution required (do NOT auto-run or use `supabase db push`).
--
-- Security & financial invariants:
-- 1. `temp_phone_activations` has strict RLS: authenticated users can ONLY read
--    their own activations (`user_id = auth.uid()`); admins can read all.
--    Clients can NEVER directly insert/update/delete rows.
-- 2. All writes, upstream 5sim purchases, SMS polling updates, and balance
--    refunds run exclusively via trusted server-side `service_role` routes.
-- 3. `unique (order_id)` guarantees 1 temp-phone order = at most 1 upstream
--    number purchase (idempotent against retries/duplicate callbacks).
-- 4. `unique (provider, upstream_order_id)` prevents cross-order hijacking.
-- ============================================================================

begin;

set local lock_timeout = '5s';
set local statement_timeout = '30s';

-- 0. Fail-Closed Preflight
do $$
begin
  if to_regclass('public.orders') is null
     or to_regclass('public.order_items') is null
     or to_regclass('public.products') is null then
    raise exception 'FIVESIM_PREFLIGHT_CORE_TABLES_MISSING';
  end if;
end;
$$;

-- 1. Core Table: public.temp_phone_activations
create table if not exists public.temp_phone_activations (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  order_item_id uuid references public.order_items(id) on delete set null,
  order_no text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null default 'fivesim',
  upstream_order_id text not null,
  phone text not null,
  country text not null,
  country_label text not null default '',
  operator text not null default 'any',
  product_code text not null,
  product_label text not null default '',
  status text not null default 'pending',
  upstream_status text not null default 'PENDING',
  upstream_cost_usd numeric(12, 4) not null default 0,
  exchange_rate numeric(10, 4) not null default 7.2000,
  sell_price_cny numeric(12, 2) not null default 0,
  sms_messages jsonb not null default '[]'::jsonb,
  latest_code text,
  received_at timestamptz,
  expires_at timestamptz,
  refunded boolean not null default false,
  refund_reason text,
  refunded_at timestamptz,
  refund_transaction_no text,
  last_polled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint temp_phone_activations_order_unique unique (order_id),
  constraint temp_phone_activations_provider_upstream_unique unique (provider, upstream_order_id),
  constraint temp_phone_activations_status_check check (
    status in ('pending', 'received', 'finished', 'canceled', 'timeout', 'banned')
  ),
  constraint temp_phone_activations_sms_is_array check (jsonb_typeof(sms_messages) = 'array'),
  constraint temp_phone_activations_cost_non_negative check (upstream_cost_usd >= 0 and sell_price_cny >= 0)
);

create index if not exists idx_temp_phone_activations_user_created
  on public.temp_phone_activations (user_id, created_at desc);

create index if not exists idx_temp_phone_activations_order_no
  on public.temp_phone_activations (order_no);

create index if not exists idx_temp_phone_activations_pending_expires
  on public.temp_phone_activations (status, expires_at)
  where status = 'pending';

-- Updated_at trigger helper
create or replace function public.set_temp_phone_updated_at()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_temp_phone_activations_updated_at on public.temp_phone_activations;
create trigger trg_temp_phone_activations_updated_at
  before update on public.temp_phone_activations
  for each row execute function public.set_temp_phone_updated_at();

-- 2. RLS & Least-Privilege Grants
alter table public.temp_phone_activations enable row level security;

drop policy if exists "Users can read own temp phone activations" on public.temp_phone_activations;
create policy "Users can read own temp phone activations"
  on public.temp_phone_activations for select
  to authenticated
  using (user_id = auth.uid());

drop policy if exists "Admins can read all temp phone activations" on public.temp_phone_activations;
create policy "Admins can read all temp phone activations"
  on public.temp_phone_activations for select
  to authenticated
  using (public.is_admin(auth.uid()));

revoke all on table public.temp_phone_activations from public, anon, authenticated;
grant select on table public.temp_phone_activations to authenticated;
grant all on table public.temp_phone_activations to service_role;

-- 3. Postcheck
do $$
begin
  if to_regclass('public.temp_phone_activations') is null then
    raise exception 'FIVESIM_POSTCHECK_TABLE_MISSING';
  end if;
end;
$$;

commit;
