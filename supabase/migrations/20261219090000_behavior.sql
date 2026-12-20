begin;
create table public.behavior_events(
 id bigint generated always as identity primary key,
 happened_at timestamptz not null default clock_timestamp(),
 visitor_key text not null check(visitor_key ~ '^anon:[0-9a-f]{64}$'),
 session_key text not null check(session_key ~ '^[0-9a-f]{64}$'),
 kind text not null check(kind in ('show','click','detail','sku','buy','search','empty','payment_error','order')),
 product_id uuid, sku_id uuid, order_id uuid unique,
 check ((kind='order')=(order_id is not null)),
 check ((kind in ('search','empty'))=(product_id is null))
);
create index behavior_time_idx on public.behavior_events(happened_at);
create index behavior_session_idx on public.behavior_events(session_key,happened_at);
alter table public.behavior_events enable row level security;
revoke all on public.behavior_events from public,anon,authenticated;
grant select,insert,delete on public.behavior_events to service_role;
grant usage on sequence public.behavior_events_id_seq to service_role;

-- Never attach a trigger to a transaction or payment table.
create function public.validate_behavior() returns trigger language plpgsql set search_path='' as $$
begin
 if new.kind='order' then
   select o.created_at,i.product_id,i.sku_id into new.happened_at,new.product_id,new.sku_id
   from public.orders o join public.order_items i on i.order_id=o.id
   where o.id=new.order_id and o.created_at between now()-interval '5 minutes' and clock_timestamp()
     and i.product_id=new.product_id limit 1;
   if not found then return null; end if;
 elsif new.product_id is not null and not exists(
   select 1 from public.products p where p.id=new.product_id and p.status in ('active','sold_out')
 ) then return null;
 end if;
 if new.sku_id is not null and not exists(
   select 1 from public.product_skus s where s.id=new.sku_id and s.product_id=new.product_id
 ) then return null; end if;
 return new;
end $$;
revoke all on function public.validate_behavior() from public,anon,authenticated;
create trigger validate_behavior before insert on public.behavior_events for each row execute function public.validate_behavior();

create function public.behavior_window(lo timestamptz, hi timestamptz) returns jsonb
language sql stable security invoker set search_path='' set statement_timeout='8s' as $$
 select jsonb_agg(r) from (
 select visit_date t, visitor_key v, session_key s, 'page' k,
 split_part(page_path,'?',1) path,referrer_path ref,metadata->>'device' device,
 null::uuid product,null::text title,null::text category,null::text sku,null::uuid sku_id,
 null::bigint link,null::timestamptz paid,null::numeric amount,null::text currency,null::timestamptz failed
 from public.page_visit_events where visit_date>=lo and visit_date<hi
 union all
 select e.happened_at,e.visitor_key,e.session_key,e.kind,null,null,null,
 e.product_id,p.name,c.name,coalesce(sk.sku_code,sk.id::text),e.sku_id,e.id,
 case when o.payment_status in ('paid','partially_refunded','refunded') then o.paid_at end,
 o.total_amount,o.currency,case when o.payment_status='failed' then o.updated_at end
 from public.behavior_events e
 left join public.products p on p.id=e.product_id
 left join public.categories c on c.id=p.category_id
 left join public.product_skus sk on sk.id=e.sku_id
 left join public.orders o on o.id=e.order_id
 where e.happened_at>=lo and e.happened_at<hi
 limit 30001
 ) r where hi>lo and hi-lo<=interval '31 days'
$$;
revoke all on function public.behavior_window(timestamptz,timestamptz) from public,anon,authenticated;
grant execute on function public.behavior_window(timestamptz,timestamptz) to service_role;

create function public.prune_behavior() returns void language sql set search_path='' as $$
 delete from public.behavior_events where happened_at<now()-interval '90 days';
 delete from public.page_visit_events where visit_date<now()-interval '90 days' and metadata->>'version'='3';
$$;
revoke all on function public.prune_behavior() from public,anon,authenticated;
do $$ begin
 if exists(select from pg_extension where extname='pg_cron') then
 perform cron.schedule('prune-behavior','17 3 * * *','select public.prune_behavior()');
 end if;
end $$;
commit;
