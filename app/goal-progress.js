import { goalPeriod, localDate, measurementKey, unitLabel } from "./goal-model.js";
import { activityCategories, sessionCategory } from "./tracker.js";

function activityNamesFor(record) {
  const category = sessionCategory(record);
  const activity = record.activity.trim();
  const names = [category];
  if (activity && !activityCategories.includes(activity)) {
    if (category === "Other") names.shift();
    names.push(activity);
  }
  if (category === "Other" && activity === "Other") {
    const description = record.description?.trim();
    // A description that matches a built-in name must not reclassify Other time.
    if (description && !activityCategories.some((name) => name.toLowerCase() === description.toLowerCase())) {
      names.push(description);
    }
  }
  return names;
}

export function goalActivityOptions(customActivities, history) {
  const options = new Map();
  for (const name of [...activityCategories, ...customActivities, ...history.flatMap(activityNamesFor)]) {
    const label = name.trim();
    const key = label.toLowerCase();
    if (label && key !== "other" && !options.has(key)) options.set(key, label);
  }
  return [...options.values(), "Other"];
}

function activityQuantity(record, unit) {
  if (unit === "hours") return record.duration / 3600;
  if (unit === "minutes") return record.duration / 60;
  return 1;
}

export function manualQuantity(goal, entry) {
  return (entry?.quantity ?? 0) / (goal.unit === "hours" ? 60 : 1);
}

function indexCompletedSessions(history) {
  const days = new Map();
  const seen = new Set();
  for (const record of history) {
    const id = String(record.id);
    if (seen.has(id)) continue;
    seen.add(id);
    const timestamp = Date.parse(record.date);
    const day = localDate(timestamp);
    const records = days.get(day) ?? [];
    records.push({ id, timestamp, record, names: activityNamesFor(record).map((name) => name.toLowerCase()) });
    days.set(day, records);
  }
  return days;
}

function collectAutomatic(records, rule, pauses, credited) {
  const activity = rule.activity.trim().toLowerCase();
  const ids = [];
  let automatic = 0;
  if (rule.method === "manual") return { ids, automatic };

  for (const { id, timestamp, record, names } of records ?? []) {
    if (credited.has(id) || (activity && !names.includes(activity)) ||
        pauses.some(({ start, end }) => timestamp >= start && (end === null || timestamp < end))) continue;
    ids.push(id);
    automatic += activityQuantity(record, rule.unit);
  }
  return { ids, automatic: rule.unit === "days" && ids.length ? 1 : automatic };
}

function trackingRule(goal) {
  return { method: goal.method, unit: goal.unit, activity: goal.activity, startDate: goal.startDate, deadline: goal.deadline };
}

function daysInPeriod(period) {
  const day = new Date(period.start + "T00:00:00Z");
  const end = Date.parse(period.end + "T00:00:00Z");
  const dates = [];
  while (day.getTime() <= end) {
    dates.push(day.toISOString().slice(0, 10));
    day.setUTCDate(day.getUTCDate() + 1);
    // Day, week and month are the supported periods. Do not iterate oversized
    // date ranges from old local data that predates strict import validation.
    if (dates.length === 31) break;
  }
  return dates;
}

function reconcilePeriod(period, goal, byDay, manualByDay, creditedIds, today) {
  if (!period.end) return period;
  const existing = period.sessionCredits;
  // Older snapshots have no source IDs. Only infer sources when the existing
  // goal still uses the same kind of period and measurement.
  if (!existing && (goal.type !== "recurring" || goal.method === "manual" ||
      period.unit !== unitLabel(goal) || goalPeriod(goal, period.start).key !== period.key)) return period;

  const rule = existing?.rule ?? trackingRule(goal);
  const previousDays = new Map(existing?.days.map((day) => [day.date, day]));
  const days = [];
  let addedAutomatic = 0;
  let displacedManual = 0;
  let inferredManual = 0;

  for (const date of daysInPeriod(period)) {
    const previous = previousDays.get(date);
    if (date < rule.startDate || date > today || (rule.deadline && date > rule.deadline)) {
      if (previous) days.push(previous);
      continue;
    }
    const newCredit = collectAutomatic(byDay.get(date), rule, goal.pauses, creditedIds);
    newCredit.ids.forEach((id) => creditedIds.add(id));
    const automatic = rule.unit === "days" ? Math.max(previous?.automatic ?? 0, newCredit.automatic) :
      (previous?.automatic ?? 0) + newCredit.automatic;
    const increase = automatic - (previous?.automatic ?? 0);
    const manual = existing
      ? Math.max(0, (previous?.manual ?? 0) - (rule.method === "hybrid" ? increase : 0))
      : rule.method === "hybrid" ? Math.max(0, (manualByDay.get(date) ?? 0) - automatic) : 0;

    const ids = [...(previous?.ids ?? []), ...newCredit.ids];
    if (ids.length || manual > 0) days.push({ date, ids, automatic, manual });
    addedAutomatic += increase;
    displacedManual += (previous?.manual ?? 0) - manual;
    inferredManual += manual;
  }

  if (existing) {
    const hasNewSessions = days.some((day) => day.ids.length > (previousDays.get(day.date)?.ids.length ?? 0));
    if (!hasNewSessions) return period;
    return {
      ...period,
      automatic: period.automatic + addedAutomatic,
      manual: Math.max(0, period.manual - displacedManual),
      sessionCredits: { rule, days },
    };
  }

  // Reconcile, rather than add, totals already present in older snapshots.
  // Keep archived credit if the original records have since been removed.
  const automatic = Math.max(period.automatic, addedAutomatic);
  const manual = Math.max(0, Math.max(period.automatic + period.manual, addedAutomatic + inferredManual) - automatic);
  let remainingManual = manual;
  for (const day of days) {
    day.manual = Math.min(day.manual, remainingManual);
    remainingManual -= day.manual;
  }
  return { ...period, automatic, manual, sessionCredits: { rule, days } };
}

export function goalProgress(goal, completedSessions, today) {
  const isRecurring = goal.type === "recurring";
  const lastDay = isRecurring && goal.deadline && goal.deadline < today ? goal.deadline : today;
  const currentPeriod = goalPeriod(goal, lastDay);
  const byDay = indexCompletedSessions(completedSessions);
  const rule = trackingRule(goal);
  const emptyProgress = (period) => ({
    ...period, automatic: 0, manual: 0, target: goal.targetValue, unit: unitLabel(goal), completed: false,
    ...(period.end ? { sessionCredits: { rule, days: [] } } : {}),
  });
  const periods = new Map();
  const manualByDay = new Map();
  const days = [];
  const eligible = (day) => day >= goal.startDate && day <= lastDay;

  for (const entry of goal.entries) {
    if (entry.unit === measurementKey(goal)) manualByDay.set(entry.date, manualQuantity(goal, entry));
  }

  const prior = new Map(goal.history.map((period) => [period.key, period]));
  const creditedIds = new Set(goal.history.flatMap((period) =>
    period.sessionCredits?.days.flatMap((day) => day.ids) ?? []
  ));
  const stored = new Map(goal.history.map((period) => [
    period.key, reconcilePeriod(period, goal, byDay, manualByDay, creditedIds, today),
  ]));

  for (const date of new Set([...byDay.keys(), ...manualByDay.keys()])) {
    if (!eligible(date)) continue;
    const period = goalPeriod(goal, date);
    if (stored.has(period.key)) continue;
    const { ids, automatic } = collectAutomatic(byDay.get(date), rule, goal.pauses, creditedIds);
    const reported = goal.method === "automatic" ? 0 : manualByDay.get(date) ?? 0;
    // Hybrid entries report a daily total. Credit only the part not already timed.
    const manual = goal.method === "hybrid" ? Math.max(0, reported - automatic) : reported;
    if (!ids.length && manual === 0) continue;
    if (period.key === currentPeriod.key) days.push({ date, automatic, manual });
    const totals = periods.get(period.key) ?? emptyProgress(period);
    totals.automatic += automatic;
    totals.manual += manual;
    totals.sessionCredits?.days.push({ date, ids, automatic, manual });
    periods.set(period.key, totals);
  }

  const current = stored.get(currentPeriod.key) ?? periods.get(currentPeriod.key) ?? emptyProgress(currentPeriod);
  const closed = [...periods.values()].filter((period) => period.end && period.end < currentPeriod.start);
  const periodUpdates = [...stored.values()].filter((period) => period !== prior.get(period.key)).concat(closed);
  const history = [...stored.values(), ...closed]
    .filter((period) => period.key !== currentPeriod.key)
    .sort((first, second) => second.start.localeCompare(first.start));

  let status = "Not Started";
  if (current.completed || (!isRecurring && stored.get("once")?.completed)) status = "Completed";
  else if (goal.deadline && goal.deadline < today) status = "Overdue";
  else if (current.automatic + current.manual > 0) status = "In Progress";

  days.sort((first, second) => second.date.localeCompare(first.date));
  return { goal, current, history, periodUpdates, status, lastDay, days };
}

export function changeGoalState(goal, state, timestamp = Date.now()) {
  const pauses = [...goal.pauses];
  const last = pauses.at(-1);
  if (state === "active" && last?.end === null) {
    pauses[pauses.length - 1] = { ...last, end: Math.max(last.start, timestamp) };
  } else if (state !== "active" && last?.end !== null) {
    pauses.push({ start: Math.max(last?.end ?? 0, timestamp), end: null });
  }
  return { ...goal, state, pauses };
}
