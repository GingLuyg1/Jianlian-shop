-- Keep the existing checkout and supplier rules. A product with no SKU leaves
-- v_sku empty, so give it a known row shape before any SQL expression uses it.
begin;

set local lock_timeout = '5s';
set local statement_timeout = '30s';

do $migration$
declare
  v_target regprocedure := to_regprocedure(
    'public._create_order_with_item_core(uuid,integer,text,text,text,text,jsonb,uuid,text,text)'
  );
  v_old_declaration constant text := E'\n  v_sku record;';
  v_new_declaration constant text := E'\n  v_sku public.product_skus%ROWTYPE;';
  v_definition text;
  v_expected text;
  v_owner oid;
  v_acl aclitem[];
begin
  if v_target is null or to_regclass('public.product_skus') is null then
    raise exception 'ORDER_CORE_SKU_HOTFIX_TARGET_MISSING';
  end if;

  select pg_get_functiondef(p.oid), p.proowner, p.proacl
    into strict v_definition, v_owner, v_acl
    from pg_proc p
   where p.oid = v_target;

  -- The typed destination must keep receiving the entire product_skus row.
  if v_definition !~* 'select[[:space:]]+s\.\*[[:space:]]+into[[:space:]]+v_sku[[:space:]]+from[[:space:]]+public\.product_skus[[:space:]]+as[[:space:]]+s' then
    raise exception 'ORDER_CORE_SKU_HOTFIX_UNEXPECTED_SELECT';
  end if;

  if strpos(v_definition, v_new_declaration) > 0
     and strpos(v_definition, v_old_declaration) = 0 then
    return;
  end if;

  v_expected := replace(v_definition, v_old_declaration, v_new_declaration);
  if strpos(v_definition, v_new_declaration) > 0
     or length(v_definition) - length(replace(v_definition, v_old_declaration, '')) <> length(v_old_declaration) then
    raise exception 'ORDER_CORE_SKU_HOTFIX_UNEXPECTED_DECLARATION';
  end if;

  execute v_expected;

  if not exists (
    select 1
      from pg_proc p
     where p.oid = v_target
       and p.proowner = v_owner
       and p.proacl is not distinct from v_acl
       and pg_get_functiondef(p.oid) = v_expected
  ) then
    raise exception 'ORDER_CORE_SKU_HOTFIX_POSTCHECK_FAILED';
  end if;
end;
$migration$;

commit;
