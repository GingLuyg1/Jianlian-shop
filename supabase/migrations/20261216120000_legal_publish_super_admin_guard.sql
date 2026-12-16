-- DO NOT EXECUTE WITHOUT SEPARATE PRODUCTION AUTHORIZATION
-- Follow-up hardening for public.publish_legal_document_atomic(uuid, uuid, text).
-- Replaces only the function body to enforce public.is_super_admin(p_published_by)
-- in addition to service_role; zero business or legal document rows are modified.

begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

do $$
begin
  if to_regprocedure('public.is_super_admin(uuid)') is null then
    raise exception 'public.is_super_admin(uuid) is required before legal publisher hardening';
  end if;
end;
$$;

create or replace function public.publish_legal_document_atomic(
  p_document_id uuid,
  p_published_by uuid,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $fn$
declare
  v_doc public.legal_documents;
  v_published public.legal_documents;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_now timestamptz := now();
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'LEGAL_PUBLISH_SERVICE_ROLE_REQUIRED' using errcode = '42501';
  end if;

  if p_published_by is null or not public.is_super_admin(p_published_by) then
    raise exception 'LEGAL_PUBLISH_SUPER_ADMIN_REQUIRED' using errcode = '42501';
  end if;

  if p_document_id is null then
    raise exception 'LEGAL_DOCUMENT_ID_REQUIRED' using errcode = '22023';
  end if;

  if v_reason = '' or char_length(v_reason) > 500 then
    raise exception 'LEGAL_PUBLISH_REASON_INVALID' using errcode = '22023';
  end if;

  select *
    into v_doc
  from public.legal_documents
  where id = p_document_id
  for update;

  if not found then
    raise exception 'LEGAL_DOCUMENT_NOT_FOUND' using errcode = 'P0002';
  end if;

  if v_doc.status <> 'draft' then
    raise exception 'LEGAL_DOCUMENT_NOT_DRAFT' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('legal_publish:' || v_doc.document_type, 0));

  update public.legal_documents
     set status = 'archived',
         updated_at = v_now
   where document_type = v_doc.document_type
     and status = 'published';

  update public.legal_documents
     set status = 'published',
         published_at = v_now,
         published_by = p_published_by,
         publish_reason = v_reason,
         effective_at = coalesce(v_doc.effective_at, v_now),
         updated_at = v_now
   where id = p_document_id
     and status = 'draft'
   returning * into v_published;

  if not found then
    raise exception 'LEGAL_PUBLISH_CONFLICT' using errcode = '40001';
  end if;

  return to_jsonb(v_published);
end;
$fn$;

revoke all on function public.publish_legal_document_atomic(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.publish_legal_document_atomic(uuid, uuid, text) to service_role;

commit;
