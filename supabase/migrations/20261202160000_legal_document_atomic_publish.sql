-- DO NOT EXECUTE WITHOUT SEPARATE PRODUCTION AUTHORIZATION
-- Atomically publishes one legal document version while preserving the previous published version on failure.

create unique index if not exists legal_documents_current_published_idx
  on public.legal_documents (document_type)
  where status = 'published';

create or replace function public.publish_legal_document_atomic(
  p_document_id uuid,
  p_admin_id uuid,
  p_reason text
)
returns setof public.legal_documents
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  v_document_type text;
  v_target public.legal_documents;
begin
  if auth.role() <> 'service_role' then
    raise exception 'LEGAL_DOCUMENT_SERVICE_ROLE_REQUIRED' using errcode = '42501';
  end if;

  if p_admin_id is null or not public.is_super_admin(p_admin_id) then
    raise exception 'LEGAL_DOCUMENT_SUPER_ADMIN_REQUIRED' using errcode = '42501';
  end if;

  if p_document_id is null then
    raise exception 'LEGAL_DOCUMENT_NOT_FOUND' using errcode = 'P0002';
  end if;

  if nullif(btrim(coalesce(p_reason, '')), '') is null then
    raise exception 'LEGAL_DOCUMENT_PUBLISH_REASON_REQUIRED' using errcode = '22023';
  end if;

  select document_type
    into v_document_type
  from public.legal_documents
  where id = p_document_id;

  if v_document_type is null then
    raise exception 'LEGAL_DOCUMENT_NOT_FOUND' using errcode = 'P0002';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('legal_document:' || v_document_type, 0));

  perform 1
  from public.legal_documents
  where document_type = v_document_type
  order by id
  for update;

  select *
    into v_target
  from public.legal_documents
  where id = p_document_id;

  if v_target.id is null then
    raise exception 'LEGAL_DOCUMENT_NOT_FOUND' using errcode = 'P0002';
  end if;

  if v_target.status <> 'draft' then
    raise exception 'LEGAL_DOCUMENT_NOT_DRAFT' using errcode = '22023';
  end if;

  if nullif(btrim(v_target.version), '') is null
     or nullif(btrim(v_target.title), '') is null
     or nullif(btrim(v_target.content), '') is null
     or nullif(btrim(v_target.content_hash), '') is null then
    raise exception 'LEGAL_DOCUMENT_REQUIRED_FIELDS_MISSING' using errcode = '22023';
  end if;

  update public.legal_documents
     set status = 'archived',
         updated_at = now()
   where document_type = v_document_type
     and status = 'published'
     and id <> p_document_id;

  update public.legal_documents
     set status = 'published',
         published_at = now(),
         published_by = p_admin_id,
         publish_reason = btrim(p_reason),
         effective_at = coalesce(effective_at, now()),
         updated_at = now()
   where id = p_document_id
     and status = 'draft'
   returning * into v_target;

  if v_target.id is null or v_target.status <> 'published' then
    raise exception 'LEGAL_DOCUMENT_PUBLISH_FAILED';
  end if;

  return next v_target;
  return;
end;
$$;

revoke all on function public.publish_legal_document_atomic(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.publish_legal_document_atomic(uuid, uuid, text) to service_role;
