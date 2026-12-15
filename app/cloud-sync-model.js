import { mapCloudDashboard } from "./cloud-dashboard-data.js";
import { canonicalJson, mapGoals, mapJournal, mapPlanner, migrationKeys, migrationRowKey } from "./cloud-migration-payload.js";
import { elapsedMilliseconds } from "./tracker.js";
import { decodeJournal, journalRevision } from "./journal-model.js";

const clean = (value) => JSON.parse(JSON.stringify(value));
const same = (left, right) => canonicalJson(left) === canonicalJson(right);
const withoutGenerated = ({ name_key: _nameKey, ...row }) => row;

export const cloudJournalRevision = (entry) => journalRevision(JSON.parse(canonicalJson(clean(entry))));

export function applyTrackerChanges(tracker, changes) {
  return Object.fromEntries(Object.entries(changes).map(([key, change]) => [
    key, typeof change === "function" ? change(tracker[key]) : change,
  ]));
}

export function cloudView(snapshot) {
  return {
    ...mapCloudDashboard(snapshot.rows, { journalSources: snapshot.journal_sources, keepOriginals: true }),
    legacyJournalDates: Object.fromEntries(snapshot.rows.journal_entries.flatMap((row) =>
      row.legacy_inspiration ? [[row.id, row.entry_date]] : [])),
  };
}

function categoryKey(row) {
  return JSON.parse(migrationRowKey("goal_categories", row))[0];
}

function withKey(table, row) {
  return migrationKeys[table].includes("name_key") ? { ...row, name_key: categoryKey(row) } : row;
}

function keyFor(table, row) {
  return Object.fromEntries(migrationKeys[table].map((key) => [key, row[key]]));
}

const dependents = {
  goals: { goal_manual_entries: "goal_id", goal_periods: "goal_id" },
  planner_days: { planner_tasks: "plan_date" },
  planner_habits: { planner_habit_checks: "habit_id" },
};

function childrenFor(table, key, rows) {
  const parentKey = Object.values(key)[0];
  return Object.fromEntries(Object.entries(dependents[table] ?? {}).map(([childTable, field]) =>
    [childTable, rows[childTable].filter((row) => row[field] === parentKey)
      .map(canonicalJson).sort()]));
}

function recordChanges(table, before, after, stored) {
  const indexed = (rows) => new Map(rows.map((row) => [migrationRowKey(table, row), row]));
  const previous = indexed(before.map((row) => withKey(table, row)));
  const next = indexed(after.map((row) => withKey(table, row)));
  const originals = indexed(stored);
  return [...new Set([...previous.keys(), ...next.keys()])].flatMap((id) => {
    const nextRow = next.get(id) ?? null;
    if (same(previous.get(id) ?? null, nextRow)) return [];
    const actual = originals.get(id) ?? null;
    return [{
      key: keyFor(table, nextRow ?? actual ?? previous.get(id)),
      before: actual,
      row: nextRow && withoutGenerated(nextRow),
    }];
  });
}

function activityRows(history) {
  return history.map((record) => ({
    session_key: record.sessionKey, id: record.id, activity: record.activity,
    category: record.category ?? null, description: record.description ?? null,
    started_at: record.date, ended_at: record.endTime ?? null, duration_seconds: record.duration,
  }));
}

function namedActivities(names, rows, makeId) {
  const existing = Map.groupBy(rows.toSorted((a, b) => a.position - b.position), (row) => row.name);
  return names.map((name, position) => ({ id: existing.get(name)?.shift()?.id ?? makeId(), name, position }));
}

function timerRow(session) {
  return session ? {
    id: session.startTime, activity: session.activity, description: session.description ?? "",
    started_at: session.startTime, running_since: session.running ? new Date(session.startedAt).toISOString() : null,
    elapsed_milliseconds: elapsedMilliseconds(session, session.startedAt), running: session.running,
  } : null;
}

export function buildSyncChange(snapshot, changes, makeId = () => crypto.randomUUID()) {
  const current = cloudView(snapshot);
  const previous = {};
  const next = {};
  const tracker = changes.tracker;
  if (tracker) {
    if (Object.hasOwn(tracker, "history")) {
      previous.activity_sessions = activityRows(current.tracker.history);
      next.activity_sessions = activityRows(tracker.history.map((row) =>
        row.sessionKey ? row : { ...row, sessionKey: makeId() }));
    }
    if (Object.hasOwn(tracker, "customActivities")) {
      previous.custom_activities = namedActivities(current.tracker.customActivities, snapshot.rows.custom_activities, makeId);
      next.custom_activities = namedActivities(tracker.customActivities, snapshot.rows.custom_activities, makeId);
    }
    if (Object.hasOwn(tracker, "goals") || Object.hasOwn(tracker, "customGoalCategories")) {
      Object.assign(previous, { goals: [], goal_manual_entries: [], goal_periods: [] });
      Object.assign(next, { goals: [], goal_manual_entries: [], goal_periods: [] });
      mapGoals(previous, current.tracker);
      mapGoals(next, { ...current.tracker, ...tracker });
    }
    if (Object.hasOwn(tracker, "planner")) {
      Object.assign(previous, { planner_days: [], planner_tasks: [] });
      Object.assign(next, { planner_days: [], planner_tasks: [] });
      mapPlanner(previous, current.tracker.planner);
      mapPlanner(next, tracker.planner);
    }
  }
  if (changes.journal) {
    const dates = new Map(snapshot.rows.journal_entries.map((row) => [row.id, row.entry_date]));
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    previous.journal_entries = [];
    next.journal_entries = [];
    mapJournal(previous, current.journal, timeZone, dates);
    mapJournal(next, decodeJournal(changes.journal), timeZone, dates);
  }
  const tables = {};
  for (const table of Object.keys(next)) {
    const delta = recordChanges(table, previous[table], next[table], snapshot.rows[table]);
    if (delta.length) tables[table] = delta.map((change) => !change.row && dependents[table]
      ? { ...change, children: childrenFor(table, change.key, snapshot.rows) } : change);
  }
  if (tracker && Object.hasOwn(tracker, "session")) {
    const before = snapshot.rows.active_timers[0] ?? null;
    const row = timerRow(tracker.session);
    if (!same(normalizeTimer(before), row)) tables.active_timers = { before, row };
  }
  return Object.keys(tables).length ? { id: makeId(), tables } : null;
}

function normalizeTimer(row) {
  return row?.running_since ? { ...row, running_since: new Date(row.running_since).toISOString() } : row;
}

export function wireChanges(operation) {
  return Object.fromEntries(Object.entries(operation.tables).map(([table, delta]) =>
    [table, table === "active_timers" ? delta.row : delta.map(({ key, row }) => ({ key, row }))]));
}

export function canRebase(operation, snapshot) {
  for (const [table, delta] of Object.entries(operation.tables)) {
    if (table === "active_timers") {
      if (!same(normalizeTimer(snapshot.rows.active_timers[0] ?? null), normalizeTimer(delta.before))) return false;
      continue;
    }
    const current = new Map(snapshot.rows[table].map((row) => [migrationRowKey(table, row), row]));
    for (const { key, before, children } of delta) {
      // A parent delete can cascade to a concurrently added child.
      if (children && !same(childrenFor(table, key, snapshot.rows), children)) return false;
      if (!same(current.get(migrationRowKey(table, key)) ?? null, before)) return false;
    }
  }
  return true;
}

export function applyOptimistic(snapshot, operation) {
  const rows = { ...snapshot.rows };
  let journalSources = snapshot.journal_sources ?? {};
  for (const [table, delta] of Object.entries(operation.tables)) {
    if (table === "active_timers") {
      rows.active_timers = delta.row ? [delta.row] : [];
      continue;
    }
    const records = new Map(rows[table].map((row) => [migrationRowKey(table, row), row]));
    for (const { key, row } of delta) {
      const id = migrationRowKey(table, key);
      if (row) records.set(id, { ...row, ...key });
      else records.delete(id);
    }
    rows[table] = [...records.values()];
    if (table === "journal_entries") {
      const touched = new Set(delta.map(({ key }) => key.id));
      journalSources = Object.fromEntries(Object.entries(journalSources).filter(([id]) => !touched.has(id)));
    }
  }
  return { ...snapshot, rows, journal_sources: journalSources };
}
