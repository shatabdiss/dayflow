import { isHistoryRecord, isStoredSession, loadTrackerSnapshot, readTracker, trackerStorageKey } from "./tracker.js";
import { notesStorageKey, readJournal } from "./notes-storage.js";
import { emptyJournal, journalStorageValue, restoreJournal, validJournalEntries, validJournalMeta } from "./journal-model.js";
import { isCalendarDate, mergeGoals, readGoals, validGoalList } from "./goal-model.js";
import { readGoalCategoryData, validCustomGoalCategories } from "./goal-categories.js";
import { emptyPlanner, mergePlanner, readPlanner, validPlanner } from "./planner-model.js";

const backupFormat = "dayflow-backup";
const backupVersion = 1;

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isDate(value) {
  if (typeof value !== "string" || !Number.isFinite(Date.parse(value))) return false;
  // Date.parse can silently turn an impossible ISO date into a different day.
  return !/^\d{4}-\d{2}-\d{2}/.test(value) || isCalendarDate(value.slice(0, 10));
}

function isNonNegative(value) {
  return Number.isFinite(value) && value >= 0;
}

function validData(data, { strictGoals = true } = {}) {
  if (!isObject(data) || !isObject(data.tracker)) return false;
  const { history, session, customActivities, goals, customGoalCategories, planner } = data.tracker;

  return Array.isArray(history) && history.every((record) =>
    isHistoryRecord(record) &&
    isDate(record.date) &&
    (record.endTime == null || isDate(record.endTime)) &&
    (record.category == null || typeof record.category === "string")
  ) &&
    (session === null || (
      isStoredSession(session) &&
      isDate(session.startTime) &&
      typeof session.running === "boolean" &&
      (session.elapsedMilliseconds == null || isNonNegative(session.elapsedMilliseconds)) &&
      (session.elapsedBefore == null || isNonNegative(session.elapsedBefore))
    )) &&
    Array.isArray(customActivities) && customActivities.every((name) =>
      typeof name === "string" && name.trim()
    ) &&
    (planner === undefined || validPlanner(planner)) &&
    (customGoalCategories === undefined || validCustomGoalCategories(customGoalCategories)) &&
    (goals === undefined || validGoalList(goals, { strict: strictGoals })) &&
    validJournalEntries(data.notes) && data.notes.every((entry) =>
      isDate(entry.createdAt) && (entry.updatedAt === undefined || isDate(entry.updatedAt))
    ) &&
    (data.journal === undefined || validJournalMeta(data.journal));
}

function readData(storage) {
  try {
    const savedTracker = JSON.parse(loadTrackerSnapshot(storage, JSON.parse));
    if (!isObject(savedTracker)) throw new Error();
    const journal = readJournal(storage);
    const data = {
      tracker: {
        ...savedTracker,
        history: savedTracker.history ?? [],
        session: savedTracker.session ?? null,
        customActivities: savedTracker.customActivities ?? [],
        planner: savedTracker.planner === undefined ? emptyPlanner() : savedTracker.planner,
        goals: savedTracker.goals === undefined ? [] : savedTracker.goals,
        customGoalCategories: savedTracker.customGoalCategories === undefined ? [] : savedTracker.customGoalCategories,
      },
      notes: journal.entries,
      journal: { drafts: journal.drafts, notebookCategories: journal.notebookCategories },
    };
    if (!validData(data, { strictGoals: false })) throw new Error();
    return data;
  } catch {
    throw new Error("DayFlow couldn’t read your current browser data for backup or merge.");
  }
}

export function createBackup(storage, now = new Date()) {
  return {
    format: backupFormat,
    version: backupVersion,
    exportedAt: now.toISOString(),
    data: readData(storage),
  };
}

export function backupFilename(now) {
  const localDay = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  return `dayflow-backup-${localDay}.json`;
}

function validateBackup(backup) {
  if (!isObject(backup) || backup.format !== backupFormat) {
    throw new Error("This file isn’t a DayFlow backup.");
  }
  if (backup.version !== backupVersion) {
    throw new Error("This backup version isn’t supported.");
  }
  if (!isDate(backup.exportedAt) || !validData(backup.data)) {
    throw new Error("This backup contains invalid or missing activity, goal, planner, or journal data.");
  }
  return backup;
}

export function parseBackup(text) {
  let backup;
  try {
    backup = JSON.parse(text);
  } catch {
    throw new Error("This file couldn’t be read as JSON. Choose a DayFlow backup file.");
  }
  return validateBackup(backup);
}

function mergeUnique(current, incoming, keyFor) {
  const seen = new Set(current.map(keyFor));
  const merged = [...current];
  for (const item of incoming) {
    const key = keyFor(item);
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(item);
  }
  return merged;
}

function mergeData(current, incoming) {
  return {
    tracker: {
      ...incoming.tracker,
      ...current.tracker,
      history: mergeUnique(current.tracker.history, incoming.tracker.history, (record) => String(record.id)),
      session: current.tracker.session ?? incoming.tracker.session,
      planner: mergePlanner(current.tracker.planner, incoming.tracker.planner),
      ...readGoalCategoryData(
        [...current.tracker.customGoalCategories, ...(incoming.tracker.customGoalCategories ?? [])],
        mergeGoals(current.tracker.goals, incoming.tracker.goals)
      ),
      customActivities: mergeUnique(
        current.tracker.customActivities,
        incoming.tracker.customActivities,
        (name) => name.trim().toLowerCase()
      ),
    },
  };
}

export function restoreBackup(storage, backup, mode) {
  const { data } = validateBackup(backup);
  if (mode !== "replace" && mode !== "merge") throw new Error("Choose how to import this backup.");

  const restored = mode === "merge" ? mergeData(readData(storage), data) : { ...data };
  let previousTracker;
  let wroteTracker = false;
  try {
    previousTracker = storage.getItem(trackerStorageKey);
    const previous = readTracker(previousTracker);
    const goals = restored.tracker.goals === undefined ? previous.goals : readGoals(restored.tracker.goals);
    const categories = restored.tracker.customGoalCategories ?? previous.customGoalCategories;
    restored.tracker = {
      ...restored.tracker,
      ...readGoalCategoryData(categories, goals),
      planner: restored.tracker.planner === undefined ? previous.planner : readPlanner(restored.tracker.planner),
    };
    const currentJournal = mode === "merge" || data.journal === undefined ? readJournal(storage) : emptyJournal();
    const journal = restoreJournal(currentJournal, data.notes, data.journal, mode);
    restored.notes = journal.entries;
    restored.journal = { drafts: journal.drafts, notebookCategories: journal.notebookCategories };
    const nextTracker = JSON.stringify(restored.tracker);
    const nextNotes = JSON.stringify(journalStorageValue(journal));
    storage.setItem(trackerStorageKey, nextTracker);
    wroteTracker = true;
    storage.setItem(notesStorageKey, nextNotes);
  } catch {
    // LocalStorage has no multi-key transaction. Undo the first write if the second fails.
    if (wroteTracker) {
      try {
        if (previousTracker === null) storage.removeItem(trackerStorageKey);
        else storage.setItem(trackerStorageKey, previousTracker);
      } catch {
        throw new Error("The import failed and DayFlow couldn’t roll back the activity data. Keep your backup file and check browser storage.");
      }
    }
    throw new Error("DayFlow couldn’t import the backup. Check that browser storage is available and has enough space.");
  }
  return restored;
}
