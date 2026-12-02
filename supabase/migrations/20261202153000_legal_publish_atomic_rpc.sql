-- Atomic transactional legal document publisher (service_role only).
-- Guarantees archiving the prior published version and publishing the draft
-- happen in a single serialized transaction so checkout never sees a missing policy.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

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
    raise exception 'LEGAL_PUBLISH_SERVICE_ROLE_REQUIRED';
  end if;

  if p_document_id is null then
    raise exception 'LEGAL_DOCUMENT_ID_REQUIRED';
  end if;

  if v_reason = '' or char_length(v_reason) > 500 then
    raise exception 'LEGAL_PUBLISH_REASON_INVALID';
  end if;

  select *
    into v_doc
  from public.legal_documents
  where id = p_document_id
  for update;

  if not found then
    raise exception 'LEGAL_DOCUMENT_NOT_FOUND';
  end if;

  if v_doc.status <> 'draft' then
    raise exception 'LEGAL_DOCUMENT_NOT_DRAFT';
  end if;

  -- Serialize concurrent publishes for the same legal document_type.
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
    raise exception 'LEGAL_PUBLISH_CONFLICT';
  end if;

  return to_jsonb(v_published);
end;
$fn$;

revoke all on function public.publish_legal_document_atomic(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.publish_legal_document_atomic(uuid, uuid, text) to service_role;

commit;
