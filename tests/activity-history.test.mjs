import assert from "node:assert/strict";
import test from "node:test";
import { activityHistoryNavigation, filterActivityHistory, summarizeActivityDay } from "../app/activity-history-model.js";
import { createBackup, parseBackup, restoreBackup } from "../app/backup.js";
import { historyToCsv, readTracker, trackerStorageKey } from "../app/tracker.js";

process.env.TZ = "Asia/Dhaka";

const today = "2026-12-08";
const yesterday = "2026-12-07";
const dayBefore = "2026-12-06";
const noFilter = { startDate: "", endDate: "" };
const session = (id, date, duration) => ({ id, date, duration, activity: "Other", description: "Outing" });
const records = [
  session("at-midnight", "2026-12-07T18:00:00Z", 40),
  session("yesterday-final", "2026-12-07T17:59:59Z", 200),
  session("tomorrow", "2026-12-08T18:00:00Z", 500),
  session("older", "2026-12-06T12:00:00Z", 90),
  session("today-later", "2026-12-08T02:30:00Z", 80),
  session("yesterday-earlier", "2026-12-07T03:00:00Z", 160),
];

test("summarizes and sorts one local start date without mutating records", () => {
  const original = structuredClone(records);
  const summary = summarizeActivityDay(records, today);
  assert.deepEqual(summary.sessions.map(({ id }) => id), ["today-later", "at-midnight"]);
  assert.equal(summary.duration, 120);
  assert.equal(summarizeActivityDay(records, yesterday).duration, 360);
  assert.equal(summarizeActivityDay(records, dayBefore).duration, 90);
  assert.deepEqual(summarizeActivityDay(records, "2026-12-05"), { sessions: [], duration: 0 });
  assert.deepEqual(records, original);
});

test("navigation steps through empty calendar dates and stops at today", () => {
  const view = activityHistoryNavigation(today, "", noFilter);
  assert.deepEqual(view, { day: today, previous: yesterday, next: "", canReturnToday: false });
  assert.deepEqual(activityHistoryNavigation(today, yesterday, noFilter), {
    day: yesterday, previous: dayBefore, next: today, canReturnToday: true,
  });
  const empty = activityHistoryNavigation(today, "2026-12-05", noFilter);
  assert.equal(empty.previous, "2026-12-04");
  assert.equal(empty.next, dayBefore);
  assert.equal(activityHistoryNavigation(today, "2026-12-09", noFilter).day, today);
  assert.equal(activityHistoryNavigation("2028-03-01", "", noFilter).previous, "2028-02-29");
});

test("navigation clamps to filter bounds and excludes future-only and invalid ranges", () => {
  const range = { startDate: dayBefore, endDate: yesterday };
  assert.deepEqual(activityHistoryNavigation(today, "", range), {
    day: yesterday, previous: dayBefore, next: "", canReturnToday: false,
  });
  assert.deepEqual(activityHistoryNavigation(today, "2026-12-01", range), {
    day: dayBefore, previous: "", next: yesterday, canReturnToday: false,
  });
  assert.equal(activityHistoryNavigation(today, yesterday, { startDate: "", endDate: "2026-12-10" }).next, today);
  assert.equal(activityHistoryNavigation(today, "", { startDate: "2026-12-09", endDate: "" }), null);
  assert.equal(activityHistoryNavigation(today, "", { startDate: "2026-02-30", endDate: "" }), null);
});

test("uses inclusive local dates for full and open-ended filters and rejects reversed or invalid dates", () => {
  const filter = (range) => filterActivityHistory(records, { ...noFilter, ...range });
  assert.equal(filter({}).records, records);
  assert.deepEqual(filter({ startDate: today, endDate: today }).records.map(({ id }) => id), ["at-midnight", "today-later"]);
  assert.deepEqual(filter({ endDate: yesterday }).records.map(({ id }) => id), ["yesterday-final", "older", "yesterday-earlier"]);
  assert.deepEqual(filter({ startDate: today }).records.map(({ id }) => id), ["at-midnight", "tomorrow", "today-later"]);
  assert.deepEqual(filter({ startDate: today, endDate: yesterday }), { records: [], invalidRange: true });
  assert.equal(filter({ startDate: "2026-02-30" }).invalidRange, true);
});

test("editing moves a session to its new day and deleting it updates the day’s totals", () => {
  const edited = records.map((record) => record.id === "older"
    ? { ...record, date: "2026-12-08T06:00:00Z", duration: 50 }
    : record);
  const todaySummary = summarizeActivityDay(edited, today);
  assert.equal(todaySummary.sessions[0].id, "older");
  assert.equal(todaySummary.duration, 170);
  assert.deepEqual(summarizeActivityDay(edited, dayBefore), { sessions: [], duration: 0 });
  const removed = summarizeActivityDay(edited.filter(({ id }) => id !== "older"), today);
  assert.equal(removed.sessions.length, 2);
  assert.equal(removed.duration, 120);
});

test("CSV keeps its original columns and reflects either the complete or filtered history", () => {
  const header = "Activity Name,Category,Description,Start Time,End Time,Duration";
  const all = historyToCsv(filterActivityHistory(records, noFilter).records).trimEnd().split("\r\n");
  const filtered = historyToCsv(filterActivityHistory(records, { startDate: today, endDate: today }).records).trimEnd().split("\r\n");
  assert.equal(all.length, 7);
  assert.equal(all[0], header);
  assert.equal(filtered[0], header);
  assert.equal(filtered.length, 3);
  assert.equal(filtered[1], '"Outing","Other","Outing","2026-12-07T18:00:00.000Z","","00:00:40"');
});

function storage(history) {
  const values = new Map([[trackerStorageKey, JSON.stringify({ history, session: null, customActivities: [] })]]);
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
}

test("daily navigation and CSV filtering leave all 13 records available for backup and restore", () => {
  const thirteen = [...records, ...Array.from({ length: 7 }, (_, index) =>
    session("extra-" + index, "2026-12-06T12:00:00Z", 10 + index))];
  const source = storage(thirteen);
  const snapshot = source.getItem(trackerStorageKey);
  const filtered = filterActivityHistory(readTracker(snapshot).history, { startDate: today, endDate: today });
  summarizeActivityDay(filtered.records, today);
  historyToCsv(filtered.records);
  assert.equal(source.getItem(trackerStorageKey), snapshot);
  const backup = parseBackup(JSON.stringify(createBackup(source)));
  const destination = storage([]);
  restoreBackup(destination, backup, "replace");
  assert.deepEqual(readTracker(destination.getItem(trackerStorageKey)).history, thirteen);
});
