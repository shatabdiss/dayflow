import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { buildMigrationPayload, canonicalJson } from "../app/cloud-migration-payload.js";
import { mapCloudDashboard, loadStagingDashboard } from "../app/cloud-dashboard-data.js";
import { activityHistoryNavigation } from "../app/activity-history-model.js";
import { checkCloudMigration, compareMigrationRows } from "../app/cloud-migration-preflight.js";
import { captureMigrationSource } from "../app/migration-preview-model.js";
import { createGoal } from "../app/goal-model.js";
import { journalRevision, textDocument } from "../app/journal-model.js";

const owner = "00000000-0000-4000-8000-000000000001";
const other = "00000000-0000-4000-8000-000000000002";
const date = "2026-12-12";
const time = "2026-12-11T23:15:00-05:00";
const historic = "0000-02-29";

function activity(id, duration = 60) {
  return { id, activity: "Other", description: "", date: historic + "T09:00:00+06:00", duration };
}

function fixture() {
  const doc = { type: "doc", content: [{ type: "paragraph", content: [
    { type: "text", marks: [{ type: "bold" }], text: "personal entry" },
  ] }] };
  const diary = { id: "diary", type: "diary", date: historic, mood: "", content: doc, title: "old title",
    tags: ["older"], favourite: true, updatedAt: time, createdAt: time };
  const goal = createGoal("goal", {
    title: "Read", description: "", category: "Education", type: "recurring", recurrence: "daily",
    targetValue: 1, unit: "books", customUnit: "", method: "manual", activity: "", startDate: historic, deadline: "",
  });
  goal.entries.push({ date: historic, quantity: 0.2, unit: " " });
  goal.history.push({
    key: "daily:legacy:" + historic, start: historic, end: historic, automatic: 1,
    manual: 0, target: 1, unit: "books", completed: true,
    sessionCredits: { rule: { method: "automatic", unit: "books", activity: "Study", startDate: historic, deadline: "" },
      days: [{ date: historic, automatic: 1, manual: 0, ids: ["deleted-source"] }] },
  });
  const task = (id) => ({ id, title: "Read", description: "", priority: "Medium", startTime: "09:30", endTime: "", status: "pending" });
  return {
    timeTrack: {
      history: [activity(7), activity("7"), activity(7, 61)],
      session: { activity: "Study", startTime: time, running: false, elapsedBefore: 2 },
      customActivities: ["Study", " study ", "Study"], customGoalCategories: ["Personal reading"], goals: [goal],
      planner: { plans: [{
        date, intention: "Study", tasks: [task("b"), task("a")], topPriorities: ["a", "b"],
        reflection: { accomplished: "Read", unexpected: "", learned: "Notes", grateful: "", improve: "" },
      }], habits: [{ id: "habit", title: "Read", startDate: date, endDate: "" }], checks: [{ habitId: "habit", date, completed: false }] },
    },
    timeTrackThoughts: { entries: [
      diary,
      { id: "notebook", type: "notebook", date, category: "Notes", content: textDocument("Notebook"), favourite: false, createdAt: time, updatedAt: time },
      { id: "inspiration", type: "inspiration", date, author: "Source", category: "Other", content: textDocument("Quote"),
        reflection: textDocument("Reflection"), favourite: false, createdAt: time, updatedAt: time },
    ], drafts: [{ id: "draft", entryId: diary.id, baseRevision: journalRevision(diary), updatedAt: time,
      fields: { type: "diary", date: historic, mood: "", content: doc } }], notebookCategories: ["Notes"] },
  };
}

function snapshot(values) {
  const stored = Object.fromEntries(Object.entries(values).map(([key, value]) => [key, JSON.stringify(value)]));
  return captureMigrationSource({ getItem: (key) => stored[key] ?? null });
}

const build = (values, options) => buildMigrationPayload(snapshot(values), options);

test("maps every import table and preserves the ordered source used by draft revisions", async () => {
  const saved = fixture();
  const payload = await build(saved);
  const { rows } = payload;
  assert.ok(Object.values(rows).every((tableRows) => tableRows.length > 0));
  assert.equal(payload.version, 1);
  assert.equal(payload.fingerprint, createHash("sha256").update(payload.canonical).digest("hex"));
  assert.equal((await build(saved)).canonical, payload.canonical);
  assert.deepEqual(rows.activity_sessions.map(({ id }) => id), [7, "7", 7]);
  assert.equal(new Set(rows.activity_sessions.map(({ session_key }) => session_key)).size, 3);
  assert.equal(rows.activity_sessions[0].started_at, saved.timeTrack.history[0].date);
  assert.equal(rows.activity_sessions[0].ended_at, null);
  assert.deepEqual(rows.custom_activities.map(({ name, position }) => [name, position]), [["Study", 0], [" study ", 1], ["Study", 2]]);
  assert.equal(rows.goals[0].start_date, historic);
  assert.equal(rows.goal_manual_entries[0].unit, " ");
  assert.deepEqual(rows.goal_periods[0].session_credits, saved.timeTrack.goals[0].history[0].sessionCredits);
  assert.equal(rows.journal_entries[0].entry_date, historic);
  assert.equal(rows.journal_entries[0].created_at, time);
  assert.deepEqual(rows.journal_entries[0].content, saved.timeTrackThoughts.entries[0].content);
  assert.deepEqual(rows.journal_entries[0].tags, ["older"]);
  assert.deepEqual(rows.journal_entries[2].reflection, saved.timeTrackThoughts.entries[2].reflection);
  assert.equal(rows.journal_drafts[0].base_revision, journalRevision(JSON.parse(payload.source.journal).entries[0]));
  assert.deepEqual(rows.planner_tasks.map(({ id, position, top_priority_rank, start_time, end_time }) =>
    [id, position, top_priority_rank, start_time, end_time]), [["b", 0, 2, "09:30:00", null], ["a", 1, 1, "09:30:00", null]]);
  assert.equal(rows.planner_days[0].learned, "Notes");
  assert.equal(rows.planner_habit_checks[0].completed, false);
  assert.equal(Object.hasOwn(JSON.parse(payload.source.tracker), "session"), false);
  assert.equal(saved.timeTrack.session.running, false);
});

test("stable UUIDs survive edits and unrelated insertions while the fingerprint changes", async () => {
  const saved = fixture();
  const first = await build(saved);
  saved.timeTrack.history[0].duration = 900;
  saved.timeTrack.history.unshift(activity("unrelated"));
  saved.timeTrack.customActivities.unshift("Reading");
  const second = await build(saved);
  assert.notEqual(first.fingerprint, second.fingerprint);
  assert.deepEqual(second.rows.activity_sessions.slice(1).map(({ session_key }) => session_key),
    first.rows.activity_sessions.map(({ session_key }) => session_key));
  assert.deepEqual(second.rows.custom_activities.slice(1).map(({ id }) => id), first.rows.custom_activities.map(({ id }) => id));
});

test("legacy data retains the source and requires an explicit timezone for derived journal dates", async () => {
  const legacy = { id: "legacy", quote: "Quote", author: "", category: "Other", reflection: "", createdAt: "2026-12-11T23:15:00Z" };
  const saved = { activityHistory: [activity(3)], timeTrackThoughts: [legacy] };
  await assert.rejects(build(saved), /explicit browser timezone/);
  const payload = await build(saved, { timeZone: "Asia/Dhaka" });
  assert.equal(payload.rows.journal_entries[0].entry_date, date);
  assert.deepEqual(payload.rows.journal_entries[0].legacy_inspiration, legacy);
  assert.deepEqual(JSON.parse(payload.source.journal), [legacy]);
  assert.equal(payload.rows.activity_sessions[0].id, 3);
  assert.equal((await build(saved, { timeZone: "UTC" })).rows.journal_entries[0].entry_date, "2026-12-11");
});

test("fails closed for unsaved legacy goal dates, SQL-incompatible IDs, duplicate keys and broken planner pins", async () => {
  await assert.rejects(build({ timeTrack: { goals: [{ id: "legacy", title: "Read", completed: false }] } }), /no saved start date/);
  await assert.rejects(build({ timeTrack: { history: [activity("id\u0000")] } }), /lossless legacy encoding/);
  const saved = fixture();
  saved.timeTrackThoughts.entries.push(saved.timeTrackThoughts.entries[0]);
  await assert.rejects(build(saved), /Duplicate database keys/);
  const broken = fixture();
  broken.timeTrack.planner.plans[0].topPriorities = ["missing"];
  await assert.rejects(build(broken), /unresolved relationships/);
});

test("compares canonical JSON, legacy cloud identities and secondary planner uniqueness", async () => {
  assert.equal(canonicalJson({ b: 2, a: { c: 3 } }), canonicalJson({ a: { c: 3 }, b: 2 }));
  assert.notEqual(canonicalJson([1, 2]), canonicalJson([2, 1]));
  const payload = await build(fixture());
  const cloud = structuredClone(payload.rows);
  cloud.activity_sessions[1].session_key = "00000000-0000-4000-8000-000000000003";
  cloud.goals[0].title = "Cloud edit";
  cloud.planner_tasks[0].id = "cloud-task";
  cloud.journal_drafts = [];
  cloud.journal_entries[0].content = { content: cloud.journal_entries[0].content.content, type: "doc" };
  const report = Object.fromEntries(compareMigrationRows(payload, cloud).map((row) => [row.table, row]));
  assert.equal(report.activity_sessions.identical, 3);
  assert.equal(report.goals.conflicting, 1);
  assert.equal(report.planner_tasks.conflicting, 1);
  assert.equal(report.journal_drafts.new, 1);
  assert.equal(report.journal_entries.identical, 3);
  cloud.activity_sessions[0].session_key = "00000000-0000-4000-8000-000000000004";
  assert.equal(compareMigrationRows(payload, cloud).find(({ table }) => table === "activity_sessions").conflicting, 2);
});

function fakeClient(cloud, { user = owner, switchDuringRead = false, error = null } = {}) {
  const calls = [];
  let callback;
  let unsubscribed = false;
  const client = {
    auth: {
      async getUser() { return { data: { user: { id: user } }, error: null }; },
      onAuthStateChange(listener) {
        callback = listener;
        return { data: { subscription: { unsubscribe() { unsubscribed = true; } } } };
      },
    },
    from(table) {
      const call = { table, orders: [] };
      calls.push(call);
      return {
        select(fields) { call.fields = fields; return this; },
        eq(field, id) { call.filter = [field, id]; return this; },
        order(column) { call.orders.push(column); return this; },
        range(start, end) { call.range = [start, end]; return this; },
        abortSignal(signal) { call.signal = signal; return this; },
        then(resolve) {
          if (switchDuringRead) callback("SIGNED_IN", { user: { id: other } });
          return Promise.resolve({ data: cloud[table]?.slice(call.range[0], call.range[0] + 1) ?? [], error }).then(resolve);
        },
      };
    },
  };
  return { client, calls, stopped: () => unsubscribed };
}

test("preflight reads paginated owner rows only and sends no local record data", async () => {
  const payload = await build(fixture());
  const cloud = { journal_entries: payload.rows.journal_entries.map((row) => ({ ...row, user_id: owner })) };
  const fake = fakeClient(cloud);
  const report = await checkCloudMigration(fake.client, owner, payload);
  assert.equal(report.find(({ table }) => table === "journal_entries").identical, 3);
  assert.equal(fake.calls.filter(({ table }) => table === "journal_entries").length, 4);
  assert.ok(fake.calls.every(({ filter, orders }) => filter[0] === "user_id" && filter[1] === owner && orders.length));
  assert.ok(!JSON.stringify(fake.calls).includes("personal entry"));
  assert.ok(!JSON.stringify(fake.calls).includes(payload.fingerprint));
  assert.ok(fake.stopped());
});

test("preflight fails on owner mismatch, account switch, read errors or foreign rows", async () => {
  const payload = await build(fixture());
  const mismatched = fakeClient({}, { user: other });
  await assert.rejects(checkCloudMigration(mismatched.client, owner, payload), /could not be verified/);
  assert.equal(mismatched.calls.length, 0);
  assert.ok(mismatched.stopped());
  const switched = fakeClient({}, { switchDuringRead: true });
  await assert.rejects(checkCloudMigration(switched.client, owner, payload), /account changed/);
  assert.ok(switched.stopped());
  const foreign = fakeClient({ activity_sessions: [{ ...payload.rows.activity_sessions[0], user_id: other }] });
  await assert.rejects(checkCloudMigration(foreign.client, owner, payload), /did not match/);
  const failed = fakeClient({}, { error: { message: "Not available" } });
  await assert.rejects(checkCloudMigration(failed.client, owner, payload), /could not be read/);
});


test("cloud dashboard renders each imported model and retains history identity, ordering, revisions and legacy dates", async () => {
  const saved = fixture();
  saved.timeTrackThoughts.entries.push({ id: "old-inspiration", quote: "", author: "", category: "Other",
    reflection: "Preserved reflection", createdAt: "2026-12-11T23:15:00Z" });
  const { rows } = await build(saved, { timeZone: "Asia/Dhaka" });
  const { tracker, journal } = mapCloudDashboard(rows);
  assert.deepEqual(tracker.history.map(({ id }) => id), [7, "7", 7]);
  assert.equal(new Set(tracker.history.map(({ sessionKey }) => sessionKey)).size, 3);
  assert.equal(tracker.history[0].date, saved.timeTrack.history[0].date);
  assert.equal(tracker.session, null);
  assert.deepEqual(tracker.customActivities, saved.timeTrack.customActivities);
  assert.deepEqual(tracker.customGoalCategories, saved.timeTrack.customGoalCategories);
  assert.deepEqual(tracker.goals, saved.timeTrack.goals);
  assert.deepEqual(tracker.planner, saved.timeTrack.planner);
  assert.equal(journal.entries.length, 4);
  assert.deepEqual(journal.entries[0].content, saved.timeTrackThoughts.entries[0].content);
  assert.equal(journal.entries[0].favourite, true);
  assert.equal(journal.entries[3].date, date);
  assert.deepEqual(journal.entries[3].reflection, textDocument("Preserved reflection"));
  assert.deepEqual(journal.drafts, saved.timeTrackThoughts.drafts);
  assert.deepEqual(journal.notebookCategories, saved.timeTrackThoughts.notebookCategories);
  const navigation = activityHistoryNavigation(date, historic, {}, { earliest: "0000-01-01" });
  assert.equal(navigation.day, historic);
  assert.equal(navigation.next, "0000-03-01");
  rows.planner_tasks[0].plan_date = "2026-12-13";
  assert.throws(() => mapCloudDashboard(rows), /planner records/);
});

test("staging dashboard checks the destination, pages through the owner's rows, and rejects foreign data or cancellation", async () => {
  const projectRef = "ajclipommxqavvmltvuf";
  const fixtureRows = (await build(fixture())).rows;
  const rows = Object.fromEntries(Object.entries(fixtureRows).map(([table, records]) =>
    [table, records.map((row) => ({ ...row, user_id: owner }))]
  ));
  const connected = (records, options) => {
    const fake = fakeClient(records, options);
    fake.client.supabaseUrl = "https://" + projectRef + ".supabase.co";
    return fake;
  };
  const staging = { projectRef, origin: "http://localhost:3001" };
  const mock = connected(rows);
  const signal = new AbortController().signal;
  const cloud = await loadStagingDashboard(mock.client, owner, { ...staging, signal });
  assert.equal(cloud.recordCount, Object.values(rows).flat().length);
  assert.equal(cloud.journal.entries.length, 3);
  assert.equal(cloud.tracker.history.length, 3);
  assert.equal(mock.calls.filter(({ table }) => table === "activity_sessions").length, 4);
  assert.deepEqual([...new Set(mock.calls.map(({ table }) => table))], Object.keys(rows));
  assert.ok(mock.calls.every((call) => call.filter[1] === owner && call.signal === signal));
  assert.ok(mock.stopped());

  const blocked = connected(rows);
  await assert.rejects(loadStagingDashboard(blocked.client, owner, { ...staging, origin: "https://get-dayflow.vercel.app" }), /only on localhost/);
  await assert.rejects(loadStagingDashboard(blocked.client, owner, { ...staging, projectRef: "abcdefghijklmnopqrst" }), /only on localhost/);
  assert.equal(blocked.calls.length, 0);
  const mismatched = connected(rows, { user: other });
  await assert.rejects(loadStagingDashboard(mismatched.client, owner, staging), /could not be verified/);
  assert.equal(mismatched.calls.length, 0);
  const switched = connected(rows, { switchDuringRead: true });
  await assert.rejects(loadStagingDashboard(switched.client, owner, staging), /account changed/);
  rows.activity_sessions[0].user_id = other;
  const foreign = connected(rows);
  await assert.rejects(loadStagingDashboard(foreign.client, owner, staging), /did not match/);
  const controller = new AbortController();
  controller.abort();
  const cancelled = connected(rows);
  await assert.rejects(loadStagingDashboard(cancelled.client, owner, { ...staging, signal: controller.signal }), { name: "AbortError" });
  assert.equal(cancelled.calls.length, 0);
  assert.ok(cancelled.stopped());
});
