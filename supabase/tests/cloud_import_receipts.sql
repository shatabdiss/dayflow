-- Disposable database only. Every fixture is rolled back.
begin;

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000000010', 'dayflow-receipt-owner@example.test'),
  ('00000000-0000-4000-8000-000000000020', 'dayflow-receipt-other@example.test');

do $$
declare
  first_owner constant uuid := '00000000-0000-4000-8000-000000000010';
  second_owner constant uuid := '00000000-0000-4000-8000-000000000020';
  payload constant text := '{"rows":{},"source":{"journal":"[{\"z\":1,\"a\":2}]","tracker":"{}"},"version":1}';
  first_receipt record;
  reattempt record;
begin
  select * into first_receipt from dayflow_import_private.record_receipt(first_owner, payload, '{"inserted":3}');
  perform set_config('dayflow_test.receipt_fingerprint', first_receipt.fingerprint, true);
  if first_receipt.fingerprint <> encode(sha256(convert_to(payload, 'UTF8')), 'hex') then
    raise exception 'The database did not hash the canonical payload bytes';
  end if;

  select * into reattempt from dayflow_import_private.record_receipt(first_owner, payload, '{"inserted":0}');
  if reattempt is distinct from first_receipt then raise exception 'A retry changed its receipt'; end if;
  if (select count(*) from dayflow_import_private.receipts where user_id = first_owner) <> 1 then
    raise exception 'A retry created a duplicate receipt';
  end if;

  perform dayflow_import_private.record_receipt(second_owner, payload, '{"inserted":9}');
  if (select source_records->>'journal' from dayflow_import_private.receipts where user_id = first_owner)
     <> '[{"z":1,"a":2}]' then
    raise exception 'Ordered journal source did not round-trip';
  end if;

  begin
    perform dayflow_import_private.record_receipt(first_owner, replace(payload, '"version":1', '"version":2'), '{"inserted":1}');
    insert into public.custom_activities (user_id, name) values (first_owner, 'Test transaction');
    raise check_violation using message = 'Simulated late failure';
  exception when check_violation then null;
  end;
  if exists (select from dayflow_import_private.receipts where user_id = first_owner and payload_version = 2)
     or exists (select from public.custom_activities where user_id = first_owner) then
    raise exception 'Failed transaction left a receipt or domain data';
  end if;
end
$$;

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000010', true);
do $$
declare
  receipt jsonb;
begin
  select to_jsonb(result) into receipt
  from public.dayflow_import_receipt(1, current_setting('dayflow_test.receipt_fingerprint')) as result;
  if receipt is null or receipt->'summary' <> '{"inserted":3}' or receipt ? 'source_records' or receipt ? 'user_id' then
    raise exception 'The owner received the wrong receipt or private fields';
  end if;

  begin
    perform dayflow_import_private.record_receipt(auth.uid(), '{"version":1}', '{}');
    raise exception 'The owner could invoke the trusted receipt writer';
  exception when insufficient_privilege then null;
  end;

  begin
    select count(*) into strict receipt from dayflow_import_private.receipts;
    raise exception 'The owner could read the private table directly';
  exception when insufficient_privilege then null;
  end;

  begin
    insert into dayflow_import_private.receipts (user_id, payload_version, fingerprint, summary, source_records)
    values (auth.uid(), 1, repeat('a', 64), '{}', '{}');
    raise exception 'The owner could forge a receipt';
  exception when insufficient_privilege then null;
  end;

  begin
    update dayflow_import_private.receipts set summary = '{}';
    raise exception 'The owner could modify a receipt';
  exception when insufficient_privilege then null;
  end;

  begin
    delete from dayflow_import_private.receipts;
    raise exception 'The owner could delete a receipt';
  exception when insufficient_privilege then null;
  end;
end
$$;

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000020', true);
do $$
begin
  if (select summary from public.dayflow_import_receipt(1, current_setting('dayflow_test.receipt_fingerprint')))
      is distinct from '{"inserted":9}'::jsonb then
    raise exception 'The other account saw the wrong receipt for the same fingerprint';
  end if;
end
$$;

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000099', true);
do $$
begin
  if exists (select from public.dayflow_import_receipt(1, current_setting('dayflow_test.receipt_fingerprint'))) then
    raise exception 'A foreign account could see an existing receipt';
  end if;
end
$$;

set local role anon;
select set_config('request.jwt.claim.sub', '', true);
do $$
begin
  begin
    perform public.dayflow_import_receipt(1, current_setting('dayflow_test.receipt_fingerprint'));
    raise exception 'Anonymous requests could read receipts';
  exception when insufficient_privilege then null;
  end;
end
$$;

rollback;
