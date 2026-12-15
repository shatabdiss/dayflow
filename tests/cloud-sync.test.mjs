import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { migrationKeys, canonicalJson } from "../app/cloud-migration-payload.js";
import { applyOptimistic, applyTrackerChanges, buildSyncChange, canRebase, cloudView, wireChanges } from "../app/cloud-sync-model.js";
import { makeCloudSync } from "../app/cloud-sync.js";
import { createGoal, removeGoal } from "../app/goal-model.js";

function emptySnapshot() {
  return {
    rows: Object.fromEntries([...Object.keys(migrationKeys), "active_timers"].map((table) => [table, []])),
    journal_sources: {},
  };
}

const date = "2026-12-12T09:00:00.000Z";
const timer = { activity: "Other", description: "Outing", running: true, startTime: date,
  startedAt: Date.parse(date), elapsedMilliseconds: 0 };
const finished = { id: 1, activity: "Other", description: "Outing", date, duration: 120 };

test("sync preserves imported typed session IDs and stops the active timer atomically", () => {
  let snapshot = emptySnapshot();
  const start = buildSyncChange(snapshot, { tracker: { session: timer } });
  snapshot = applyOptimistic(snapshot, start);
  assert.deepEqual(cloudView(snapshot).tracker.session, timer);
  const stop = buildSyncChange(snapshot, { tracker: { session: null, history: [finished, { ...finished, id: "1" }] } });
  const wire = wireChanges(stop);
  assert.equal(wire.active_timers, null);
  assert.equal(wire.activity_sessions.length, 2);
  const next = applyOptimistic(snapshot, stop);
  const history = cloudView(next).tracker.history;
  assert.deepEqual(history.map((row) => row.id), [1, "1"]);
  assert.equal(new Set(history.map((row) => row.sessionKey)).size, 2);
  const update = buildSyncChange(next, { tracker: { history: [{ ...history[1], description: "Updated" }] } });
  assert.equal(update.tables.activity_sessions[0].row, null);
  assert.equal(update.tables.activity_sessions[1].row.session_key, history[1].sessionKey);
  assert.equal(canRebase(stop, next), false);
});

function memoryStorage() {
  const storage = { timeTrack: "local tracker", timeTrackThoughts: "local journal" };
  Object.defineProperties(storage, {
    setItem: { value(key, value) { storage[key] = value; } },
    getItem: { value(key) { return storage[key] ?? null; } },
    removeItem: { value(key) { delete storage[key]; } },
  });
  return storage;
}

function testServer() {
  let snapshot = emptySnapshot();
  const receipts = new Set();
  let loseResponse = false;
  const revision = () => createHash("sha256").update(canonicalJson(snapshot.rows)).digest("hex");
  return {
    client: {
      supabaseUrl: "https://abcdefghijklmnopqrst.supabase.co",
      async rpc(name, params) {
        assert.equal(params.p_expected_account, "account-a");
        const current = revision();
        if (name === "dayflow_sync_read") return { data: current === params.p_revision ? { revision: current } : { ...snapshot, revision: current } };
        assert.equal(name, "dayflow_sync_apply");
        if (receipts.has(params.p_operation_id)) return { data: { applied: true } };
        if (current !== params.p_revision) return { data: { applied: false } };
        snapshot = applyOptimistic(snapshot, { tables: params.p_changes.active_timers === undefined
          ? params.p_changes : { ...params.p_changes, active_timers: { row: params.p_changes.active_timers } } });
        receipts.add(params.p_operation_id);
        if (loseResponse) {
          loseResponse = false;
          throw new Error("Connection went away after commit");
        }
        return { data: { applied: true } };
      },
    },
    loseNextResponse() { loseResponse = true; },
  };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

test("two devices converge and a pending operation retries after reload without duplicate writes", async () => {
  const server = testServer();
  const storage = memoryStorage();
  let firstState;
  let secondState;
  const device = makeCloudSync(server.client, "account-a", { storage, onState: (state) => { firstState = state; } });
  const second = makeCloudSync(server.client, "account-a", { storage: memoryStorage(), onState: (state) => { secondState = state; } });
  await device.sync();
  await second.sync();
  server.loseNextResponse();
  device.save(() => ({ tracker: { session: timer } }));
  await settle();
  assert.equal(firstState.status, "waiting");
  assert.equal(firstState.pending, 1);
  device.close();
  const reloaded = makeCloudSync(server.client, "account-a", { storage, onState: (state) => { firstState = state; } });
  await reloaded.sync();
  assert.equal(firstState.status, "synced");
  assert.equal(firstState.pending, 0);
  await second.sync();
  assert.equal(secondState.cloud.tracker.session.startTime, date);
  second.save(() => ({ tracker: { session: null, history: [finished] } }));
  await settle();
  await reloaded.sync();
  assert.equal(firstState.cloud.tracker.session, null);
  assert.equal(firstState.cloud.tracker.history.length, 1);
  assert.equal(storage.timeTrack, "local tracker");
  assert.equal(storage.timeTrackThoughts, "local journal");
});

test("racing timer starts do not silently replace each other", async () => {
  const server = testServer();
  let otherState;
  const first = makeCloudSync(server.client, "account-a", { storage: memoryStorage(), onState() {} });
  const other = makeCloudSync(server.client, "account-a", { storage: memoryStorage(), onState: (state) => { otherState = state; } });
  await first.sync();
  await other.sync();
  first.save(() => ({ tracker: { session: timer } }));
  await settle();
  other.save(() => ({ tracker: { session: { ...timer, description: "Different" } } }));
  await settle();
  assert.equal(otherState.status, "conflict");
  assert.equal(otherState.pending, 1);
  await other.discardPending();
  assert.equal(otherState.pending, 0);
  assert.equal(otherState.cloud.tracker.session.description, "Outing");
});

test("deleting one goal removes only its cloud row and progress history", () => {
  const fields = {
    title: "Exercise", description: "", category: "Health & Fitness", type: "recurring", recurrence: "daily",
    targetValue: 2, unit: "sessions", customUnit: "", method: "manual", activity: "Exercise",
    startDate: "2026-12-01", deadline: "",
  };
  const first = createGoal("goal-one", fields);
  first.entries.push({ date: "2026-12-12", unit: "sessions", quantity: 1 });
  first.history.push({ key: "daily:2026-12-12", start: "2026-12-12", end: "2026-12-12",
    automatic: 0, manual: 1, target: 2, unit: "sessions", completed: false });
  const second = createGoal("goal-two", { ...fields, title: "Read" });
  second.entries.push({ date: "2026-12-12", unit: "sessions", quantity: 2 });
  second.history.push({ key: "daily:2026-12-12", start: "2026-12-12", end: "2026-12-12",
    automatic: 0, manual: 2, target: 2, unit: "sessions", completed: true });
  const initial = buildSyncChange(emptySnapshot(), { tracker: { goals: [first, second] } });
  const snapshot = applyOptimistic(emptySnapshot(), initial);

  const remaining = removeGoal([first, second], first.id);
  assert.deepEqual(remaining.map(({ id }) => id), [second.id]);
  const deletion = buildSyncChange(snapshot, { tracker: { goals: remaining } });
  assert.deepEqual(deletion.tables.goals.map(({ key, row }) => [key.id, row]), [[first.id, null]]);
  assert.deepEqual(deletion.tables.goal_manual_entries.map(({ key, row }) => [key.goal_id, row]), [[first.id, null]]);
  assert.deepEqual(deletion.tables.goal_periods.map(({ key, row }) => [key.goal_id, row]), [[first.id, null]]);

  const updated = cloudView(applyOptimistic(snapshot, deletion)).tracker.goals;
  assert.deepEqual(updated.map(({ id }) => id), [second.id]);
  assert.equal(updated[0].entries.length, 1);
  assert.equal(updated[0].entries[0].quantity, 2);
  assert.equal(updated[0].history.length, 1);
  assert.equal(updated[0].history[0].manual, 2);
});

test("goal deletion rebases on the latest tracker instead of overwriting newer cloud state", () => {
  const fields = {
    title: "Exercise", description: "", category: "Health & Fitness", type: "recurring", recurrence: "daily",
    targetValue: 2, unit: "sessions", customUnit: "", method: "manual", activity: "Exercise",
    startDate: "2026-12-01", deadline: "",
  };
  const removed = createGoal("goal-to-delete", fields);
  const kept = createGoal("goal-to-keep", { ...fields, title: "Read" });
  const addedElsewhere = createGoal("goal-added-elsewhere", { ...fields, title: "Walk" });
  addedElsewhere.history.push({ key: "daily:2026-12-14", start: "2026-12-14", end: "2026-12-14",
    automatic: 1, manual: 0, target: 2, unit: "sessions", completed: false });

  const latest = { goals: [removed, kept, addedElsewhere] };
  const patch = { goals: (current) => removeGoal(current, removed.id) };
  const applied = applyTrackerChanges(latest, patch);
  assert.deepEqual(applied.goals.map(({ id }) => id), [kept.id, addedElsewhere.id]);
  assert.equal(applied.goals[1].history[0].automatic, 1);
});

test("goal deletion syncs to a fresh device while preserving the other goal", async () => {
  const fields = {
    title: "Exercise", description: "", category: "Health & Fitness", type: "recurring", recurrence: "daily",
    targetValue: 2, unit: "sessions", customUnit: "", method: "manual", activity: "Exercise",
    startDate: "2026-12-01", deadline: "",
  };
  const first = createGoal("goal-one", fields);
  first.history.push({ key: "daily:2026-12-12", start: "2026-12-12", end: "2026-12-12",
    automatic: 1, manual: 0, target: 2, unit: "sessions", completed: false });
  const second = createGoal("goal-two", { ...fields, title: "Read" });
  second.entries.push({ date: "2026-12-12", unit: "sessions", quantity: 2 });
  second.history.push({ key: "daily:2026-12-12", start: "2026-12-12", end: "2026-12-12",
    automatic: 0, manual: 2, target: 2, unit: "sessions", completed: true });
  const third = createGoal("goal-three", { ...fields, title: "Walk" });
  third.history.push({ key: "daily:2026-12-11", start: "2026-12-11", end: "2026-12-11",
    automatic: 1, manual: 0, target: 2, unit: "sessions", completed: false });
  const server = testServer();
  let optimisticState;
  let reloadedState;
  const deletingDevice = makeCloudSync(server.client, "account-a", {
    storage: memoryStorage(), onState() {},
  });
  await deletingDevice.sync();
  deletingDevice.save(() => ({ tracker: { goals: [first, second] } }));
  await settle();
  const otherDevice = makeCloudSync(server.client, "account-a", {
    storage: memoryStorage(), onState: (state) => { optimisticState = state; },
  });
  await otherDevice.sync();
  deletingDevice.save(({ tracker }) => ({ tracker: { goals: [...tracker.goals, third] } }));
  await settle();
  otherDevice.save(({ tracker }) => ({ tracker: applyTrackerChanges(tracker, {
    goals: (current) => removeGoal(current, first.id),
  }) }));
  assert.deepEqual(optimisticState.cloud.tracker.goals.map(({ id }) => id), [second.id]);
  await settle();

  const refreshedDevice = makeCloudSync(server.client, "account-a", {
    storage: memoryStorage(), onState: (state) => { reloadedState = state; },
  });
  await refreshedDevice.sync();
  assert.deepEqual(reloadedState.cloud.tracker.goals.map(({ id }) => id), [second.id, third.id]);
  assert.equal(reloadedState.cloud.tracker.goals[0].history[0].manual, 2);
  assert.equal(reloadedState.cloud.tracker.goals[0].entries[0].quantity, 2);
  assert.equal(reloadedState.cloud.tracker.goals[1].history[0].automatic, 1);
  deletingDevice.close();
  otherDevice.close();
  refreshedDevice.close();
});
