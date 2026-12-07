-- Allow 5mail ('fivemail') API OTP bridge product (which intentionally uses
-- category_id = null so it never pollutes standard storefront category listings)
-- to pass public.create_order_with_item category lookup with a canonical label.
--
-- Safety guarantees:
-- - Forward-only, transactional, idempotent body-only extension.
-- - Preserves exact function signature, SECURITY DEFINER, search_path, and ACLs.
-- - Keeps strict category enforcement unchanged for every non-fivemail product.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $fivemail_category_compat$
declare
  v_oid oid := to_regprocedure('public.create_order_with_item(uuid,integer,text,text,text,text,jsonb,uuid,text,text)');
  v_orig text;
  v_patched text;
  v_acl aclitem[];
  v_secdef boolean;
  v_after_acl aclitem[];
  v_after_secdef boolean;
  v_old text := $old$  if not found then
    raise exception 'Product category is unavailable';
  end if;$old$;
  v_new text := $new$  if not found then
    if v_ext_supplier_binding is not null
       and coalesce(v_ext_supplier_binding->>'supplier', '') = 'fivemail' then
      select null::uuid as id, 'API 接码专区'::text as name into v_category;
    else
      raise exception 'Product category is unavailable';
    end if;
  end if;$new$;
begin
  if v_oid is null then
    raise exception 'FIVEMAIL_CAT_CREATE_ORDER_NOT_FOUND';
  end if;

  select replace(pg_get_functiondef(v_oid), E'\r\n', E'\n'), proacl, prosecdef
    into v_orig, v_acl, v_secdef
  from pg_proc
  where oid = v_oid;

  -- Idempotent: already applied
  if position('API 接码专区' in v_orig) > 0 then
    return;
  end if;

  if position(v_old in v_orig) = 0 then
    raise exception 'FIVEMAIL_CAT_ANCHOR_MISSING';
  end if;

  v_patched := replace(v_orig, v_old, v_new);
  if v_patched = v_orig then
    raise exception 'FIVEMAIL_CAT_PATCH_NOOP';
  end if;

  execute v_patched;

  select proacl, prosecdef
    into v_after_acl, v_after_secdef
  from pg_proc
  where oid = v_oid;

  if v_after_acl is distinct from v_acl or v_after_secdef is distinct from v_secdef then
    raise exception 'FIVEMAIL_CAT_ACL_OR_SECDEF_DRIFT';
  end if;
end
$fivemail_category_compat$;

commit;
