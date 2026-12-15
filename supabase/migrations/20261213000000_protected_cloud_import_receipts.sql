begin;

create schema dayflow_import_private;
revoke all on schema dayflow_import_private from public, anon, authenticated, service_role;

create table dayflow_import_private.receipts (
  user_id uuid not null references auth.users(id) on delete cascade,
  payload_version integer not null check (payload_version > 0),
  fingerprint text not null check (fingerprint ~ '^[0-9a-f]{64}$'),
  completed_at timestamptz not null default now(),
  summary jsonb not null check (jsonb_typeof(summary) = 'object'),
  -- Original model records in JSON strings retain field order and optional values.
  source_records jsonb not null check (jsonb_typeof(source_records) = 'object'),
  primary key (user_id, payload_version, fingerprint)
);

revoke all on dayflow_import_private.receipts from public, anon, authenticated, service_role;
alter table dayflow_import_private.receipts enable row level security;

-- For a future trusted import transaction. This helper alone writes no domain rows.
-- Do not grant it to browser roles or expose this schema through the Data API.
create function dayflow_import_private.record_receipt(
  p_user_id uuid, p_canonical_payload text, p_summary jsonb
) returns table (payload_version integer, fingerprint text, completed_at timestamptz, summary jsonb)
language plpgsql security invoker set search_path = ''
as $$
declare
  payload jsonb := p_canonical_payload::jsonb;
  version_number integer := (payload->>'version')::integer;
  payload_hash text := encode(sha256(convert_to(p_canonical_payload, 'UTF8')), 'hex');
begin
  if jsonb_typeof(payload->'rows') is distinct from 'object' or
     jsonb_typeof(payload->'source'->'tracker') is distinct from 'string' or
     jsonb_typeof(payload->'source'->'journal') is distinct from 'string' then
    raise exception 'Invalid migration envelope' using errcode = '22023';
  end if;

  insert into dayflow_import_private.receipts as receipt (user_id, payload_version, fingerprint, summary, source_records)
  values (p_user_id, version_number, payload_hash, p_summary, payload->'source')
  on conflict on constraint receipts_pkey do nothing;

  return query
    select receipt.payload_version, receipt.fingerprint, receipt.completed_at, receipt.summary
    from dayflow_import_private.receipts as receipt
    where receipt.user_id = p_user_id and receipt.payload_version = version_number and receipt.fingerprint = payload_hash;
end;
$$;

revoke all on function dayflow_import_private.record_receipt(uuid, text, jsonb) from public, anon, authenticated, service_role;

-- Expose only owner-scoped receipt metadata, never the preserved source records.
create function public.dayflow_import_receipt(p_payload_version integer, p_fingerprint text)
returns table (payload_version integer, fingerprint text, completed_at timestamptz, summary jsonb)
language sql stable security definer set search_path = ''
as $$
  select receipt.payload_version, receipt.fingerprint, receipt.completed_at, receipt.summary
  from dayflow_import_private.receipts as receipt
  where receipt.user_id = (select auth.uid())
    and receipt.payload_version = p_payload_version
    and receipt.fingerprint = p_fingerprint
$$;

revoke all on function public.dayflow_import_receipt(integer, text) from public, anon, authenticated, service_role;
grant execute on function public.dayflow_import_receipt(integer, text) to authenticated;

commit;
