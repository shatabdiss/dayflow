begin;

alter table dayflow_import_private.receipts
  add column expected_rows jsonb check (jsonb_typeof(expected_rows) = 'object');

-- Fixed, versioned import allowlist. Keep parent tables before their children.
create function dayflow_import_private.table_maps()
returns table (table_name text, key_columns text[], input_columns text[], logical_column text)
language sql immutable security invoker set search_path = ''
as $$
  values
    ('activity_sessions', array['session_key'],
      array['session_key', 'id', 'activity', 'category', 'description', 'started_at', 'ended_at', 'duration_seconds'], 'id'),
    ('custom_activities', array['id'],
      array['id', 'name', 'position'],  'name'),
    ('goal_categories', array['name_key'],
      array['name', 'position'], null::text),
    ('goals', array['id'],
      array['id', 'model_version', 'title', 'description', 'category', 'kind', 'recurrence', 'unit', 'custom_unit', 'target_value', 'method', 'activity', 'start_date', 'deadline', 'state', 'pauses', 'legacy_goal'], null::text),
    ('goal_manual_entries', array['goal_id', 'entry_date', 'unit'],
      array['goal_id', 'entry_date', 'unit', 'quantity'], null::text),
    ('goal_periods', array['goal_id', 'period_key'],
      array['goal_id', 'period_key', 'start_date', 'end_date', 'automatic', 'manual', 'target', 'unit', 'completed', 'session_credits'], null::text),
    ('notebook_categories', array['name_key'],
      array['name', 'position'], null::text),
    ('journal_entries', array['id'],
      array['id', 'kind', 'entry_date', 'content', 'mood', 'category', 'author', 'reflection', 'title', 'tags', 'favourite', 'created_at', 'updated_at', 'legacy_inspiration'], null::text),
    ('journal_drafts', array['id'],
      array['id', 'entry_id', 'base_revision', 'fields', 'updated_at'], null::text),
    ('planner_days', array['plan_date'],
      array['plan_date', 'intention', 'accomplished', 'unexpected', 'learned', 'grateful', 'improve'], null::text),
    ('planner_tasks', array['id'],
      array['id', 'plan_date', 'title', 'description', 'priority', 'start_time', 'end_time', 'status', 'position', 'top_priority_rank'], null::text),
    ('planner_habits', array['id'],
      array['id', 'title', 'start_date', 'end_date'], null::text),
    ('planner_habit_checks', array['habit_id', 'check_date'],
      array['habit_id', 'check_date', 'completed'], null::text)
$$;

create function dayflow_import_private.row_key(p_row jsonb, p_columns text[])
returns jsonb language sql immutable security invoker set search_path = ''
as $$
  select jsonb_object_agg(column_name, p_row->column_name) from unnest(p_columns) as column_name
$$;

revoke all on function dayflow_import_private.table_maps() from public, anon, authenticated, service_role;
revoke all on function dayflow_import_private.row_key(jsonb, text[]) from public, anon, authenticated, service_role;

create function public.dayflow_import_cloud(p_canonical_payload text, p_expected_account uuid)
returns table (payload_version integer, fingerprint text, completed_at timestamptz, summary jsonb)
language plpgsql security definer set search_path = '' set lock_timeout = '5s'
as $$
declare
  owner_id uuid := auth.uid();
  envelope jsonb;
  source_tracker jsonb;
  payload_hash text;
  mapping record;
  raw_row jsonb;
  desired jsonb;
  row_key jsonb;
  seen jsonb;
  staged jsonb;
  expected jsonb := '{}'::jsonb;
  table_expected jsonb;
  existing_row jsonb;
  candidates jsonb;
  alternate_count integer;
  local_count integer;
  record_count integer := 0;
  insert_columns text;
  inserted integer := 0;
  already_present integer := 0;
begin
  -- The caller's expected account is only a session-switch guard. Ownership comes from the JWT.
  if owner_id is null or owner_id is distinct from p_expected_account then
    raise exception 'The authenticated account does not match the import request' using errcode = '42501';
  end if;
  if p_canonical_payload is null or octet_length(p_canonical_payload) > 12582912 then
    raise exception 'Invalid import payload size' using errcode = '22023';
  end if;

  envelope := p_canonical_payload::jsonb;
  if jsonb_typeof(envelope) is distinct from 'object'
    or envelope - array['version','rows','source','deferred'] <> '{}'::jsonb
    or envelope->'version' is distinct from '1'::jsonb
    or jsonb_typeof(envelope->'rows') is distinct from 'object'
    or jsonb_typeof(envelope->'source') is distinct from 'object'
    or (envelope->'source') - array['tracker','journal'] <> '{}'::jsonb
    or jsonb_typeof(envelope->'source'->'tracker') is distinct from 'string'
    or jsonb_typeof(envelope->'source'->'journal') is distinct from 'string'
    or coalesce(envelope->'deferred' not in ('0'::jsonb, '1'::jsonb), true)
    or exists (select 1 from jsonb_object_keys(envelope->'rows') as supplied(name)
      where not exists (select 1 from dayflow_import_private.table_maps() as allowed where allowed.table_name = supplied.name))
  then
    raise exception 'Invalid versioned import envelope' using errcode = '22023';
  end if;

  source_tracker := (envelope->'source'->>'tracker')::jsonb;
  if jsonb_typeof(source_tracker) is distinct from 'object' or source_tracker ? 'session'
    or jsonb_typeof((envelope->'source'->>'journal')::jsonb) not in ('object', 'array')
    or (source_tracker ? 'goals' and jsonb_typeof(source_tracker->'goals') is distinct from 'array')
    or exists (
      select 1 from jsonb_array_elements(coalesce(source_tracker->'goals', '[]'::jsonb)) as source(goal)
      where source.goal->'version' is distinct from '2'::jsonb
    )
  then
    raise exception 'Unsupported legacy goals or active timer in the import source' using errcode = '22023';
  end if;

  payload_hash := encode(sha256(convert_to(p_canonical_payload, 'UTF8')), 'hex');
  perform pg_advisory_xact_lock(hashtextextended('dayflow-import:' || owner_id, 0));
  if exists (select 1 from dayflow_import_private.receipts as receipt
    where receipt.user_id = owner_id and receipt.payload_version = 1 and receipt.fingerprint = payload_hash) then
    if not exists (select 1 from dayflow_import_private.receipts as receipt where receipt.user_id = owner_id
      and receipt.payload_version = 1 and receipt.fingerprint = payload_hash and receipt.expected_rows is not null) then
      raise exception 'Existing receipt has no verification manifest' using errcode = '22023';
    end if;
    return query select * from public.dayflow_import_receipt(1, payload_hash);
    return;
  end if;

  -- Direct owner DML remains available through existing RLS. Briefly lock the
  -- affected tables so those writes cannot race the logical conflict checks.
  for mapping in select * from dayflow_import_private.table_maps() with ordinality order by ordinality loop
    if jsonb_typeof(envelope->'rows'->mapping.table_name) is distinct from 'array' then
      raise exception 'Missing or invalid import table %', mapping.table_name using errcode = '22023';
    end if;
    record_count := record_count + jsonb_array_length(envelope->'rows'->mapping.table_name);
  end loop;
  if record_count not between 1 and 1000 then
    raise exception 'An import must contain between 1 and 1000 records' using errcode = '22023';
  end if;
  for mapping in select * from dayflow_import_private.table_maps() with ordinality order by ordinality loop
    if jsonb_array_length(envelope->'rows'->mapping.table_name) > 0 then
      execute format('lock table public.%I in share row exclusive mode', mapping.table_name);
    end if;
  end loop;

  -- The manifest must include each hard parent, so verification covers that relationship
  -- even when an identical parent already exists in the account.
  if exists (select 1 from jsonb_array_elements((envelope->'rows'->'goal_manual_entries') ||
      (envelope->'rows'->'goal_periods')) as child(row_data)
    where not exists (select 1 from jsonb_array_elements(envelope->'rows'->'goals') as parent(row_data)
      where parent.row_data->'id' = child.row_data->'goal_id'))
    or exists (select 1 from jsonb_array_elements(envelope->'rows'->'planner_tasks') as child(row_data)
      where not exists (select 1 from jsonb_array_elements(envelope->'rows'->'planner_days') as parent(row_data)
        where parent.row_data->'plan_date' = child.row_data->'plan_date'))
    or exists (select 1 from jsonb_array_elements(envelope->'rows'->'planner_habit_checks') as child(row_data)
      where not exists (select 1 from jsonb_array_elements(envelope->'rows'->'planner_habits') as parent(row_data)
        where parent.row_data->'id' = child.row_data->'habit_id'))
  then
    raise exception 'An import relationship is missing its parent' using errcode = '22023';
  end if;

  for mapping in select * from dayflow_import_private.table_maps() with ordinality order by ordinality loop
    staged := '[]'::jsonb;
    seen := '{}'::jsonb;
    table_expected := '[]'::jsonb;
    for raw_row in select value from jsonb_array_elements(envelope->'rows'->mapping.table_name) loop
      if jsonb_typeof(raw_row) is distinct from 'object'
        or raw_row - mapping.input_columns <> '{}'::jsonb
        or not raw_row ?& mapping.input_columns
        or (mapping.table_name = 'goals' and raw_row->'legacy_goal' is distinct from 'null'::jsonb)
      then
        raise exception 'Unexpected or unsupported fields in %', mapping.table_name using errcode = '22023';
      end if;
      execute format('select to_jsonb(row_value) from jsonb_populate_record(null::public.%I, $1) as row_value', mapping.table_name)
        into desired using raw_row || jsonb_build_object('user_id', owner_id);
      if desired - array['user_id','name_key'] <> raw_row then
        raise exception 'Import values do not round-trip in %', mapping.table_name using errcode = '22023';
      end if;
      if mapping.table_name = 'notebook_categories' then
        desired := desired || jsonb_build_object('name_key', lower(btrim(regexp_replace(raw_row->>'name', '[[:space:]]+', ' ', 'g'))));
      elsif mapping.table_name = 'goal_categories' then
        desired := desired || jsonb_build_object('name_key', lower(public.dayflow_normalize_whitespace(raw_row->>'name')));
      end if;
      row_key := dayflow_import_private.row_key(desired, mapping.key_columns);
      if exists (select 1 from jsonb_each(row_key) where value = 'null'::jsonb) or seen ? row_key::text then
        raise exception 'Missing or duplicate import identity in %', mapping.table_name using errcode = '22023';
      end if;
      seen := seen || jsonb_build_object(row_key::text, true);
      staged := staged || jsonb_build_array(desired);
    end loop;

    select string_agg(format('%I', field), ', ') into insert_columns
      from unnest(array['user_id'] || mapping.input_columns) as field;

    for desired in select value from jsonb_array_elements(staged) loop
      row_key := dayflow_import_private.row_key(desired, mapping.key_columns);
      execute format('select to_jsonb(item) from public.%I as item where user_id = $1 and to_jsonb(item) @> $2', mapping.table_name)
        into existing_row using owner_id, row_key;
      if mapping.logical_column is not null then
        execute format(
          'select coalesce(jsonb_agg(to_jsonb(item)), ''[]''::jsonb) from public.%I as item
           where user_id = $1 and to_jsonb(item)->$2 = $3
           and not exists (select 1 from jsonb_array_elements($4) as batch(candidate)
             where batch.candidate->$5 = to_jsonb(item)->$5)', mapping.table_name)
          into candidates using owner_id, mapping.logical_column, desired->mapping.logical_column, staged, mapping.key_columns[1];
        alternate_count := jsonb_array_length(candidates);
        if alternate_count > 0 then
          select count(*) into local_count from jsonb_array_elements(staged) as batch(candidate)
            where batch.candidate->mapping.logical_column = desired->mapping.logical_column;
          if existing_row is not null or alternate_count <> 1 or local_count <> 1
            or (candidates->0) - mapping.key_columns[1] <> desired - mapping.key_columns[1]
          then
            raise exception 'Cloud conflict in %', mapping.table_name using errcode = '23505';
          end if;
          -- An identical legacy cloud row may have a different generated UUID.
          existing_row := candidates->0;
        end if;
      end if;

      if existing_row is null then
        execute format('insert into public.%1$I as item (%2$s)
          select %2$s from jsonb_populate_record(null::public.%1$I, $1) returning to_jsonb(item)', mapping.table_name, insert_columns)
          into existing_row using desired;
        inserted := inserted + 1;
      else
        if existing_row <> desired and (mapping.logical_column is null
          or existing_row - mapping.key_columns[1] <> desired - mapping.key_columns[1]) then
          raise exception 'Cloud conflict in %', mapping.table_name using errcode = '23505';
        end if;
        already_present := already_present + 1;
      end if;
      table_expected := table_expected || jsonb_build_array(existing_row);
    end loop;
    expected := expected || jsonb_build_object(mapping.table_name, table_expected);
  end loop;

  perform dayflow_import_private.record_receipt(owner_id, p_canonical_payload,
    jsonb_build_object('inserted', inserted, 'already_present', already_present, 'deferred', envelope->'deferred'));
  update dayflow_import_private.receipts as receipt set expected_rows = expected
    where receipt.user_id = owner_id and receipt.payload_version = 1 and receipt.fingerprint = payload_hash;
  return query select * from public.dayflow_import_receipt(1, payload_hash);
end;
$$;

revoke all on function public.dayflow_import_cloud(text, uuid) from public, anon, authenticated, service_role;
grant execute on function public.dayflow_import_cloud(text, uuid) to authenticated;

create function public.dayflow_verify_cloud_import(p_payload_version integer, p_fingerprint text)
returns table (verified boolean, checked integer, missing integer, changed integer)
language plpgsql stable security definer set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
  expected jsonb;
  mapping record;
  wanted jsonb;
  actual jsonb;
begin
  select receipt.expected_rows into expected from dayflow_import_private.receipts as receipt
    where receipt.user_id = owner_id and receipt.payload_version = p_payload_version and receipt.fingerprint = p_fingerprint;
  if expected is null then
    raise exception 'No verifiable import receipt for this account' using errcode = '42501';
  end if;
  checked := 0;
  missing := 0;
  changed := 0;
  for mapping in select * from dayflow_import_private.table_maps() with ordinality order by ordinality loop
    for wanted in select value from jsonb_array_elements(expected->mapping.table_name) loop
      execute format('select to_jsonb(item) from public.%I as item where user_id = $1 and to_jsonb(item) @> $2', mapping.table_name)
        into actual using owner_id, dayflow_import_private.row_key(wanted, mapping.key_columns);
      checked := checked + 1;
      if actual is null then missing := missing + 1;
      elsif actual <> wanted then changed := changed + 1;
      end if;
    end loop;
  end loop;
  verified := missing = 0 and changed = 0;
  return next;
end;
$$;

revoke all on function public.dayflow_verify_cloud_import(integer, text) from public, anon, authenticated, service_role;
grant execute on function public.dayflow_verify_cloud_import(integer, text) to authenticated;

-- Supports verification after reload or when the original local snapshot has changed.
create function public.dayflow_cloud_import_receipts()
returns table (payload_version integer, fingerprint text, completed_at timestamptz, summary jsonb)
language sql stable security definer set search_path = ''
as $$
  select receipt.payload_version, receipt.fingerprint, receipt.completed_at, receipt.summary
  from dayflow_import_private.receipts as receipt
  where receipt.user_id = (select auth.uid()) and receipt.expected_rows is not null
  order by receipt.completed_at desc, receipt.fingerprint
  limit 20
$$;

revoke all on function public.dayflow_cloud_import_receipts() from public, anon, authenticated, service_role;
grant execute on function public.dayflow_cloud_import_receipts() to authenticated;

commit;
