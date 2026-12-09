import assert from "node:assert/strict";
import test from "node:test";
import { createBackup, parseBackup, restoreBackup } from "../app/backup.js";
import { createGoal } from "../app/goal-model.js";
import { notesStorageKey } from "../app/notes-storage.js";
import {
  addPlannerHabit, archivePlannerHabit, carryPlannerTask, checkPlannerHabit, createPlan, defaultPlannerDate,
  deletePlan, deletePlannerTask, emptyPlanner, plannerMonthDays, plannerProgress, readPlanner, reflectionQuestions,
  reorderPlannerTask, savePlan, savePlannerTask, setPlannerTaskStatus, shiftPlannerMonth, toggleTopPriority,
} from "../app/planner-model.js";
import { readTracker, trackerStorageKey } from "../app/tracker.js";

process.env.TZ = "Asia/Dhaka";

const workday = "2026-12-07";
const nextDay = "2026-12-08";
const taskFields = { title: "Review my notes", description: "", priority: "High", startTime: "09:00", endTime: "10:00" };
const findPlan = (planner, day) => planner.plans.find((plan) => plan.date === day);

function taskPlan(ids = ["task"]) {
  return ids.reduce(
    (planner, id) => savePlannerTask(planner, workday, { ...taskFields, title: id }, id),
    createPlan(emptyPlanner(), workday)
  );
}

test("new plans default to tomorrow from 6 p.m. in Dhaka, including year rollover", () => {
  assert.equal(defaultPlannerDate(new Date("2026-12-07T11:59:59Z")), workday);
  assert.equal(defaultPlannerDate(new Date("2026-12-07T12:00:00Z")), nextDay);
  assert.equal(defaultPlannerDate(new Date("2026-12-31T17:30:00Z")), "2027-01-01");
  assert.equal(defaultPlannerDate(new Date("2026-12-31T18:30:00Z")), "2027-01-01");
});

test("calendar dates use Monday-first layouts and correctly handle leap years", () => {
  const days = plannerMonthDays("2028-02");
  assert.equal(days[0], "2028-01-31");
  assert.ok(days.includes("2028-02-29"));
  assert.equal(days.length % 7, 0);
  assert.equal(shiftPlannerMonth("2026-12", 1), "2027-01");
  assert.doesNotThrow(() => plannerMonthDays("9999-12"));
});

test("plans accept past and future dates, reject invalid dates, and support editing and deletion", () => {
  const original = createPlan(createPlan(emptyPlanner(), "2025-01-01"), "2028-02-29");
  assert.equal(createPlan(original, "2028-02-29"), original);
  assert.throws(() => createPlan(original, "2026-02-29"), /valid plan date/);
  const updated = savePlan(original, "2028-02-29", (plan) => ({ ...plan, intention: "Stay focused." }));
  assert.equal(findPlan(updated, "2028-02-29").intention, "Stay focused.");
  assert.equal(deletePlan(updated, "2028-02-29").plans.length, 1);
});

test("tasks support optional times, completion, editing, reordering and three pinned priorities", () => {
  let planner = taskPlan(["first", "second", "third", "fourth"]);
  planner = setPlannerTaskStatus(planner, workday, "first", "completed");
  planner = savePlannerTask(planner, workday, { ...taskFields, title: "Edited", startTime: "", endTime: "" }, "first", true);
  planner = reorderPlannerTask(planner, workday, "first", 1);
  assert.deepEqual(findPlan(planner, workday).tasks.map((task) => task.id), ["second", "first", "third", "fourth"]);
  assert.equal(findPlan(planner, workday).tasks[1].status, "completed");
  assert.equal(findPlan(planner, workday).tasks[1].title, "Edited");
  assert.throws(() => savePlannerTask(planner, workday, { ...taskFields, endTime: "07:00" }, "reversed"), /end time/);
  planner = ["first", "second", "third"].reduce((current, id) => toggleTopPriority(current, workday, id), planner);
  assert.throws(() => toggleTopPriority(planner, workday, "fourth"), /Remove a top priority/);
  planner = deletePlannerTask(planner, workday, "second");
  assert.deepEqual(findPlan(planner, workday).topPriorities, ["first", "third"]);
});

test("the dashboard counts all tasks and excludes cancelled ones from the completion rate", () => {
  let planner = taskPlan(["done", "waiting", "cancel"]);
  planner = setPlannerTaskStatus(planner, workday, "done", "completed");
  planner = setPlannerTaskStatus(planner, workday, "waiting", "postponed");
  planner = setPlannerTaskStatus(planner, workday, "cancel", "cancelled");
  const today = plannerProgress(planner, workday, "2026-12-09");
  assert.equal(today.tasks, 3);
  assert.equal(today.completed, 1);
  assert.equal(today.remaining, 1);
  assert.equal(today.percentage, 50);
  assert.equal(today.plannedDays, 1);
  assert.equal(today.elapsedDays, 3);
});

test("reusable habits require a manual check for each date and keep weekly completion", () => {
  let planner = addPlannerHabit(emptyPlanner(), "reading", "Reading", workday);
  assert.equal(plannerProgress(planner, workday, workday).habitsCompleted, 0);
  planner = checkPlannerHabit(planner, "reading", workday, true, workday);
  assert.equal(plannerProgress(planner, nextDay, nextDay).habitsCompleted, 0);
  assert.equal(plannerProgress(planner, nextDay, nextDay).habits[0].weekCompleted, 1);
  assert.equal(plannerProgress(planner, nextDay, nextDay).habits[0].weekTotal, 2);
  assert.throws(() => checkPlannerHabit(planner, "reading", nextDay, true, workday), /earlier date/);
  planner = checkPlannerHabit(planner, "reading", nextDay, true, nextDay);
  planner = checkPlannerHabit(planner, "reading", nextDay, false, nextDay);
  planner = archivePlannerHabit(planner, "reading", nextDay);
  assert.equal(plannerProgress(planner, "2026-12-09", "2026-12-09").habitsScheduled, 0);
  assert.equal(plannerProgress(planner, "2026-12-09", "2026-12-09").habits[0].weekCompleted, 1);
  assert.equal(plannerProgress(planner, "2026-12-09", "2026-12-09").habits[0].weekTotal, 2);
});

test("evening reflection answers can all be saved and individually edited", () => {
  const original = taskPlan();
  const reflection = Object.fromEntries(Object.keys(reflectionQuestions).map((key) => [key, "Answer: " + key]));
  const saved = savePlan(original, workday, (plan) => ({ ...plan, reflection }));
  const revised = savePlan(saved, workday, (plan) => ({ ...plan, reflection: { ...plan.reflection, learned: "Practice helps." } }));
  assert.deepEqual(findPlan(revised, workday).reflection, { ...reflection, learned: "Practice helps." });
});

test("carry-forward moves a postponed task once and safely creates its destination plan", () => {
  let planner = toggleTopPriority(taskPlan(), workday, "task");
  planner = setPlannerTaskStatus(planner, workday, "task", "postponed");
  assert.throws(() => carryPlannerTask(planner, workday, workday, "task"), /after the original plan/);
  const moved = carryPlannerTask(planner, workday, nextDay, "task");
  assert.deepEqual(findPlan(moved, workday).tasks, []);
  assert.deepEqual(findPlan(moved, workday).topPriorities, []);
  assert.deepEqual(findPlan(moved, nextDay).tasks.map(({ id, status }) => [id, status]), [["task", "pending"]]);
  assert.throws(() => carryPlannerTask(moved, workday, nextDay, "task"), /Only unfinished/);
  assert.throws(() => carryPlannerTask(setPlannerTaskStatus(moved, nextDay, "task", "completed"), nextDay, "2026-12-09", "task"), /Only unfinished/);
});

const originalGoal = createGoal("existing-goal", {
  title: "Study", description: "", category: "Education", type: "short", recurrence: "",
  targetValue: 1, unit: "tasks", customUnit: "", method: "manual", activity: "", startDate: workday, deadline: "",
});
const activity = { id: "existing-session", activity: "Study", date: workday + "T00:00:00Z", duration: 45 };
const note = { id: "existing-note", quote: "Keep going", author: "", reflection: "", favourite: false, category: "Motivation", createdAt: workday + "T00:00:00Z" };

function storage(planner) {
  const entries = new Map([
    [trackerStorageKey, JSON.stringify({ history: [activity], session: null, customActivities: [], goals: [originalGoal], planner })],
    [notesStorageKey, JSON.stringify([note])],
  ]);
  return {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => entries.set(key, value),
    removeItem: (key) => entries.delete(key),
  };
}

test("title-only tasks use defaults and renaming preserves legacy fields through backup and restore", () => {
  let planner = savePlannerTask(createPlan(emptyPlanner(), workday), workday, { title: "  Cooking  " }, "new");
  assert.deepEqual(findPlan(planner, workday).tasks[0], {
    id: "new", title: "Cooking", description: "", priority: "Medium", startTime: "", endTime: "", status: "pending",
  });
  assert.throws(() => savePlannerTask(planner, workday, { title: "  " }, "blank"), /Enter a task title/);

  planner = savePlannerTask(planner, workday, { ...taskFields, description: "Original details" }, "legacy");
  planner = setPlannerTaskStatus(planner, workday, "legacy", "completed");
  planner = toggleTopPriority(planner, workday, "legacy");
  const original = findPlan(planner, workday).tasks[1];
  const renamed = savePlannerTask(planner, workday, { title: "Review notes again" }, "legacy", true);
  assert.deepEqual(findPlan(renamed, workday).tasks[1], { ...original, title: "Review notes again" });
  assert.deepEqual(findPlan(renamed, workday).topPriorities, ["legacy"]);

  const destination = storage(emptyPlanner());
  restoreBackup(destination, parseBackup(JSON.stringify(createBackup(storage(renamed)))), "replace");
  assert.deepEqual(readTracker(destination.getItem(trackerStorageKey)).planner, renamed);
});

test("JSON backup round-trips the planner without changing saved activities, goals, and journal", () => {
  let planner = taskPlan();
  planner = addPlannerHabit(planner, "reading", "Reading", workday);
  planner = checkPlannerHabit(planner, "reading", workday, true, workday);
  planner = savePlan(planner, workday, (plan) => ({ ...plan, reflection: { ...plan.reflection, grateful: "A quiet evening." } }));
  const source = createBackup(storage(planner));
  const destination = storage(emptyPlanner());
  restoreBackup(destination, parseBackup(JSON.stringify(source)), "replace");
  const restored = readTracker(destination.getItem(trackerStorageKey));
  assert.deepEqual(restored.planner, planner);
  assert.deepEqual(restored.history, [activity]);
  assert.deepEqual(restored.goals, [originalGoal]);
  assert.deepEqual(JSON.parse(destination.getItem(notesStorageKey)), [note]);
});

test("older backups preserve the local planner, and merges keep moved task IDs unique", () => {
  const earlier = taskPlan();
  const moved = carryPlannerTask(earlier, workday, nextDay, "task");
  const destination = storage(moved);
  const legacy = createBackup(storage(undefined));
  delete legacy.data.tracker.planner;
  restoreBackup(destination, parseBackup(JSON.stringify(legacy)), "replace");
  assert.deepEqual(readTracker(destination.getItem(trackerStorageKey)).planner, moved);
  restoreBackup(destination, parseBackup(JSON.stringify(createBackup(storage(earlier)))), "merge");
  const merged = readPlanner(JSON.parse(destination.getItem(trackerStorageKey)).planner);
  assert.deepEqual(merged.plans.flatMap((plan) => plan.tasks.map((task) => [plan.date, task.id])), [[nextDay, "task"]]);
});

test("backup validation rejects duplicate tasks across dates", () => {
  const duplicate = createBackup(storage(taskPlan()));
  duplicate.data.tracker.planner.plans.push({ ...duplicate.data.tracker.planner.plans[0], date: nextDay });
  assert.throws(() => parseBackup(JSON.stringify(duplicate)), /invalid or missing/);
});
