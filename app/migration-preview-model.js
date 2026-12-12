import { isCalendarDate, readGoals, validGoalList, validManualEntry, validSnapshot } from "./goal-model.js";
import { goalCategories, normalizeGoalCategory, validGoalCategoryName } from "./goal-categories.js";
import { entryType, journalEntryView, notebookCategories, validDraft, validJournalEntry } from "./journal-model.js";
import { notesStorageKey } from "./notes-storage.js";
import { isPlannerDate, reflectionQuestions, validHabit, validReflection, validTask } from "./planner-model.js";
import { isHistoryRecord, isStoredSession, trackerStorageKey } from "./tracker.js";

const labels = [
  "Activity sessions", "Custom activities", "Active timer", "Goals", "Manual goal progress", "Goal history periods",
  "Custom goal categories", "Diary entries", "Notebook entries", "Inspiration entries", "Unclassified journal entries",
  "Journal drafts", "Custom notebook categories", "Planner days", "Planner tasks", "Habits", "Habit checks", "Reflections",
];

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const nameKey = (value) => normalizeGoalCategory(value).toLowerCase();
const isId = (value) => typeof value === "string" && Boolean(value.trim());
const isQuantity = (value) => Number.isFinite(value) && value >= 0;
const isTimestamp = (value) => typeof value === "string" && Number.isFinite(Date.parse(value)) &&
  (!/^\d{4}-\d{2}-\d{2}/.test(value) || isCalendarDate(value.slice(0, 10)));

function hasUnsupportedText(value) {
  const pending = [value];
  while (pending.length) {
    const item = pending.pop();
    // PostgreSQL text/jsonb reject NUL and lone UTF-16 surrogates.
    if (typeof item === "string" && /[\u0000\uD800-\uDFFF]/u.test(item)) return true;
    if (item && typeof item === "object") {
      for (const key of Object.keys(item)) pending.push(key, item[key]);
    }
  }
  return false;
}

export function captureMigrationSource(storage) {
  const source = {};
  function read(key) {
    try {
      source[key] = { raw: storage.getItem(key) };
    } catch {
      source[key] = { unreadable: true };
    }
  }

  read(trackerStorageKey);
  if (source[trackerStorageKey].raw === null) {
    read("activityHistory");
    read("activeSession");
  }
  read(notesStorageKey);
  return source;
}

function createReport(source) {
  const rows = new Map(labels.map((label) => [label, { label, found: 0, ready: 0, review: 0, invalid: 0, deferred: 0 }]));
  const issues = [];

  function issue(label, message, status = "invalid") {
    issues.push({ label, message, status });
  }

  function read(key, fallback) {
    const entry = source[key];
    if (entry?.unreadable) {
      issue(key, "Browser storage could not be read.");
      return fallback;
    }
    if (entry?.raw == null) return fallback;
    try {
      return JSON.parse(entry.raw);
    } catch {
      issue(key, "Saved data is not valid JSON. Its record count is unavailable.");
      return fallback;
    }
  }

  function list(value, label) {
    if (Array.isArray(value)) return value;
    issue(label, "Expected a saved list. Its record count is unavailable.");
    return [];
  }

  function records(label, items, validate, reason, location = "") {
    return items.map((value, index) => {
      const item = { value, label, location: [location, label + " " + (index + 1)].filter(Boolean).join(" / "), status: "ready" };
      // Session IDs are stored as JSON (rather than jsonb), which can retain escaped NUL or surrogate code units.
      let checked = value;
      if (label === "Activity sessions" && isObject(value)) {
        checked = { ...value, id: null };
      }
      if (hasUnsupportedText(checked)) mark(item, "invalid", "Contains text that PostgreSQL cannot store in this field.");
      else if (!validate(value)) mark(item, "invalid", reason);
      return item;
    });
  }

  function mark(item, status, message) {
    issue(item.location, message, status);
    if (item.status !== "invalid") item.status = status;
  }

  function duplicates(items, keyFor, message, status = "review") {
    const firstByKey = new Map();
    for (const item of items) {
      const key = keyFor(item.value);
      if (key == null) continue;
      const first = firstByKey.get(key);
      if (first) {
        mark(item, status, message + " Also found at " + first.location + ".");
        if (first.status === "ready") first.status = status;
      } else firstByKey.set(key, item);
    }
  }

  function count(items) {
    for (const { label, status } of items) {
      const row = rows.get(label);
      row.found++;
      row[status]++;
    }
  }

  return { rows, issues, issue, read, list, records, mark, duplicates, count };
}

function inspectTracker(source, report) {
  const { read, issue, list, records, mark, duplicates, count } = report;
  const tracker = source[trackerStorageKey].raw === null
    ? { history: read("activityHistory", []), session: read("activeSession", null) }
    : read(trackerStorageKey, {});
  if (!isObject(tracker)) {
    issue("Tracker", "Expected a saved tracker object.");
    return;
  }

  const sessions = records("Activity sessions", list(tracker.history ?? [], "Activity sessions"), (value) =>
    isObject(value) && isTimestamp(value.date) && isHistoryRecord(value) &&
    (typeof value.id === "string" || Number.isFinite(value.id)) &&
    (value.endTime == null || isTimestamp(value.endTime)) && (value.category == null || typeof value.category === "string"),
  "Check the record ID, activity, start/end timestamps, category, and duration.");
  const sessionId = (value) => ["string", "number"].includes(typeof value?.id) ? value.id : null;
  duplicates(sessions, sessionId, "Repeated session ID. The cloud schema can preserve both records, but their identity needs review.");
  for (const item of sessions) {
    const id = sessionId(item.value);
    if (item.status !== "invalid" && item.value.endTime && Date.parse(item.value.endTime) < Date.parse(item.value.date)) {
      mark(item, "review", "The saved end time precedes the start time.");
    }
    if (item.status === "ready" && id === "") mark(item, "review", "The blank legacy ID needs a separate cloud identity.");
  }
  const strings = new Set(sessions.map(({ value }) => sessionId(value)).filter((id) => typeof id === "string"));
  const numbers = new Set(sessions.map(({ value }) => sessionId(value)).filter((id) => typeof id === "number").map(String));
  for (const item of sessions) {
    const id = sessionId(item.value);
    if ((typeof id === "number" && strings.has(String(id))) || (typeof id === "string" && numbers.has(id))) {
      mark(item, "review", "A numeric and a text ID share the same spelling. Their original types can be preserved.");
    }
  }
  count(sessions);

  const activities = records("Custom activities", list(tracker.customActivities ?? [], "Custom activities"), isId,
    "Expected a nonblank activity name.");
  duplicates(activities, (value) => nameKey(value) || null, "Similar custom activity names are stored separately.");
  count(activities);

  const timers = records("Active timer", tracker.session == null ? [] : [tracker.session], (value) =>
    isObject(value) && isTimestamp(value.startTime) && isStoredSession(value) && typeof value.running === "boolean" &&
    (value.startedAt == null || Number.isFinite(value.startedAt) && Number.isFinite(new Date(value.startedAt).getTime())) &&
    (value.elapsedMilliseconds == null || isQuantity(value.elapsedMilliseconds)) &&
    (value.elapsedBefore == null || isQuantity(value.elapsedBefore * 1000) && isQuantity(value.elapsedBefore)),
  "Check the timer start, running state, and elapsed time.");
  for (const item of timers) if (item.status === "ready") mark(item, "deferred", "Active and paused timers are reserved for the timer handoff phase.");
  count(timers);

  inspectGoals(tracker, report);
  if (tracker.planner !== undefined) inspectPlanner(tracker.planner, report);
}

function inspectGoals(tracker, report) {
  const { list, records, mark, duplicates, count } = report;
  const goals = records("Goals", list(tracker.goals === undefined ? [] : tracker.goals, "Goals"), (value) =>
    isObject(value) && (value.version === undefined ? validGoalList([value]) :
      Array.isArray(value.entries) && Array.isArray(value.history) && validGoalList([{ ...value, entries: [], history: [] }])),
  "Check the goal ID, settings, dates, pause history, and progress lists.");
  duplicates(goals, (value) => typeof value?.id === "string" ? value.id : null, "Duplicate goal ID.");
  for (const item of goals) {
    const goal = item.value;
    if (!isObject(goal)) continue;
    let source = goal;
    if (goal.version === undefined && item.status !== "invalid") {
      [source] = readGoals([goal]);
      mark(item, "review", "Legacy goal settings will need conversion using the existing DayFlow upgrade rules.");
    }

    const manual = records("Manual goal progress", list(source.entries ?? [], item.location + " progress"), validManualEntry,
      "Check the progress date, unit, and quantity.", item.location);
    duplicates(manual, (value) => value?.date && value.unit != null ? JSON.stringify([value.date, value.unit]) : null,
      "Duplicate progress entry for this goal, date, and unit.");

    const periods = records("Goal history periods", list(source.history ?? [], item.location + " history"),
      (value) => validSnapshot(value, false), "Check the period key, dates, totals, and activity credits.", item.location);
    duplicates(periods, (value) => value?.key ?? null, "Duplicate period key for this goal.");
    for (const period of periods) {
      if (period.status === "ready" && !validSnapshot(period.value, true)) {
        mark(period, "review", "Stored legacy progress differs from current backup validation rules.");
      }
    }

    for (const child of [...manual, ...periods]) {
      if (child.status !== "invalid" && item.status !== "ready") {
        mark(child, "review", "The parent goal needs review before this record can be migrated.");
      }
    }
    count(manual);
    count(periods);
  }
  count(goals);
  inspectCategories("Custom goal categories", tracker.customGoalCategories === undefined ? [] : tracker.customGoalCategories, goalCategories, report);
}

function inspectCategories(label, value, builtIns, report) {
  const reserved = new Set(builtIns.map(nameKey));
  const categories = report.records(label, report.list(value, label),
    (item) => validGoalCategoryName(item) && !reserved.has(nameKey(item)),
    "Expected a custom category name of up to 80 characters that is distinct from built-in names.");
  report.duplicates(categories, (item) => nameKey(item) || null, "Category names conflict after normalizing spaces and capitalization.");
  report.count(categories);
}

function inspectJournal(report) {
  const { read, issue, list, records, mark, duplicates, count } = report;
  const saved = read(notesStorageKey, []);
  const journal = Array.isArray(saved) ? { entries: saved, drafts: [], notebookCategories: [] } : saved;
  if (!isObject(journal)) {
    issue("Journal", "Expected a saved journal object or a legacy Inspiration list.");
    return;
  }

  const sections = new Map([
    ["diary", "Diary entries"], ["notebook", "Notebook entries"], ["inspiration", "Inspiration entries"],
  ]);
  const groups = Map.groupBy(list(journal.entries, "Journal entries"), (entry) => isObject(entry) ? entryType(entry) : null);
  const entries = [];
  for (const [type, items] of groups) {
    entries.push(...records(sections.get(type) ?? "Unclassified journal entries", items, (entry) =>
      sections.has(type) && validJournalEntry(entry) && isTimestamp(entry.createdAt) &&
      (entry.updatedAt === undefined || isTimestamp(entry.updatedAt)) && isCalendarDate(journalEntryView(entry).date),
    "Check the entry type, ID, dates, metadata, and rich text."));
  }
  duplicates(entries, (entry) => typeof entry?.id === "string" ? entry.id : null, "Duplicate published journal ID.");
  count(entries);

  const drafts = records("Journal drafts", list(journal.drafts, "Journal drafts"),
    (draft) => validDraft(draft) && isTimestamp(draft.updatedAt), "Check the draft ID, timestamp, fields, and revision.");
  duplicates(drafts, (draft) => typeof draft?.id === "string" ? draft.id : null, "Duplicate draft ID.");
  const entryIds = new Set(entries.filter(({ status }) => status !== "invalid").map(({ value }) => value.id));
  for (const draft of drafts) {
    if (draft.status === "ready" && draft.value.entryId && !entryIds.has(draft.value.entryId)) {
      mark(draft, "review", "The original entry is missing. The draft can be preserved independently.");
    }
  }
  count(drafts);
  inspectCategories("Custom notebook categories", journal.notebookCategories, notebookCategories, report);
}

function inspectPlanner(planner, report) {
  const { issue, list, records, mark, duplicates, count } = report;
  if (!isObject(planner)) {
    issue("Planner", "Expected a saved planner object.");
    return;
  }

  const plans = records("Planner days", list(planner.plans, "Planner days"), (plan) =>
    isObject(plan) && isPlannerDate(plan.date) && typeof plan.intention === "string" &&
    plan.intention.length <= 280 && validReflection(plan.reflection),
  "Check the plan date, intention, and reflection fields.");
  duplicates(plans, (plan) => typeof plan?.date === "string" ? plan.date : null, "More than one plan uses this date.");

  const tasks = [];
  for (const item of plans) {
    const plan = item.value;
    if (!isObject(plan)) continue;
    const planTasks = records("Planner tasks", list(plan.tasks, item.location + " tasks"), validTask,
      "Check the task ID, title, description, priority, status, and times.", item.location);
    const taskIds = new Set(planTasks.filter(({ status }) => status === "ready").map(({ value }) => value.id));
    const pins = plan.topPriorities;
    if (!Array.isArray(pins) || pins.length > 3 || new Set(pins).size !== pins.length || pins.some((id) => !taskIds.has(id))) {
      mark(item, "review", "Top priorities must be up to three distinct tasks on this plan.");
    }
    for (const task of planTasks) {
      if (task.status === "ready" && item.status !== "ready") mark(task, "review", "The parent plan needs review.");
    }
    tasks.push(...planTasks);

    if (Object.keys(reflectionQuestions).some((key) => typeof plan.reflection?.[key] === "string" && plan.reflection[key].trim())) {
      const [reflection] = records("Reflections", [plan.reflection], validReflection, "Check the reflection fields.", item.location);
      if (reflection.status === "ready" && item.status !== "ready") mark(reflection, "review", "Reflections are stored with their plan.");
      count([reflection]);
    }
  }
  duplicates(tasks, (task) => typeof task?.id === "string" ? task.id : null, "Duplicate task ID across the saved plans.");
  count(plans);
  count(tasks);

  const habits = records("Habits", list(planner.habits, "Habits"), validHabit, "Check the habit ID, title, and dates.");
  duplicates(habits, (habit) => typeof habit?.id === "string" ? habit.id : null, "Duplicate habit ID.");
  const habitById = new Map(habits.filter(({ status }) => status !== "invalid").map((item) => [item.value.id, item]));
  const checks = records("Habit checks", list(planner.checks, "Habit checks"), (check) =>
    isPlannerDate(check?.date) && isId(check.habitId) && typeof check.completed === "boolean",
  "Check the habit ID, date, and completion value.");
  duplicates(checks, (check) => check?.date && check.habitId ? JSON.stringify([check.habitId, check.date]) : null,
    "Duplicate check for this habit and date.");
  for (const item of checks) {
    const habit = habitById.get(item.value?.habitId);
    if (item.status === "invalid") continue;
    if (!habit) mark(item, "invalid", "The referenced habit is missing or invalid.");
    else if (habit.status === "review") mark(item, "review", "The referenced habit ID conflicts with another record.");
  }
  count(habits);
  count(checks);
}

export function buildMigrationPreview(source) {
  const report = createReport(source);
  inspectTracker(source, report);
  inspectJournal(report);
  return { rows: [...report.rows.values()], issues: report.issues };
}
