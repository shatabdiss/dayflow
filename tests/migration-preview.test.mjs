import assert from "node:assert/strict";
import test from "node:test";
import { buildMigrationPreview, captureMigrationSource } from "../app/migration-preview-model.js";
import { createGoal } from "../app/goal-model.js";
import { textDocument } from "../app/journal-model.js";

const date = "2026-12-12";
const timestamp = date + "T12:00:00Z";
const session = (id) => ({ id, activity: "Study", duration: 45, date: timestamp });
const journalEntry = (id, type) => ({
  id, type, date, createdAt: timestamp, updatedAt: timestamp, content: textDocument("Saved writing"),
  favourite: true,
  ...(type === "diary" ? { mood: "" } : {}),
  ...(type === "notebook" ? { category: "" } : {}),
  ...(type === "inspiration" ? { category: "Motivation", author: "", reflection: textDocument() } : {}),
});
const task = (id) => ({ id, title: "Read", description: "", priority: "Medium", startTime: "", endTime: "", status: "pending" });
const habit = (id) => ({ id, title: "Read", startDate: date, endDate: "" });
const plan = (taskId) => ({
  date, intention: "",
  reflection: { accomplished: "Read", unexpected: "", learned: "", grateful: "", improve: "" },
  tasks: [task(taskId)], topPriorities: [taskId],
});
const goal = () => createGoal("goal-1", {
  title: "Read", description: "", category: "Education", type: "recurring", recurrence: "daily",
  targetValue: 1, unit: "books", customUnit: "", method: "manual", activity: "", startDate: date, deadline: "",
});
const period = { key: "daily:" + date, start: date, end: date, automatic: 0, manual: 1, target: 1, unit: "books", completed: true };

function preview(values = {}) {
  const entries = Object.entries(values).map(([key, value]) => [key, JSON.stringify(value)]);
  const storage = new Map(entries);
  const reads = [];
  const source = captureMigrationSource({
    getItem(key) {
      reads.push(key);
      return storage.get(key) ?? null;
    },
  });
  const result = buildMigrationPreview(source);
  assert.deepEqual([...storage], entries);
  return { ...result, reads, row: (label) => result.rows.find((row) => row.label === label) };
}

test("counts all saved sections, related records, and deferred timers without writing or reading auth keys", () => {
  const result = preview({
    timeTrack: {
      history: [session(123)],
      session: { activity: "Study", startTime: timestamp, running: false, elapsedBefore: 0 },
      customActivities: ["Reading"],
      goals: [{ ...goal(), entries: [{ date, quantity: 1, unit: "books" }], history: [period] }],
      customGoalCategories: ["Language practice"],
      planner: { plans: [plan("task-1")], habits: [habit("habit-1")], checks: [{ habitId: "habit-1", date, completed: false }] },
    },
    timeTrackThoughts: {
      entries: ["diary", "notebook", "inspiration"].map((type) => journalEntry(type, type)),
      drafts: [{ id: "draft", entryId: null, baseRevision: null, fields: { type: "diary", date, mood: "", content: textDocument() }, updatedAt: timestamp }],
      notebookCategories: ["Class notes"],
    },
  });
  assert.deepEqual(result.reads, ["timeTrack", "timeTrackThoughts"]);
  assert.equal(result.row("Active timer").deferred, 1);
  assert.equal(result.row("Unclassified journal entries").found, 0);
  assert.ok(result.rows.filter(({ label }) => !["Active timer", "Unclassified journal entries"].includes(label))
    .every(({ ready }) => ready === 1));
  assert.deepEqual(result.issues.map(({ status }) => status), ["deferred"]);
});

test("reads original activity and Inspiration formats only when the current store is absent", () => {
  const result = preview({
    activityHistory: [session(123), session("123")],
    timeTrackThoughts: [{ id: "old", quote: "Remember", author: "", reflection: "", category: "Other", createdAt: timestamp }],
  });
  assert.equal(result.row("Activity sessions").review, 2);
  assert.equal(result.row("Inspiration entries").ready, 1);
  assert.ok(result.issues.some(({ message }) => message.includes("numeric and a text ID")));
  assert.equal(preview({ timeTrack: {}, activityHistory: [session(123)] }).row("Activity sessions").found, 0);
});

test("flags duplicate rows, invalid data, and broken references while retaining other record counts", () => {
  const result = preview({
    timeTrack: {
      history: [session("same"), session("same"), { ...session("invalid"), date: "2026-02-30T12:00:00Z" }],
      customActivities: ["Study", " study "],
      customGoalCategories: ["Languages", "Languages  "],
      goals: [{ ...goal(), entries: [{ date, unit: "books", quantity: 1 }, { date, unit: "books", quantity: 3 }], history: [period, period] }],
      planner: {
        plans: [plan("same-task"), plan("same-task")], habits: [habit("h1"), habit("h2")],
        checks: [{ habitId: "missing", date, completed: false }],
      },
    },
    timeTrackThoughts: {
      entries: [journalEntry("shared", "diary"), journalEntry("shared", "notebook"), { ...journalEntry("bad", "diary"), title: "bad\u0000text" }],
      drafts: [],
      notebookCategories: [],
    },
  });
  assert.equal(result.row("Activity sessions").invalid, 1);
  assert.equal(result.row("Activity sessions").review, 2);
  assert.equal(result.row("Custom activities").review, 2);
  assert.equal(result.row("Custom goal categories").review, 2);
  assert.equal(result.row("Manual goal progress").review, 2);
  assert.equal(result.row("Goal history periods").review, 2);
  assert.equal(result.row("Planner days").review, 2);
  assert.equal(result.row("Planner tasks").review, 2);
  assert.equal(result.row("Habits").ready, 2);
  assert.equal(result.row("Habit checks").invalid, 1);
  assert.equal(result.row("Diary entries").invalid, 1);
  assert.equal(result.row("Notebook entries").review, 1);
  assert.ok(result.issues.some(({ message }) => message.includes("Duplicate task ID")));
  assert.ok(result.issues.some(({ message }) => message.includes("referenced habit")));
});

test("retains legacy goal history and schema-compatible year-zero dates for review", () => {
  const historic = "0000-02-29";
  const result = preview({
    timeTrack: {
      history: [{ ...session(1), date: historic + "T09:00:00Z" }],
      goals: [{
        ...goal(), startDate: historic, entries: [{ date: historic, unit: " ", quantity: 1 }],
        history: [{ ...period, key: "daily:legacy:" + historic, start: historic, end: historic }],
      }],
    },
    timeTrackThoughts: [ { ...journalEntry("diary", "diary"), date: historic } ],
  });
  assert.equal(result.row("Activity sessions").ready, 1);
  assert.equal(result.row("Diary entries").ready, 1);
  assert.equal(result.row("Manual goal progress").ready, 1);
  assert.equal(result.row("Goal history periods").review, 1);
});

test("reports unreadable storage alongside available data and handles invalid nested records", () => {
  const raw = {
    timeTrack: JSON.stringify({ goals: [null, { ...goal(), entries: [null, 1], history: ["bad"] }], planner: { plans: [null], habits: [null], checks: [null] } }),
    timeTrackThoughts: "{bad",
  };
  const report = buildMigrationPreview(captureMigrationSource({ getItem: (key) => raw[key] ?? null }));
  assert.ok(report.issues.some(({ message }) => message.includes("not valid JSON")));
  assert.equal(report.rows.find(({ label }) => label === "Manual goal progress").invalid, 2);

  const blocked = buildMigrationPreview(captureMigrationSource({ getItem() { throw new Error("blocked"); } }));
  assert.equal(blocked.issues.length, 2);
  assert.ok(blocked.rows.every(({ found }) => found === 0));
});
