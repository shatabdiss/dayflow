import { decodeJournal, emptyJournal, journalStorageValue } from "./journal-model.js";

export const notesStorageKey = "timeTrackThoughts";
const notesChanged = "timetrackthoughtschange";

export function readNotesSnapshot() {
  try {
    return localStorage.getItem(notesStorageKey) ?? "[]";
  } catch {
    return "";
  }
}

export function subscribeToNotes(onChange) {
  function handleStorage(event) {
    if (event.key === notesStorageKey || event.key === null) onChange();
  }

  window.addEventListener("storage", handleStorage);
  window.addEventListener(notesChanged, onChange);
  return () => {
    window.removeEventListener("storage", handleStorage);
    window.removeEventListener(notesChanged, onChange);
  };
}

export function readJournal(storage) {
  let data;
  try {
    data = JSON.parse(storage.getItem(notesStorageKey) ?? "[]");
  } catch {
    throw new Error("DayFlow couldn’t read your saved journal. Your browser data was left intact.");
  }
  return decodeJournal(data);
}

export function journalFromSnapshot(snapshot) {
  if (snapshot === null) return { journal: emptyJournal(), error: "" };
  try {
    return { journal: decodeJournal(JSON.parse(snapshot)), error: "" };
  } catch {
    return { journal: emptyJournal(), error: "DayFlow couldn’t read your saved journal. Your browser data was left intact." };
  }
}

export function writeJournal(update) {
  const current = readJournal(localStorage);
  const next = decodeJournal(update(current));
  try {
    localStorage.setItem(notesStorageKey, JSON.stringify(journalStorageValue(next)));
  } catch {
    throw new Error("DayFlow couldn’t save your journal. Check that browser storage is available.");
  }
  notifyNotesChanged();
  return next;
}

export function notifyNotesChanged() {
  window.dispatchEvent(new Event(notesChanged));
}
