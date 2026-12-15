import { validGoalCategoryName } from "./goal-categories.js";

export const goalTypes = { short: "Short-term", long: "Long-term", recurring: "Recurring" };
export const trackingMethods = { manual: "Manual", automatic: "Automatic", hybrid: "Hybrid" };
export const recurrenceLabels = { daily: "Daily", weekly: "Weekly (Monday–Sunday)", monthly: "Monthly" };
export const goalUnits = ["hours", "minutes", "sessions", "days", "tasks", "books", "custom"];

export function localDate(timestamp = Date.now()) {
  const date = new Date(timestamp);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

function calendarDate(date) {
  return new Date(date + "T00:00:00Z");
}

function dateKey(date) {
  return date.toISOString().slice(0, 10);
}

export function isCalendarDate(date) {
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const parsed = calendarDate(date);
  return Number.isFinite(parsed.getTime()) && dateKey(parsed) === date;
}

export function goalPeriod(goal, day) {
  if (goal.type !== "recurring") return { key: "once", start: goal.startDate, end: "" };

  // Use UTC arithmetic on local calendar dates so DST cannot shift period boundaries.
  const start = calendarDate(day);
  if (goal.recurrence === "weekly") start.setUTCDate(start.getUTCDate() - (start.getUTCDay() + 6) % 7);
  if (goal.recurrence === "monthly") start.setUTCDate(1);

  const end = new Date(start);
  if (goal.recurrence === "weekly") end.setUTCDate(end.getUTCDate() + 6);
  if (goal.recurrence === "monthly") {
    end.setUTCMonth(end.getUTCMonth() + 1, 0);
  }
  return { key: goal.recurrence + ":" + dateKey(start), start: dateKey(start), end: dateKey(end) };
}

export function unitLabel(goal) {
  return goal.unit === "custom" ? goal.customUnit : goal.unit;
}

export function measurementKey(goal) {
  if (goal.unit === "minutes" || goal.unit === "hours") return "time";
  return goal.unit === "custom" ? "custom:" + goal.customUnit.toLowerCase() : goal.unit;
}

export function validQuantity(value) {
  return Number.isFinite(value) && value >= 0 && value <= Number.MAX_SAFE_INTEGER;
}

function isUniqueList(entries, valid, key) {
  return Array.isArray(entries) && entries.every(valid) && new Set(entries.map(key)).size === entries.length;
}

export function validGoalFields(goal) {
  return typeof goal.title === "string" && goal.title.trim().length > 0 &&
    typeof goal.description === "string" &&
    validGoalCategoryName(goal.category) &&
    Object.hasOwn(goalTypes, goal.type) &&
    (goal.type === "recurring" ? Object.hasOwn(recurrenceLabels, goal.recurrence) : goal.recurrence === "") &&
    goalUnits.includes(goal.unit) &&
    typeof goal.customUnit === "string" && (goal.unit !== "custom" || goal.customUnit.trim().length > 0) &&
    validQuantity(goal.targetValue) && goal.targetValue > 0 &&
    Object.hasOwn(trackingMethods, goal.method) && typeof goal.activity === "string" &&
    isCalendarDate(goal.startDate) && (goal.deadline === "" || (isCalendarDate(goal.deadline) && goal.deadline >= goal.startDate));
}

export function reachedTarget(progress) {
  const actual = progress.automatic + progress.manual;
  return actual >= progress.target || progress.target - actual <= progress.target * Number.EPSILON * 16;
}

function validPeriodRange(snapshot) {
  if (!snapshot.end) return snapshot.key === "once";
  const recurrence = snapshot.key.split(":")[0];
  if (!Object.hasOwn(recurrenceLabels, recurrence)) return false;
  const expected = goalPeriod({ type: "recurring", recurrence }, snapshot.start);
  return snapshot.key === expected.key && snapshot.start === expected.start && snapshot.end === expected.end;
}

function validSessionCredits(credits, snapshot) {
  const rule = credits?.rule;
  if (!rule || !snapshot.end || !Object.hasOwn(trackingMethods, rule.method) || !goalUnits.includes(rule.unit) ||
      typeof rule.activity !== "string" || !isCalendarDate(rule.startDate) ||
      !(rule.deadline === "" || (isCalendarDate(rule.deadline) && rule.deadline >= rule.startDate))) return false;

  if (!isUniqueList(credits.days, (day) => isCalendarDate(day?.date) && day.date >= snapshot.start &&
      day.date <= snapshot.end && validQuantity(day.automatic) && validQuantity(day.manual) &&
      Array.isArray(day.ids) && day.ids.every((id) => typeof id === "string"), (day) => day.date)) return false;
  const ids = credits.days.flatMap((day) => day.ids);
  return new Set(ids).size === ids.length;
}

export function validSnapshot(snapshot, strict) {
  return typeof snapshot?.key === "string" && isCalendarDate(snapshot.start) &&
    (snapshot.end === "" || (isCalendarDate(snapshot.end) && snapshot.start <= snapshot.end)) &&
    (snapshot.end === "" ? snapshot.key === "once" : /^(daily|weekly|monthly):/.test(snapshot.key) && snapshot.key.endsWith(":" + snapshot.start)) &&
    validQuantity(snapshot.automatic) && validQuantity(snapshot.manual) &&
    validQuantity(snapshot.target) && snapshot.target > 0 &&
    typeof snapshot.unit === "string" && snapshot.unit.trim().length > 0 &&
    typeof snapshot.completed === "boolean" &&
    (snapshot.sessionCredits === undefined || validSessionCredits(snapshot.sessionCredits, snapshot)) &&
    (!strict || (validPeriodRange(snapshot) && (!snapshot.completed || reachedTarget(snapshot))));
}

export function validManualEntry(entry) {
  return isCalendarDate(entry?.date) && typeof entry.unit === "string" && entry.unit.length > 0 &&
    validQuantity(entry.quantity) && entry.quantity > 0 && (entry.unit !== "days" || entry.quantity === 1);
}

function validPause(pause) {
  return validQuantity(pause?.start) &&
    (pause.end === null || (validQuantity(pause.end) && pause.end >= pause.start));
}

function validLegacyGoal(goal) {
  const target = goal.target;
  return typeof goal.completed === "boolean" && (target == null || (
    typeof target.activity === "string" && target.activity.trim().length > 0 &&
    (target.period === "daily" || target.period === "weekly") &&
    Number.isInteger(target.minutes) && target.minutes > 0 &&
    target.minutes <= (target.period === "weekly" ? 10080 : 1440)
  ));
}

function validGoal(goal, strict = false) {
  if (typeof goal?.id !== "string" || !goal.id.trim() || typeof goal.title !== "string" || !goal.title.trim()) return false;
  if (goal.version === undefined) return validLegacyGoal(goal);
  return goal.version === 2 && validGoalFields(goal) &&
    ["active", "paused", "archived"].includes(goal.state) &&
    isUniqueList(goal.entries, validManualEntry,
      (entry) => entry.date + ":" + entry.unit) &&
    isUniqueList(goal.history, (snapshot) => validSnapshot(snapshot, strict), (snapshot) => snapshot.key) &&
    Array.isArray(goal.pauses) && goal.pauses.every((pause, index, pauses) => validPause(pause) &&
      (index === 0 || (pauses[index - 1].end !== null && pauses[index - 1].end <= pause.start))) &&
    (goal.state === "active" ? goal.pauses.at(-1)?.end !== null : goal.pauses.at(-1)?.end === null);
}

export function validGoalList(goals, { strict = true } = {}) {
  return isUniqueList(goals, (goal) => validGoal(goal, strict), (goal) => goal.id);
}

export function createGoal(id, fields) {
  return { ...fields, version: 2, id, state: "active", entries: [], history: [], pauses: [] };
}

export function removeGoal(goals, id) {
  return goals.filter((goal) => goal.id !== id);
}

function upgradeGoal(goal, today) {
  if (goal.version === 2) return goal;
  const target = goal.target;
  const upgraded = createGoal(goal.id, {
    title: goal.title, description: "", category: "Other", type: target ? "recurring" : "short",
    recurrence: target?.period ?? "", targetValue: target?.minutes ?? 1, unit: target ? "minutes" : "tasks",
    customUnit: "", method: target ? "automatic" : "manual", activity: target?.activity ?? "",
    startDate: today, deadline: "",
  });
  if (target) upgraded.startDate = goalPeriod(upgraded, today).start;
  if (goal.completed && !target) {
    upgraded.entries = [{ date: today, quantity: 1, unit: "tasks" }];
    upgraded.history = [{ ...goalPeriod(upgraded, today), manual: 1, automatic: 0, target: 1, unit: "tasks", completed: true }];
  }
  return upgraded;
}

export function readGoals(value, today = localDate()) {
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  return value.filter((goal) => {
    if (!validGoal(goal) || seen.has(goal.id)) return false;
    seen.add(goal.id);
    return true;
  }).map((goal) => upgradeGoal(goal, today));
}

export function mergeGoals(current, incoming, today = localDate()) {
  const merged = new Map(readGoals(current, today).map((goal) => [goal.id, goal]));
  for (const incomingGoal of readGoals(incoming, today)) {
    const existing = merged.get(incomingGoal.id);
    if (!existing) {
      merged.set(incomingGoal.id, incomingGoal);
      continue;
    }
    const history = new Map(incomingGoal.history.map((period) => [period.key, period]));
    for (const period of existing.history) {
      if (!history.get(period.key)?.completed || period.completed) history.set(period.key, period);
    }
    const entries = new Map(incomingGoal.entries.map((entry) => [entry.date + ":" + entry.unit, entry]));
    for (const entry of existing.entries) entries.set(entry.date + ":" + entry.unit, entry);
    merged.set(existing.id, { ...existing, entries: [...entries.values()], history: [...history.values()] });
  }
  return [...merged.values()];
}
