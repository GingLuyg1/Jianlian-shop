-- Batch 12B: White-label Telegram API code proxy mapping table.
-- Strict transactional DDL, fail-closed preflight, deny-all RLS, service_role only.

begin;

set local lock_timeout = '5s';
set local statement_timeout = '30s';

do $$
begin
  if to_regclass('public.orders') is null then
    raise exception 'PREFLIGHT_FAILED: public.orders does not exist';
  end if;
  if to_regclass('public.order_deliveries') is null then
    raise exception 'PREFLIGHT_FAILED: public.order_deliveries does not exist';
  end if;
end
$$;

create table if not exists public.delivery_link_proxies (
  id uuid primary key default gen_random_uuid(),
  token text not null unique,
  order_id uuid not null references public.orders(id) on delete cascade,
  order_delivery_id uuid not null references public.order_deliveries(id) on delete cascade,
  provider_host text not null,
  upstream_url_ciphertext text not null,
  upstream_url_sha256 text not null,
  phone_hint text,
  status text not null default 'active' check (status in ('active', 'revoked')),
  last_code text,
  last_two_fa text,
  last_fetched_at timestamptz,
  fetch_count integer not null default 0 check (fetch_count >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint delivery_link_proxies_delivery_url_uniq unique (order_delivery_id, upstream_url_sha256)
);

create index if not exists idx_delivery_link_proxies_order_id
  on public.delivery_link_proxies (order_id);

create index if not exists idx_delivery_link_proxies_delivery_id
  on public.delivery_link_proxies (order_delivery_id);

alter table public.delivery_link_proxies enable row level security;
alter table public.delivery_link_proxies force row level security;

revoke all on table public.delivery_link_proxies from public, anon, authenticated;
grant select, insert, update, delete on table public.delivery_link_proxies to service_role;

do $$
declare
  v_rls boolean;
  v_force_rls boolean;
  v_anon_sel boolean;
  v_auth_sel boolean;
  v_sr_sel boolean;
  v_sr_ins boolean;
  v_sr_upd boolean;
  v_sr_del boolean;
begin
  select c.relrowsecurity, c.relforcerowsecurity into v_rls, v_force_rls
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relname = 'delivery_link_proxies';

  if coalesce(v_rls, false) is not true or coalesce(v_force_rls, false) is not true then
    raise exception 'POSTCHECK_FAILED: RLS or FORCE RLS not enabled on delivery_link_proxies';
  end if;

  v_anon_sel := has_table_privilege('anon', 'public.delivery_link_proxies', 'select');
  v_auth_sel := has_table_privilege('authenticated', 'public.delivery_link_proxies', 'select');
  v_sr_sel := has_table_privilege('service_role', 'public.delivery_link_proxies', 'select');
  v_sr_ins := has_table_privilege('service_role', 'public.delivery_link_proxies', 'insert');
  v_sr_upd := has_table_privilege('service_role', 'public.delivery_link_proxies', 'update');
  v_sr_del := has_table_privilege('service_role', 'public.delivery_link_proxies', 'delete');

  if v_anon_sel or v_auth_sel then
    raise exception 'POSTCHECK_FAILED: anon or authenticated must not access delivery_link_proxies';
  end if;

  if not (v_sr_sel and v_sr_ins and v_sr_upd and v_sr_del) then
    raise exception 'POSTCHECK_FAILED: service_role missing required privileges on delivery_link_proxies';
  end if;
end
$$;

commit;
