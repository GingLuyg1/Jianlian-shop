-- Forward-only migration: add per-agent supply discount rate & optional per-category overrides on agent_applications.
-- Safe defaults keep all existing approved merchants at 1.0000 (100%, no discount) until explicitly configured by super_admin.

begin;

set local lock_timeout = '5s';
set local statement_timeout = '30s';

alter table if exists public.agent_applications
  add column if not exists discount_rate numeric(5, 4) not null default 1.0000;

alter table if exists public.agent_applications
  add column if not exists category_discounts jsonb not null default '{}'::jsonb;

do $$
begin
  if to_regclass('public.agent_applications') is not null then
    if not exists (
      select 1
      from pg_constraint
      where conname = 'agent_applications_discount_rate_range_check'
        and conrelid = 'public.agent_applications'::regclass
    ) then
      alter table public.agent_applications
        add constraint agent_applications_discount_rate_range_check
        check (discount_rate >= 0.7000 and discount_rate <= 1.0000);
    end if;

    if not exists (
      select 1
      from pg_constraint
      where conname = 'agent_applications_category_discounts_object_check'
        and conrelid = 'public.agent_applications'::regclass
    ) then
      alter table public.agent_applications
        add constraint agent_applications_category_discounts_object_check
        check (jsonb_typeof(category_discounts) = 'object');
    end if;
  end if;
end
$$;

comment on column public.agent_applications.discount_rate is
  'Per-merchant supply discount multiplier (0.7000..1.0000, default 1.0000 = retail price). Enforced server-side with cost-floor protection.';

comment on column public.agent_applications.category_discounts is
  'Optional per-category slug discount overrides (JSON object mapping category slug -> multiplier 0.7000..1.0000).';

commit;
