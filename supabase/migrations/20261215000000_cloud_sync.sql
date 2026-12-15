begin;

create table dayflow_import_private.sync_receipts (
  user_id uuid not null references auth.users(id) on delete cascade,
  operation_id uuid not null,
  request_hash text not null,
  primary key (user_id, operation_id)
);
alter table dayflow_import_private.sync_receipts enable row level security;
revoke all on dayflow_import_private.sync_receipts from public, anon, authenticated, service_role;

create function dayflow_import_private.sync_tables()
returns table (table_name text, key_columns text[], input_columns text[])
language sql immutable set search_path = ''
as $$
  select m.table_name, m.key_columns, m.input_columns
  from dayflow_import_private.table_maps() with ordinality as m
  order by m.ordinality
$$;

create function dayflow_import_private.account_rows(p_user_id uuid)
returns jsonb language plpgsql stable set search_path = ''
as $$
declare
  mapping record;
  rows jsonb := '{}'::jsonb;
  records jsonb;
begin
  for mapping in select * from dayflow_import_private.sync_tables() loop
    execute format('select coalesce(jsonb_agg(to_jsonb(item) - ''user_id'' order by dayflow_import_private.row_key(to_jsonb(item), $2)), ''[]''::jsonb)
      from public.%I as item where user_id = $1', mapping.table_name)
      into records using p_user_id, mapping.key_columns;
    rows := rows || jsonb_build_object(mapping.table_name, records);
  end loop;
  select coalesce(jsonb_agg(to_jsonb(timer) - 'user_id'), '[]'::jsonb) into records
    from public.active_timers as timer where user_id = p_user_id;
  return rows || jsonb_build_object('active_timers', records);
end;
$$;

create function dayflow_import_private.sync_revision(p_rows jsonb)
returns text language sql immutable set search_path = ''
as $$
  select encode(sha256(convert_to(p_rows::text, 'UTF8')), 'hex')
$$;

create function public.dayflow_sync_read(p_expected_account uuid, p_revision text default null)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
  records jsonb;
  revision text;
  journal_sources jsonb;
begin
  if owner_id is null or owner_id is distinct from p_expected_account then
    raise exception 'Account mismatch' using errcode = '42501';
  end if;
  records := dayflow_import_private.account_rows(owner_id);
  revision := dayflow_import_private.sync_revision(records);
  if revision = p_revision then
    return jsonb_build_object('revision', revision);
  end if;

  -- Use the original serialized entry while the imported row still matches its receipt.
  -- Older open drafts computed their base revision from that exact serialization.
  select coalesce(jsonb_object_agg(entry_id, original), '{}'::jsonb) into journal_sources
    from (
      select distinct on (current_entry->>'id') current_entry->>'id' as entry_id, source_entry::text as original
      from dayflow_import_private.receipts as receipt
      cross join lateral jsonb_array_elements(receipt.expected_rows->'journal_entries') as imported(expected_entry)
      join lateral jsonb_array_elements(records->'journal_entries') as current(current_entry)
        on expected_entry - 'user_id' = current_entry
      cross join lateral (select (receipt.source_records->>'journal')::json as source) as archive
      cross join lateral json_array_elements(case json_typeof(archive.source)
        when 'array' then archive.source else archive.source->'entries' end) as source(source_entry)
      where receipt.user_id = owner_id and source_entry->>'id' = current_entry->>'id'
      order by current_entry->>'id', receipt.completed_at desc
    ) as matching;
  return jsonb_build_object('revision', revision, 'rows', records, 'journal_sources', journal_sources);
end;
$$;

create function public.dayflow_sync_apply(
  p_expected_account uuid, p_operation_id uuid, p_revision text, p_changes jsonb
) returns jsonb language plpgsql security definer set search_path = '' set lock_timeout = '5s'
as $$
declare
  owner_id uuid := auth.uid();
  records jsonb;
  mapping record;
  item jsonb;
  item_key jsonb;
  keys_seen jsonb;
  fields text;
  assignments text;
  conflict_columns text;
  request_hash text;
  saved_hash text;
  reverse_tables text[];
begin
  if owner_id is null or owner_id is distinct from p_expected_account then
    raise exception 'Account mismatch' using errcode = '42501';
  end if;
  if p_operation_id is null or p_revision is null or p_revision !~ '^[0-9a-f]{64}$'
    or jsonb_typeof(p_changes) is distinct from 'object' or octet_length(p_changes::text) > 12582912
    or exists (select 1 from jsonb_object_keys(p_changes) supplied(name)
      where name <> 'active_timers' and not exists
        (select 1 from dayflow_import_private.sync_tables() allowed where allowed.table_name = supplied.name))
  then
    raise exception 'Invalid sync request' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('dayflow-import:' || owner_id, 0));
  request_hash := dayflow_import_private.sync_revision(p_changes);
  select receipt.request_hash into saved_hash from dayflow_import_private.sync_receipts receipt
    where user_id = owner_id and operation_id = p_operation_id;
  if found then
    if saved_hash <> request_hash then
      raise exception 'Operation already used for another change' using errcode = '22023';
    end if;
    return jsonb_build_object('applied', true);
  end if;

  -- Direct owner writes still use existing RLS. Prevent them from racing the revision
  -- check and cascading a deletion into child rows unseen by the editing device.
  for mapping in select * from dayflow_import_private.sync_tables() loop
    execute format('lock table public.%I in share row exclusive mode', mapping.table_name);
  end loop;
  lock table public.active_timers in share row exclusive mode;
  records := dayflow_import_private.account_rows(owner_id);
  if dayflow_import_private.sync_revision(records) <> p_revision then
    return jsonb_build_object('applied', false);
  end if;

  for mapping in select * from dayflow_import_private.sync_tables() loop
    if not p_changes ? mapping.table_name then continue; end if;
    if jsonb_typeof(p_changes->mapping.table_name) is distinct from 'array' then
      raise exception 'Invalid changes' using errcode = '22023';
    end if;
    keys_seen := '{}'::jsonb;
    for item in select value from jsonb_array_elements(p_changes->mapping.table_name) loop
      item_key := item->'key';
      if jsonb_typeof(item_key) is distinct from 'object' or not item_key ?& mapping.key_columns
        or item_key - mapping.key_columns <> '{}'::jsonb
        or exists (select 1 from jsonb_each(item_key) where value = 'null'::jsonb)
        or keys_seen ? item_key::text or not item ? 'row' or item - array['key','row'] <> '{}'::jsonb
      then
        raise exception 'Invalid or duplicate identity' using errcode = '22023';
      end if;
      keys_seen := keys_seen || jsonb_build_object(item_key::text, true);
      if item->'row' = 'null'::jsonb then continue; end if;
      if jsonb_typeof(item->'row') is distinct from 'object'
        or (item->'row') - mapping.input_columns <> '{}'::jsonb or not (item->'row') ?& mapping.input_columns
        or ((item->'row') ?& mapping.key_columns and not (item->'row') @> item_key)
      then
        raise exception 'Invalid record in %', mapping.table_name using errcode = '22023';
      end if;
      if (mapping.table_name = 'goal_categories' and item_key->>'name_key' is distinct from lower(public.dayflow_normalize_whitespace(item->'row'->>'name')))
        or (mapping.table_name = 'notebook_categories' and item_key->>'name_key' is distinct from lower(btrim(regexp_replace(item->'row'->>'name', '[[:space:]]+', ' ', 'g')))) then
        raise exception 'Category identity mismatch' using errcode = '22023';
      end if;
    end loop;
  end loop;

  set constraints public.planner_tasks_user_id_plan_date_position_key,
    public.planner_tasks_user_id_plan_date_top_priority_rank_key deferred;

  select array_agg(table_name order by ordinality desc) into reverse_tables
    from dayflow_import_private.sync_tables() with ordinality;
  foreach fields in array reverse_tables loop
    for item in select value from jsonb_array_elements(coalesce(p_changes->fields, '[]'::jsonb)) loop
      if item->'row' = 'null'::jsonb then
        execute format('delete from public.%I as target where user_id = $1 and to_jsonb(target) @> $2', fields)
          using owner_id, item->'key';
      end if;
    end loop;
  end loop;

  for mapping in select * from dayflow_import_private.sync_tables() loop
    if not p_changes ? mapping.table_name then continue; end if;
    select string_agg(format('%I', field), ', '), string_agg(format('%1$I = excluded.%1$I', field), ', ')
      into fields, assignments from unnest(mapping.input_columns) as field;
    select string_agg(format('%I', field), ', ') into conflict_columns
      from unnest(mapping.key_columns) as field;
    -- Generated category keys are available for conflict resolution without being written.
    for item in select value from jsonb_array_elements(p_changes->mapping.table_name) loop
      if item->'row' = 'null'::jsonb then continue; end if;
      execute format('insert into public.%1$I (user_id, %2$s)
        select user_id, %2$s from jsonb_populate_record(null::public.%1$I, $1)
        on conflict (user_id, %3$s) do update set %4$s',
        mapping.table_name, fields, conflict_columns, assignments)
        using (item->'row') || jsonb_build_object('user_id', owner_id);
    end loop;
  end loop;

  if p_changes ? 'active_timers' then
    item := p_changes->'active_timers';
    if item = 'null'::jsonb then
      delete from public.active_timers where user_id = owner_id;
    else
      if jsonb_typeof(item) is distinct from 'object'
        or item - array['id','activity','description','started_at','running_since','elapsed_milliseconds','running'] <> '{}'::jsonb
      then
        raise exception 'Invalid timer' using errcode = '22023';
      end if;
      insert into public.active_timers
        select * from jsonb_populate_record(null::public.active_timers, item || jsonb_build_object('user_id', owner_id))
        on conflict (user_id) do update set id = excluded.id, activity = excluded.activity,
          description = excluded.description, started_at = excluded.started_at, running_since = excluded.running_since,
          elapsed_milliseconds = excluded.elapsed_milliseconds, running = excluded.running;
    end if;
  end if;

  insert into dayflow_import_private.sync_receipts values (owner_id, p_operation_id, request_hash);
  return jsonb_build_object('applied', true);
end;
$$;

revoke all on function dayflow_import_private.sync_tables() from public, anon, authenticated, service_role;
revoke all on function dayflow_import_private.account_rows(uuid) from public, anon, authenticated, service_role;
revoke all on function dayflow_import_private.sync_revision(jsonb) from public, anon, authenticated, service_role;
revoke all on function public.dayflow_sync_read(uuid, text) from public, anon, authenticated, service_role;
revoke all on function public.dayflow_sync_apply(uuid, uuid, text, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.dayflow_sync_read(uuid, text) to authenticated;
grant execute on function public.dayflow_sync_apply(uuid, uuid, text, jsonb) to authenticated;

commit;
