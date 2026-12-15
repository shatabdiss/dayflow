import { canonicalJson, migrationKeys, migrationPayloadVersion, migrationRowKey } from "./cloud-migration-payload.js";

const logicalKeys = {
  activity_sessions: (row) => canonicalJson(row.id),
  custom_activities: (row) => canonicalJson(row.name),
};

function normalizeTime(value) {
  if (typeof value !== "string") return value;
  return /^\d{2}:\d{2}$/.test(value) ? value + ":00" : value.replace(/\.0+$/, "");
}

function sameRecord(table, local, cloud, alternateIdentity) {
  const columns = Object.keys(local).filter((column) => !alternateIdentity || !migrationKeys[table].includes(column));
  const cloudValues = Object.fromEntries(columns.map((column) => [
    column,
    table === "planner_tasks" && ["start_time", "end_time"].includes(column) ? normalizeTime(cloud[column]) : cloud[column],
  ]));
  if (Object.values(cloudValues).includes(undefined)) return false;
  return canonicalJson(Object.fromEntries(columns.map((column) => [column, local[column]]))) === canonicalJson(cloudValues);
}

function taskSlots(task) {
  return [
    canonicalJson([task.plan_date, "position", task.position]),
    ...(task.top_priority_rank == null ? [] : [canonicalJson([task.plan_date, "priority", task.top_priority_rank])]),
  ];
}

export function compareMigrationRows(payload, cloudRows) {
  if (payload.version !== migrationPayloadVersion) throw new Error("Unsupported cloud payload version.");
  return Object.keys(migrationKeys).map((table) => {
    const local = payload.rows[table];
    const cloud = cloudRows[table] ?? [];
    const cloudByKey = new Map(cloud.map((row) => [migrationRowKey(table, row), row]));
    if (cloudByKey.size !== cloud.length) throw new Error("Cloud rows changed during the comparison. Check again.");

    const logicalKey = logicalKeys[table];
    const cloudGroups = logicalKey ? Map.groupBy(cloud, logicalKey) : new Map();
    const localGroups = logicalKey ? Map.groupBy(local, logicalKey) : new Map();
    const localKeys = new Set(local.map((row) => migrationRowKey(table, row)));
    const occupiedTaskSlots = new Map(table === "planner_tasks"
      ? cloud.flatMap((task) => taskSlots(task).map((slot) => [slot, task.id])) : []);

    const summary = { table, new: 0, identical: 0, conflicting: 0 };
    for (const row of local) {
      const key = migrationRowKey(table, row);
      const exact = cloudByKey.get(key);
      const groupKey = logicalKey?.(row);
      const alternates = (cloudGroups.get(groupKey) ?? []).filter((item) => !localKeys.has(migrationRowKey(table, item)));
      const alternate = !exact && alternates.length === 1 && localGroups.get(groupKey)?.length === 1 ? alternates[0] : null;
      const slotConflict = table === "planner_tasks" &&
        taskSlots(row).some((slot) => occupiedTaskSlots.has(slot) && occupiedTaskSlots.get(slot) !== row.id);

      if (slotConflict || alternates.length && !alternate) summary.conflicting++;
      else if (exact || alternate) summary[sameRecord(table, row, exact ?? alternate, Boolean(alternate)) ? "identical" : "conflicting"]++;
      else summary.new++;
    }
    return summary;
  });
}

async function assertAccount(client, expectedAccountId) {
  const { data, error } = await client.auth.getUser();
  if (error || data?.user?.id !== expectedAccountId) throw new Error("The signed-in account changed or could not be verified.");
}

// Read only. Filters contain the verified owner ID, never local records.
export async function readOwnedCloudRows(client, expectedAccountId, fieldsByTable, { signal } = {}) {
  if (!client || !expectedAccountId) throw new Error("Sign in before reading cloud records.");

  let accountChanged = false;
  const { data: { subscription } } = client.auth.onAuthStateChange((_event, session) => {
    if (session?.user?.id !== expectedAccountId) accountChanged = true;
  });

  function checkActive() {
    signal?.throwIfAborted();
    if (accountChanged) throw new Error("The signed-in account changed. Try again.");
  }

  try {
    checkActive();
    await assertAccount(client, expectedAccountId);
    checkActive();
    const rows = {};

    for (const [table, fields] of Object.entries(fieldsByTable)) {
      const keyColumns = migrationKeys[table];
      if (!keyColumns) throw new Error("Unsupported cloud table.");
      const seen = new Set();
      rows[table] = [];

      // Page until an empty response, even if the server caps pages below the requested size.
      while (true) {
        checkActive();
        const offset = rows[table].length;
        let query = client.from(table).select(fields).eq("user_id", expectedAccountId);
        for (const column of keyColumns) query = query.order(column, { ascending: true });
        query = query.range(offset, offset + 199);
        if (signal) query = query.abortSignal(signal);
        const { data, error } = await query;
        checkActive();
        if (error || !Array.isArray(data)) throw new Error("Cloud records could not be read. Try the check again.");
        if (data.some(({ user_id }) => user_id !== expectedAccountId)) throw new Error("Cloud records did not match the signed-in account.");
        if (data.length === 0) break;
        for (const row of data) {
          const key = migrationRowKey(table, row);
          if (seen.has(key)) throw new Error("Cloud records changed while loading. Try again.");
          seen.add(key);
          rows[table].push(row);
        }
      }
    }

    await assertAccount(client, expectedAccountId);
    checkActive();
    return rows;
  } finally {
    subscription.unsubscribe();
  }
}

export async function checkCloudMigration(client, expectedAccountId, payload, options) {
  if (payload.version !== migrationPayloadVersion) throw new Error("Unsupported cloud payload version.");
  const fieldsByTable = {};
  for (const [table, keyColumns] of Object.entries(migrationKeys)) {
    const [firstRow] = payload.rows[table];
    if (firstRow) fieldsByTable[table] = [...new Set(["user_id", ...keyColumns, ...Object.keys(firstRow)])].join(",");
  }
  return compareMigrationRows(payload, await readOwnedCloudRows(client, expectedAccountId, fieldsByTable, options));
}
