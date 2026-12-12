-- Single-use CK codes can arrive via either manual or automatic fulfillment.
-- No changes to existing deliveries. Do not include secrets in errors or logs.
create or replace function public.guard_single_use_ck_delivery()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_code text;
  v_manual boolean;
  v_seen text[] := '{}';
begin
  if new.content !~* '\mCK-[A-Z0-9]{8}\M' then
    return new;
  end if;
  select delivery_type = 'manual_delivery' into strict v_manual
  from public.order_deliveries where id = new.delivery_id;

  -- Consistent lock order for concurrent multi-code deliveries.
  for v_code in
    select upper(parts[1]) from regexp_matches(new.content, '\m(CK-[A-Z0-9]{8})\M', 'gi') as parts order by 1
  loop
    perform pg_advisory_xact_lock(hashtextextended(v_code, 127));
    if v_code = any(v_seen) or exists (
      select 1 from public.digital_delivery_secrets s
      where s.delivery_id <> new.delivery_id
        and s.content ~* ('\m' || v_code || '\M')
    ) then
      raise exception using errcode = '23505', message = '该卡密已交付或在本次提交中重复，请更换卡密。';
    end if;
    if v_manual and exists (
      select 1 from public.digital_inventory i
      where i.content ~* ('\m' || v_code || '\M')
    ) then
      raise exception using errcode = '23505', message = '该卡密已有库存记录，请通过库存流程发货。';
    end if;
    v_seen := array_append(v_seen, v_code);
  end loop;
  return new;
end;
$$;
revoke all on function public.guard_single_use_ck_delivery() from public, anon, authenticated;
drop trigger if exists guard_single_use_ck_delivery on public.digital_delivery_secrets;
create trigger guard_single_use_ck_delivery before insert or update of content
on public.digital_delivery_secrets for each row execute function public.guard_single_use_ck_delivery();
