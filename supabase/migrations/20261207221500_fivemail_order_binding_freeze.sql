-- Enable 5mail ('fivemail') API OTP supplier-bound SKU order binding freeze
-- in public.create_order_with_item and SKU stock restoration on cancel/expiry
-- in public.release_order_inventory.
--
-- Safety guarantees:
-- - Forward-only, transactional, idempotent body-only extension.
-- - Preserves exact function signatures, SECURITY DEFINER, search_path, and ACLs.
-- - Never touches historical orders, balances, payment states, or BEP20 objects.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $fivemail_order_binding$
declare
  v_create_oid oid := to_regprocedure('public.create_order_with_item(uuid,integer,text,text,text,text,jsonb,uuid,text,text)');
  v_create_orig text;
  v_create_patched text;
  v_create_acl aclitem[];
  v_create_secdef boolean;
  v_after_acl aclitem[];
  v_after_secdef boolean;

  v_release_oid oid := to_regprocedure('public.release_order_inventory(uuid)');
  v_release_orig text;
  v_release_patched text;
  v_release_acl aclitem[];
  v_release_secdef boolean;
begin
  -- 1. Extend public.create_order_with_item to recognize 'fivemail' alongside xingxuan/didipifa
  if v_create_oid is null then
    raise exception 'FIVEMAIL_CREATE_ORDER_WITH_ITEM_NOT_FOUND';
  end if;

  select replace(pg_get_functiondef(v_create_oid), E'\r\n', E'\n'), proacl, prosecdef
    into v_create_orig, v_create_acl, v_create_secdef
  from pg_proc
  where oid = v_create_oid;

  if position('''fivemail''' in v_create_orig) = 0 then
    v_create_patched := v_create_orig;

    if position('v_kj_metadata->>''supplier'' in (''xingxuan'', ''didipifa'')' in v_create_patched) = 0 then
      raise exception 'FIVEMAIL_CREATE_ORDER_ANCHOR_1_MISSING';
    end if;
    v_create_patched := replace(
      v_create_patched,
      'v_kj_metadata->>''supplier'' in (''xingxuan'', ''didipifa'')',
      'v_kj_metadata->>''supplier'' in (''xingxuan'', ''didipifa'', ''fivemail'')'
    );

    if position('not in (''kuajingzy'',''daju'',''bitrefill'',''xingxuan'',''didipifa'')' in v_create_patched) > 0 then
      v_create_patched := replace(
        v_create_patched,
        'not in (''kuajingzy'',''daju'',''bitrefill'',''xingxuan'',''didipifa'')',
        'not in (''kuajingzy'',''daju'',''bitrefill'',''xingxuan'',''didipifa'',''fivemail'')'
      );
    end if;

    execute v_create_patched;

    select proacl, prosecdef
      into v_after_acl, v_after_secdef
    from pg_proc
    where oid = v_create_oid;

    if v_after_acl is distinct from v_create_acl or v_after_secdef is distinct from v_create_secdef then
      raise exception 'FIVEMAIL_CREATE_ORDER_ACL_OR_SECDEF_DRIFT';
    end if;
  end if;

  -- 2. Extend public.release_order_inventory to restore SKU stock on cancel/expiry for 'fivemail'
  if v_release_oid is not null then
    select replace(pg_get_functiondef(v_release_oid), E'\r\n', E'\n'), proacl, prosecdef
      into v_release_orig, v_release_acl, v_release_secdef
    from pg_proc
    where oid = v_release_oid;

    if position('''fivemail''' in v_release_orig) = 0
       and position('in (''xingxuan'', ''didipifa'', ''bitrefill'')' in v_release_orig) > 0 then
      v_release_patched := replace(
        v_release_orig,
        'in (''xingxuan'', ''didipifa'', ''bitrefill'')',
        'in (''xingxuan'', ''didipifa'', ''bitrefill'', ''fivemail'')'
      );

      execute v_release_patched;

      select proacl, prosecdef
        into v_after_acl, v_after_secdef
      from pg_proc
      where oid = v_release_oid;

      if v_after_acl is distinct from v_release_acl or v_after_secdef is distinct from v_release_secdef then
        raise exception 'FIVEMAIL_RELEASE_INVENTORY_ACL_OR_SECDEF_DRIFT';
      end if;
    end if;
  end if;
end
$fivemail_order_binding$;

commit;
