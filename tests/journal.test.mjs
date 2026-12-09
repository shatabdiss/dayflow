import assert from "node:assert/strict";
import test from "node:test";
import { createBackup, parseBackup, restoreBackup } from "../app/backup.js";
import { createGoal } from "../app/goal-model.js";
import {
  addNotebookCategory, decodeJournal, emptyJournal, filterJournalEntries, journalEntryView, journalStorageValue,
  journalPreview, journalText, newJournalDraft, publishJournalDraft, putJournalDraft, safeJournalLink, textDocument, validJournalDocument,
} from "../app/journal-model.js";
import { notesStorageKey, readJournal } from "../app/notes-storage.js";
import { createPlan, emptyPlanner } from "../app/planner-model.js";
import { readTracker, trackerStorageKey } from "../app/tracker.js";

process.env.TZ = "Asia/Dhaka";

const date = "2026-12-07";
const timestamp = "2026-12-07T04:00:00Z";
const old = {
  id: "old-quote", quote: "First line\nSecond line", author: "Old source", reflection: "Remember this.",
  category: "Motivation", favourite: true, createdAt: "2026-12-06T20:00:00Z",
};
const formatted = {
  type: "doc",
  content: [
    { type: "heading", attrs: { level: 2, textAlign: "center" }, content: [
      { type: "text", text: "A bright morning", marks: [{ type: "bold" }] },
    ] },
    { type: "paragraph", content: [
      { type: "text", text: "Read more", marks: [{ type: "underline" }, { type: "link", attrs: { href: "https://example.com/book" } }] },
    ] },
  ],
};

function draft(id, type, fields = {}, original = null) {
  const base = newJournalDraft(id, type, date, original);
  return { ...base, updatedAt: timestamp, fields: { ...base.fields, content: formatted, ...fields } };
}

function publish(journal, candidate, options) {
  return publishJournalDraft(journal, candidate, timestamp, options);
}

test("reads old entries as Inspiration with their IDs, text, Dhaka date, category, author, reflection and favourite", () => {
  const journal = decodeJournal([old]);
  const view = journalEntryView(journal.entries[0]);
  assert.deepEqual(journal.entries, [old]);
  assert.equal(view.type, "inspiration");
  assert.equal(view.id, old.id);
  assert.equal(view.date, date);
  assert.equal(view.category, old.category);
  assert.equal(view.author, old.author);
  assert.equal(view.favourite, true);
  assert.equal(view.createdAt, old.createdAt);
  assert.equal(journalText(view.content), old.quote);
  assert.equal(journalText(view.reflection), old.reflection);
  assert.deepEqual(journalStorageValue(journal), [old]);
});

test("editing existing Inspiration preserves its identity, original creation time, and optional data", () => {
  const journal = decodeJournal([old]);
  const edit = draft("editing", "inspiration", { content: formatted }, old);
  const result = publish(journal, edit);
  assert.equal(result.entries.length, 1);
  assert.equal(result.entries[0].id, old.id);
  assert.equal(result.entries[0].createdAt, old.createdAt);
  assert.equal(result.entries[0].author, old.author);
  assert.equal(result.entries[0].favourite, true);
  assert.deepEqual(result.entries[0].reflection, textDocument(old.reflection));
});

test("autosave keeps independent drafts and never creates published entries", () => {
  const first = draft("diary-draft", "diary");
  const second = draft("notebook-draft", "notebook", { title: "Study notes" });
  let journal = putJournalDraft(emptyJournal(), first, null);
  journal = putJournalDraft(journal, second, null);
  const updated = { ...first, fields: { ...first.fields, mood: "Calm" } };
  journal = putJournalDraft(journal, updated, first);
  assert.equal(journal.entries.length, 0);
  assert.equal(journal.drafts.length, 2);
  const restored = decodeJournal(JSON.parse(JSON.stringify(journalStorageValue(journal))));
  assert.deepEqual(restored.drafts.find(({ id }) => id === first.id).fields.content, formatted);
  assert.equal(restored.drafts.find(({ id }) => id === first.id).fields.mood, "Calm");

  const published = publish(restored, updated, { expected: updated });
  assert.equal(published.entries.length, 1);
  assert.equal(published.entries[0].id, first.id);
  assert.deepEqual(published.entries[0].content, formatted);
  assert.deepEqual(published.drafts, [second]);
  assert.throws(() => publish(published, updated), /already saved/);
});

test("stale drafts cannot overwrite saved entries or newer drafts, and can be published as a copy", () => {
  const original = publish(emptyJournal(), draft("original", "diary")).entries[0];
  const edit = draft("old-edit", "diary", { title: "Draft edit" }, original);
  const newer = { ...edit, fields: { ...edit.fields, title: "Other tab" } };
  const journal = putJournalDraft({ ...emptyJournal(), entries: [{ ...original, title: "Saved edit" }] }, newer, null);
  assert.throws(() => putJournalDraft(journal, edit, null), /changed in another tab/);
  assert.throws(() => publish(journal, edit), /saved entry changed/);
  const copied = publish(journal, edit, { copyId: "new-copy", expected: edit });
  assert.deepEqual(copied.entries.map(({ title }) => title), ["Draft edit", "Saved edit"]);
  assert.deepEqual(copied.drafts, [newer]);
});

test("notebook categories reject case and whitespace duplicates and entries can be filtered across sections", () => {
  let journal = addNotebookCategory(emptyJournal(), "  Reading   Group ");
  assert.deepEqual(journal.notebookCategories, ["Reading Group"]);
  assert.throws(() => addNotebookCategory(journal, "READING GROUP"), /already exists/);
  assert.throws(() => addNotebookCategory(journal, " projects "), /already exists/);
  journal = publish(journal, draft("book", "notebook", { title: "Book club", category: "Reading Group", tags: ["Books"] }));
  journal = publish(journal, draft("day", "diary", { date: "2026-12-08" }));
  journal = publish(journal, draft("quote", "inspiration", { author: "A novelist" }));
  const entries = journal.entries.map(journalEntryView);
  entries.find(({ id }) => id === "book").favourite = true;
  assert.equal(filterJournalEntries(entries, { query: "bright morning" }).length, 3);
  assert.equal(filterJournalEntries(entries, { query: "novelist" })[0].type, "inspiration");
  assert.equal(filterJournalEntries(entries, { type: "notebook", category: "reading group", query: "BOOKS", favourite: true, from: date, to: date })[0].id, "book");
  assert.equal(filterJournalEntries(entries, { sort: "oldest" }).at(-1).id, "day");
  assert.equal(filterJournalEntries(entries, { sort: "newest" })[0].id, "day");
});

test("entries in all three tabs publish without title or tags and are searchable by their journal fields", () => {
  const diary = draft("no-title-diary", "diary", { mood: "Calm" });
  const notebook = draft("no-title-notebook", "notebook", { category: "Projects" });
  const inspiration = draft("no-title-inspiration", "inspiration", {
    author: "A Writer", category: "Life Lessons", reflection: textDocument("A separate reflection"),
  });
  const journal = [diary, notebook, inspiration].reduce((saved, item) => publish(saved, item), emptyJournal());
  for (const entry of journal.entries) {
    assert.equal(Object.hasOwn(entry, "title"), false);
    assert.equal(Object.hasOwn(entry, "tags"), false);
    assert.deepEqual(entry.content, formatted);
    assert.equal(journalPreview(entry), "A bright morning Read more");
  }
  assert.equal(filterJournalEntries(journal.entries, { query: "morning read" }).length, 3);
  assert.deepEqual(filterJournalEntries(journal.entries, { type: "diary", query: "calm" }).map(({ id }) => id), [diary.id]);
  assert.deepEqual(filterJournalEntries(journal.entries, { type: "notebook", query: "projects" }).map(({ id }) => id), [notebook.id]);
  for (const query of ["separate reflection", "writer", "life lessons"]) {
    assert.deepEqual(filterJournalEntries(journal.entries, { query }).map(({ id }) => id), [inspiration.id]);
  }
});

test("editing a legacy entry preserves its title and tags and keeps them searchable after a backup round trip", () => {
  const legacy = publish(emptyJournal(), draft("titled", "notebook", {
    title: "  Original title  ", tags: ["Archive tag"], category: "Projects",
  }));
  const original = legacy.entries[0];
  const editing = draft("editing", "notebook", { content: textDocument("Updated note") }, original);
  const saved = publish(legacy, editing);
  assert.deepEqual(saved.entries[0], { ...original, content: textDocument("Updated note") });
  const backup = parseBackup(JSON.stringify(createBackup(storage(saved))));
  const target = storage(emptyJournal());
  restoreBackup(target, backup, "replace");
  const entries = readJournal(target).entries;
  assert.deepEqual(entries, saved.entries);
  assert.deepEqual(filterJournalEntries(entries, { query: "original title" }), entries);
  assert.deepEqual(filterJournalEntries(entries, { query: "archive tag" }), entries);
  assert.equal(journalPreview(entries[0]), "Updated note");
});

test("mood, category, date, favourites, and sorting combine within the selected journal type", () => {
  const fixtures = [
    ["calm-old", "diary", "2026-12-07", { mood: "Calm" }, true],
    ["calm-new", "diary", "2026-12-09", { mood: "Calm" }, true],
    ["calm-unstarred", "diary", "2026-12-08", { mood: "Calm" }, false],
    ["grateful", "diary", "2026-12-09", { mood: "Grateful" }, true],
    ["no-mood", "diary", "2026-12-08", {}, true],
    ["project", "notebook", "2026-12-08", { category: "Projects" }, true],
    ["personal", "notebook", "2026-12-08", { category: "Personal" }, true],
    ["lesson", "inspiration", "2026-12-08", { category: "Life Lessons" }, true],
    ["quote", "inspiration", "2026-12-08", { category: "Motivation" }, true],
  ];
  const entries = fixtures.map(([id, type, day, fields, favourite]) => ({
    ...publish(emptyJournal(), draft(id, type, { ...fields, date: day })).entries[0], favourite,
  }));
  const ids = (filter) => filterJournalEntries(entries, filter).map(({ id }) => id);
  const diary = { type: "diary", mood: "Calm" };
  assert.deepEqual(ids(diary), ["calm-new", "calm-unstarred", "calm-old"]);
  assert.deepEqual(ids({ ...diary, favourite: true, sort: "oldest" }), ["calm-old", "calm-new"]);
  assert.deepEqual(ids({ ...diary, favourite: true, from: "2026-12-08", to: "2026-12-09" }), ["calm-new"]);
  assert.deepEqual(ids({ type: "notebook", category: "Projects", from: "2026-12-08", favourite: true }), ["project"]);
  assert.deepEqual(ids({ type: "inspiration", category: "Life Lessons", to: "2026-12-08", favourite: true }), ["lesson"]);
  assert.ok(ids({ type: "diary" }).includes("no-mood"));
});

test("rich text permits supported formatting and rejects malformed blocks and unsafe links", () => {
  assert.equal(validJournalDocument(formatted), true);
  assert.equal(safeJournalLink("javascript:alert(1)"), "");
  const unsafe = structuredClone(formatted);
  unsafe.content[1].content[0].marks[1].attrs.href = "javascript:alert(1)";
  assert.equal(validJournalDocument(unsafe), false);
  assert.equal(validJournalDocument({ type: "doc", content: [{ type: "script" }] }), false);
  assert.equal(validJournalDocument({ type: "doc", content: [{ type: "orderedList", content: [{ type: "paragraph" }] }] }), false);
});

const session = { id: "session", activity: "Study", date: timestamp, duration: 42 };
const goal = createGoal("goal", {
  title: "Read", description: "", category: "Education", type: "short", recurrence: "", targetValue: 1,
  unit: "tasks", customUnit: "", method: "manual", activity: "", startDate: date, deadline: "",
});
const tracker = { history: [session], session: null, customActivities: [], goals: [goal], planner: createPlan(emptyPlanner(), date) };

function storage(journal) {
  const values = new Map([[trackerStorageKey, JSON.stringify(tracker)], [notesStorageKey, JSON.stringify(journal)]]);
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
}

test("a complete backup merges without duplicates and restores all sections, categories and drafts", () => {
  let journal = addNotebookCategory(decodeJournal([old]), "Reading Group");
  journal = publish(journal, draft("book", "notebook", { title: "Books", category: "Reading Group" }));
  journal = publish(journal, draft("day", "diary"));
  journal = putJournalDraft(journal, draft("unfinished", "inspiration"), null);
  const backup = parseBackup(JSON.stringify(createBackup(storage(journal), new Date(timestamp))));
  assert.equal(backup.data.notes.length, 3);
  assert.equal(backup.data.journal.drafts.length, 1);
  const destination = storage([old]);
  restoreBackup(destination, backup, "merge");
  restoreBackup(destination, backup, "merge");
  assert.equal(readJournal(destination).entries.length, 3);
  assert.equal(readJournal(destination).drafts.length, 1);
  assert.deepEqual(readJournal(destination).notebookCategories, ["Reading Group"]);
  restoreBackup(destination, backup, "replace");
  assert.deepEqual(readJournal(destination), journal);
  const saved = readTracker(destination.getItem(trackerStorageKey));
  assert.deepEqual(saved.history, [session]);
  assert.deepEqual(saved.goals, [goal]);
  assert.deepEqual(saved.planner, tracker.planner);
});

test("old backups restore their original Inspiration while retaining Diary, Notebook and drafts", () => {
  let journal = publish(emptyJournal(), draft("day", "diary"));
  journal = publish(journal, draft("book", "notebook", { title: "Books" }));
  journal = putJournalDraft(journal, draft("unfinished", "inspiration"), null);
  const oldBackup = createBackup(storage([old]), new Date(timestamp));
  delete oldBackup.data.journal;
  const backing = storage(journal);
  restoreBackup(backing, parseBackup(JSON.stringify(oldBackup)), "replace");
  const result = readJournal(backing);
  assert.deepEqual(result.entries.find(({ id }) => id === old.id), old);
  assert.ok(result.entries.some(({ id }) => id === "book"));
  assert.ok(result.entries.some(({ id }) => id === "day"));
  assert.deepEqual(result.drafts, journal.drafts);
});

test("backup validation rejects invalid rich text or duplicate entry IDs before writing", () => {
  const journal = publish(emptyJournal(), draft("day", "diary"));
  const backup = createBackup(storage(journal), new Date(timestamp));
  const malformed = structuredClone(backup);
  malformed.data.notes[0].content.content[0].type = "iframe";
  assert.throws(() => parseBackup(JSON.stringify(malformed)), /invalid or missing/);
  backup.data.notes.push(backup.data.notes[0]);
  assert.throws(() => restoreBackup(storage(journal), backup, "merge"), /invalid or missing/);
});
