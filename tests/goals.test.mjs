import assert from "node:assert/strict";
import test from "node:test";
import { createBackup, parseBackup, restoreBackup } from "../app/backup.js";
import { createGoal } from "../app/goal-model.js";
import { goalActivityOptions, goalProgress } from "../app/goal-progress.js";
import { readTracker, trackerStorageKey } from "../app/tracker.js";

const goalFields = {
  title: "Exercise", description: "", category: "Health & Fitness",
  type: "recurring", recurrence: "daily", targetValue: 2, unit: "sessions", customUnit: "",
  method: "automatic", activity: "Exercise", startDate: "2026-12-01", deadline: "",
};

function goal(fields = {}) {
  return createGoal("exercise", { ...goalFields, ...fields });
}

function session(id, day, fields = {}) {
  return { id, activity: "Exercise", date: day + "T09:00:00+06:00", duration: 1800, ...fields };
}

function withPeriodUpdates(goal, view) {
  const periods = new Map(goal.history.map((period) => [period.key, period]));
  for (const period of view.periodUpdates) periods.set(period.key, period);
  return { ...goal, history: [...periods.values()] };
}

function memoryStorage(tracker) {
  const values = new Map([[trackerStorageKey, JSON.stringify({
    history: [], session: null, customActivities: [], ...tracker,
  })]]);
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
}

// These fixtures use Dhaka time. Set it explicitly for deterministic boundaries.
process.env.TZ = "Asia/Dhaka";

for (const [recurrence, previousDay, nextDay] of [
  ["daily", "2026-12-06", "2026-12-07"],
  ["weekly", "2026-12-06", "2026-12-07"],
  ["monthly", "2026-12-31", "2027-01-01"],
]) {
  test(`late sessions credit the closed ${recurrence} period exactly once`, () => {
    const original = goal({ recurrence });
    const existing = session("morning", previousDay);
    const late = session("late", previousDay, {
      date: previousDay + "T23:45:00+06:00",
      endTime: nextDay + "T00:15:00+06:00",
    });
    const closed = withPeriodUpdates(original, goalProgress(original, [existing], nextDay));
    assert.equal(closed.history[0].automatic, 1);

    const all = [late, existing, late];
    const updated = goalProgress(closed, all, nextDay);
    assert.equal(updated.history[0].automatic, 2);
    assert.equal(updated.current.automatic, 0);
    assert.equal(updated.periodUpdates.length, 1);

    const saved = withPeriodUpdates(closed, updated);
    const refreshed = goalProgress(saved, all, nextDay);
    assert.equal(refreshed.history[0].automatic, 2);
    assert.equal(refreshed.periodUpdates.length, 0);
  });
}

test("a late hybrid session displaces only overlapping manual credit", () => {
  const day = "2026-12-06";
  const original = {
    ...goal({ method: "hybrid", unit: "minutes", targetValue: 45 }),
    entries: [{ date: day, unit: "time", quantity: 45 }],
  };
  const first = session("first", day);
  const late = session("late", day);
  const open = goalProgress(original, [first], day).current;
  const completed = { ...original, history: [{ ...open, completed: true }] };

  const view = goalProgress(completed, [late, first], "2026-12-07");
  assert.equal(view.history[0].automatic, 60);
  assert.equal(view.history[0].manual, 0);
  assert.equal(view.history[0].completed, true);
});

test("existing snapshots without session IDs reconcile retained source records without resetting history", () => {
  const day = "2026-12-06";
  const original = goal();
  const baseline = { key: "daily:" + day, start: day, end: day, automatic: 1, manual: 0, target: 2, unit: "sessions", completed: false };
  const legacy = { ...original, history: [baseline] };
  const first = session("first", day);
  const late = session("late", day);
  const migrated = goalProgress(legacy, [late, first], "2026-12-07");
  assert.equal(migrated.history[0].automatic, 2);
  const saved = withPeriodUpdates(legacy, migrated);
  assert.equal(goalProgress(saved, [], "2026-12-07").history[0].automatic, 2);
  assert.equal(goalProgress(saved, [first, late], "2026-12-07").periodUpdates.length, 0);
});

test("closed periods preserve credit for removed activity and count a newly saved activity separately", () => {
  const day = "2026-12-06";
  const original = goal();
  const first = session("removed", day);
  const closed = withPeriodUpdates(original, goalProgress(original, [first], "2026-12-07"));
  const result = goalProgress(closed, [session("late", day)], "2026-12-07");
  assert.equal(result.history[0].automatic, 2);
  assert.equal(goalProgress(closed, [session("removed", "2026-12-07")], "2026-12-07").current.automatic, 0);
});

test("a late session on an already credited day adds no second day", () => {
  const day = "2026-12-06";
  const original = goal({ unit: "days" });
  const first = session("first", day);
  const closed = withPeriodUpdates(original, goalProgress(original, [first], "2026-12-07"));
  const result = goalProgress(closed, [session("late", day), first], "2026-12-07");
  assert.equal(result.history[0].automatic, 1);
});

test("the activity picker recognizes custom and legacy Other names without reclassifying built-in descriptions", () => {
  const day = "2026-12-06";
  const history = [
    session("a", day, { activity: "Other", description: "  outing " }),
    session("b", day, { activity: "Other", category: "Other", description: "OUTING" }),
    session("c", day, { activity: "Yoga", category: "Work", description: "stretching" }),
    session("d", day, { activity: "Other", description: "Study" }),
  ];
  assert.deepEqual(goalActivityOptions(["Exercise", "Outing"], history),
    ["Study", "Work", "Cooking", "Cleaning", "Organizing", "Exercise", "Outing", "Yoga", "Other"]);
  assert.equal(goalProgress(goal({ activity: "Outing" }), history, day).current.automatic, 2);
  assert.equal(goalProgress(goal({ activity: "Yoga" }), history, day).current.automatic, 1);
  assert.equal(goalProgress(goal({ activity: "Study" }), history, day).current.automatic, 0);
  assert.equal(goalProgress(goal({ activity: "Study" }), [
    session("legacy-study", day, { activity: "Other", description: "Study" }),
  ], day).current.automatic, 0);
  assert.ok(goalActivityOptions([], history).includes("outing"));
});

test("backups accept valid snapshots and reject impossible completions, dates and period ranges", () => {
  const day = "2026-12-06";
  const original = goal({ recurrence: "weekly" });
  const view = goalProgress(original, [session("first", day), session("second", day)], day);
  const finished = { ...original, history: [{ ...view.current, completed: true }] };
  const valid = createBackup(memoryStorage({ goals: [finished] }));
  assert.deepEqual(parseBackup(JSON.stringify(valid)).data.tracker.goals, [finished]);

  for (const corrupt of [
    (tracker) => { tracker.goals[0].history[0].automatic = 0; },
    (tracker) => { tracker.goals[0].history[0].end = "2026-12-05"; },
    (tracker) => { tracker.goals[0].history[0].key = "weekly:bad:2026-11-30"; },
    (tracker) => { tracker.goals[0].history[0].sessionCredits.days[0].date = "2026-12-07"; },
    (tracker) => { tracker.goals[0].startDate = "2026-02-30"; },
    (tracker) => { tracker.history = [session("bad-date", "2026-02-30")]; },
  ]) {
    const broken = structuredClone(valid);
    corrupt(broken.data.tracker);
    assert.throws(() => parseBackup(JSON.stringify(broken)), /invalid or missing/);
  }
});

test("valid older goal snapshots still restore, and older backups without goals preserve them", () => {
  const oldGoal = goal();
  oldGoal.history = [{
    key: "daily:2026-12-06", start: "2026-12-06", end: "2026-12-06",
    automatic: 2, manual: 0, target: 2, unit: "sessions", completed: true,
  }];
  const storage = memoryStorage({});
  const legacy = createBackup(memoryStorage({ goals: [oldGoal] }));
  restoreBackup(storage, parseBackup(JSON.stringify(legacy)), "replace");
  const older = structuredClone(legacy);
  delete older.data.tracker.goals;
  restoreBackup(storage, parseBackup(JSON.stringify(older)), "replace");
  assert.deepEqual(readTracker(storage.getItem(trackerStorageKey)).goals, [oldGoal]);
});
