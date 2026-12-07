import assert from "node:assert/strict";
import test from "node:test";
import { createBackup, parseBackup, restoreBackup } from "../app/backup.js";
import { deleteCustomGoalCategory, goalCategories, readGoalCategoryData, saveCustomGoalCategory } from "../app/goal-categories.js";
import { createGoal } from "../app/goal-model.js";
import { notesStorageKey } from "../app/notes-storage.js";
import { readTracker, trackerStorageKey } from "../app/tracker.js";

function goal(id, category) {
  return {
    ...createGoal(id, {
      title: "Finish writing", description: "", category, type: "short", recurrence: "",
      targetValue: 2, unit: "tasks", customUnit: "", method: "manual", activity: "",
      startDate: "2026-12-01", deadline: "",
    }),
    entries: [{ date: "2026-12-02", quantity: 1, unit: "tasks" }],
  };
}

const activity = { id: "session", activity: "Study", duration: 60, date: "2026-12-06T02:00:00Z" };
const note = { id: "note", quote: "Keep going", author: "", reflection: "", category: "Motivation", favourite: false, createdAt: "2026-12-06T02:01:00Z" };

function memoryStorage(tracker) {
  const values = new Map([
    [trackerStorageKey, JSON.stringify({ history: [activity], session: null, customActivities: [], ...tracker })],
    [notesStorageKey, JSON.stringify([note])],
  ]);
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
}

test("adds a normalized category and rejects capitalization, spacing, and built-in duplicates", () => {
  assert.deepEqual(goalCategories, ["Education", "Career", "Health & Fitness", "Personal Development", "Finance", "Other"]);
  const data = saveCustomGoalCategory({ customGoalCategories: [], goals: [] }, "  Side   Projects ");
  assert.deepEqual(data.customGoalCategories, ["Side Projects"]);
  assert.throws(() => saveCustomGoalCategory(data, "side PROJECTS"), /already exists/);
  assert.throws(() => saveCustomGoalCategory(data, " health  & fitness "), /already exists/);
  assert.throws(() => saveCustomGoalCategory(data, "  "), /category name/);
});

test("renames assigned categories while preserving goal progress and archived goals", () => {
  const data = {
    customGoalCategories: ["Writing", "Ideas"],
    goals: [goal("first", "Writing"), { ...goal("second", "Writing"), state: "archived", pauses: [{ start: 0, end: null }] }, goal("third", "Ideas")],
  };
  assert.throws(() => saveCustomGoalCategory(data, "ideas", "Writing"), /already exists/);
  const renamed = saveCustomGoalCategory(data, "WRITING", "Writing");
  assert.deepEqual(renamed.customGoalCategories, ["WRITING", "Ideas"]);
  assert.deepEqual(renamed.goals, [
    { ...data.goals[0], category: "WRITING" },
    { ...data.goals[1], category: "WRITING" },
    data.goals[2],
  ]);
});

test("protects built-ins and requires a valid reassignment before deleting a category in use", () => {
  const data = { customGoalCategories: ["Writing", "Ideas"], goals: [goal("first", "Writing")] };
  assert.throws(() => deleteCustomGoalCategory(data, "Education", "Other"), /Only custom/);
  for (const destination of [undefined, "Writing", "Unknown"]) {
    assert.throws(() => deleteCustomGoalCategory(data, "Writing", destination), /Choose another category/);
  }
  assert.deepEqual(deleteCustomGoalCategory(data, "Ideas").goals, data.goals);
  assert.deepEqual(deleteCustomGoalCategory(data, "Writing", "Ideas"), {
    customGoalCategories: ["Ideas"],
    goals: [{ ...data.goals[0], category: "Ideas" }],
  });
});

test("reads legacy categories, recovers missing names, and canonicalizes equivalent labels", () => {
  assert.deepEqual(readTracker(JSON.stringify({ goals: [goal("first", "Education")] })).customGoalCategories, []);
  assert.deepEqual(readGoalCategoryData(["  Study Groups ", "study groups"], [
    goal("first", "STUDY   GROUPS"), goal("second", "Recovery"),
  ]), {
    customGoalCategories: ["Study Groups", "Recovery"],
    goals: [goal("first", "Study Groups"), goal("second", "Recovery")],
  });
});

test("exports custom categories and restores goals, categories, activities, and journal entries", () => {
  const tracker = { customGoalCategories: ["Writing", "Unused"], goals: [goal("first", "Writing")] };
  const backup = parseBackup(JSON.stringify(createBackup(memoryStorage(tracker))));
  assert.deepEqual(backup.data.tracker.customGoalCategories, tracker.customGoalCategories);
  const destination = memoryStorage({ customGoalCategories: ["Previous"], goals: [] });
  restoreBackup(destination, backup, "replace");
  const restored = readTracker(destination.getItem(trackerStorageKey));
  assert.deepEqual(restored.customGoalCategories, tracker.customGoalCategories);
  assert.deepEqual(restored.goals, tracker.goals);
  assert.deepEqual(restored.history, [activity]);
  assert.deepEqual(JSON.parse(destination.getItem(notesStorageKey)), [note]);
});

test("merge deduplicates names and old backups without categories keep local categories", () => {
  const current = memoryStorage({ customGoalCategories: ["Writing"], goals: [goal("local", "Writing")] });
  const incoming = createBackup(memoryStorage({ customGoalCategories: ["WRITING", "Projects"], goals: [goal("remote", "WRITING")] }));
  restoreBackup(current, parseBackup(JSON.stringify(incoming)), "merge");
  let restored = readTracker(current.getItem(trackerStorageKey));
  assert.deepEqual(restored.customGoalCategories, ["Writing", "Projects"]);
  assert.deepEqual(restored.goals, [goal("local", "Writing"), goal("remote", "Writing")]);

  const legacy = createBackup(memoryStorage({ goals: [goal("legacy", "Education")] }));
  delete legacy.data.tracker.customGoalCategories;
  restoreBackup(current, parseBackup(JSON.stringify(legacy)), "replace");
  restored = readTracker(current.getItem(trackerStorageKey));
  assert.deepEqual(restored.customGoalCategories, ["Writing", "Projects"]);
  assert.deepEqual(restored.goals, [goal("legacy", "Education")]);
});

test("backup import rejects duplicate, blank, or protected custom categories", () => {
  const backup = createBackup(memoryStorage({ customGoalCategories: [], goals: [] }));
  for (const invalid of [["Writing", " writing "], ["  "], ["education"], [null]]) {
    backup.data.tracker.customGoalCategories = invalid;
    assert.throws(() => parseBackup(JSON.stringify(backup)), /invalid or missing/);
  }
});
