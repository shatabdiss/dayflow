import { migrationKeys } from "./cloud-migration-payload.js";
import { readOwnedCloudRows } from "./cloud-migration-preflight.js";
import { readGoalCategoryData } from "./goal-categories.js";
import { isCalendarDate, validGoalList } from "./goal-model.js";
import { decodeJournal, journalEntryView, textDocument, validJournalEntry } from "./journal-model.js";
import { reflectionQuestions, validPlanner } from "./planner-model.js";
import { isStagingBackupTarget } from "./staging-migration-backup.js";
import { isHistoryRecord } from "./tracker.js";

const textOrEmpty = (value) => value ?? "";
const localTaskTime = (value) => textOrEmpty(value).replace(/^(\d{2}:\d{2}):00(?:\.0+)?$/, "$1");
const byPosition = (first, second) => first.position - second.position;
const categoryNames = (rows) => rows.toSorted(byPosition).map(({ name }) => name);

function mapGoals(rows) {
  const entries = Map.groupBy(rows.goal_manual_entries, (row) => row.goal_id);
  const periods = Map.groupBy(rows.goal_periods, (row) => row.goal_id);
  const goals = rows.goals.map((row) => ({
    id: row.id, version: row.model_version, title: row.title, description: row.description,
    category: row.category, type: row.kind, recurrence: textOrEmpty(row.recurrence), unit: row.unit,
    customUnit: row.custom_unit, targetValue: row.target_value, method: row.method, activity: row.activity,
    startDate: row.start_date, deadline: textOrEmpty(row.deadline), state: row.state, pauses: row.pauses,
    entries: (entries.get(row.id) ?? []).map((entry) => ({
      date: entry.entry_date, unit: entry.unit, quantity: entry.quantity,
    })),
    history: (periods.get(row.id) ?? []).map((period) => ({
      key: period.period_key, start: period.start_date, end: textOrEmpty(period.end_date),
      automatic: period.automatic, manual: period.manual, target: period.target,
      unit: period.unit, completed: period.completed, sessionCredits: period.session_credits ?? undefined,
    })),
  }));
  const ids = new Set(goals.map(({ id }) => id));
  if (!validGoalList(goals, { strict: false }) || [...entries.keys(), ...periods.keys()].some((id) => !ids.has(id))) {
    throw new Error("Cloud goal records could not be displayed.");
  }
  return readGoalCategoryData(categoryNames(rows.goal_categories), goals);
}

function mapPlanner(rows) {
  const tasks = Map.groupBy(rows.planner_tasks, (row) => row.plan_date);
  const planDates = new Set(rows.planner_days.map(({ plan_date }) => plan_date));
  const planner = {
    plans: rows.planner_days.map((row) => {
      const dayTasks = tasks.get(row.plan_date) ?? [];
      return {
        date: row.plan_date,
        intention: row.intention,
        reflection: Object.fromEntries(Object.keys(reflectionQuestions).map((key) => [key, row[key]])),
        tasks: dayTasks.toSorted(byPosition).map((task) => ({
          id: task.id, title: task.title, description: task.description, priority: task.priority,
          startTime: localTaskTime(task.start_time), endTime: localTaskTime(task.end_time), status: task.status,
        })),
        topPriorities: dayTasks.filter((task) => task.top_priority_rank !== null)
          .sort((a, b) => a.top_priority_rank - b.top_priority_rank).map(({ id }) => id),
      };
    }),
    habits: rows.planner_habits.map((row) => ({
      id: row.id, title: row.title, startDate: row.start_date, endDate: textOrEmpty(row.end_date),
    })),
    checks: rows.planner_habit_checks.map((row) => ({ habitId: row.habit_id, date: row.check_date, completed: row.completed })),
  };
  if (!validPlanner(planner) || [...tasks.keys()].some((date) => !planDates.has(date))) {
    throw new Error("Cloud planner records could not be displayed.");
  }
  return planner;
}

export function mapCloudDashboard(rows, { journalSources = {}, keepOriginals = false } = {}) {
  const history = rows.activity_sessions.map((row) => ({
    id: row.id, sessionKey: row.session_key, activity: row.activity, category: row.category,
    description: row.description, date: row.started_at, endTime: row.ended_at, duration: row.duration_seconds,
  }));
  if (!history.every((row) => typeof row.date === "string" && isHistoryRecord(row))) {
    throw new Error("Cloud activity records could not be displayed.");
  }
  const journalEntries = rows.journal_entries.map((row) => {
    const original = Object.hasOwn(journalSources, row.id) ? JSON.parse(journalSources[row.id]) : null;
    if (original && original.id === row.id && validJournalEntry(original)) return original;
    const legacy = row.legacy_inspiration;
    if (legacy !== null && legacy !== undefined) {
      if (legacy.type !== undefined || legacy.id !== row.id || !validJournalEntry(legacy) ||
          !isCalendarDate(row.entry_date)) throw new Error("A legacy cloud Inspiration entry could not be displayed.");
      return legacy;
    }
    return {
      id: row.id, type: row.kind, date: row.entry_date, content: row.content, favourite: row.favourite,
      createdAt: row.created_at, updatedAt: row.updated_at, title: row.title ?? undefined, tags: row.tags ?? undefined,
      mood: textOrEmpty(row.mood), category: textOrEmpty(row.category), author: textOrEmpty(row.author),
      reflection: row.kind === "inspiration" ? row.reflection ?? textDocument() : undefined,
    };
  });
  const journal = decodeJournal({
    entries: journalEntries,
    drafts: rows.journal_drafts.map((row) => ({
      id: row.id, entryId: row.entry_id, baseRevision: row.base_revision, fields: row.fields, updatedAt: row.updated_at,
    })),
    notebookCategories: categoryNames(rows.notebook_categories),
  });

  return {
    tracker: {
      session: rows.active_timers?.[0] ? mapActiveTimer(rows.active_timers[0]) : null, history, customActivities: categoryNames(rows.custom_activities),
      ...mapGoals(rows), planner: mapPlanner(rows),
    },
    journal: {
      ...journal,
      entries: keepOriginals ? journal.entries : journal.entries.map((entry, index) => entry.type ? entry : {
        ...journalEntryView(entry), date: rows.journal_entries[index].entry_date,
      }),
    },
  };
}

function mapActiveTimer(row) {
  return {
    activity: row.activity, description: row.description ?? "",
    startedAt: Date.parse(row.running_since ?? row.started_at),
    startTime: row.started_at, elapsedMilliseconds: row.elapsed_milliseconds, running: row.running,
  };
}

export async function loadStagingDashboard(client, accountId, { projectRef, origin, signal }) {
  if (!isStagingBackupTarget(projectRef, client?.supabaseUrl, origin)) {
    throw new Error("Cloud viewing is available only on localhost connected to the configured staging project.");
  }
  const fields = Object.fromEntries(Object.keys(migrationKeys).map((table) => [table, "*"]));
  const rows = await readOwnedCloudRows(client, accountId, fields, { signal });
  const recordCount = Object.values(rows).reduce((total, records) => total + records.length, 0);
  return { ...mapCloudDashboard(rows), recordCount };
}
