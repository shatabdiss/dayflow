import { isCalendarDate, localDate } from "./goal-model.js";
import { normalizeGoalCategory } from "./goal-categories.js";

export const journalTabs = {
  diary: { label: "Diary", description: "Keep a record of your days, feelings, and memories." },
  notebook: { label: "Notebook", description: "Make room for ideas, study notes, and things to remember." },
  inspiration: { label: "Inspiration", description: "Collect words that stay with you and reflect on what they mean." },
};
export const diaryMoods = ["Happy", "Grateful", "Excited", "Calm", "Motivated", "Sad", "Anxious", "Frustrated", "Thoughtful", "Other"];
export const notebookCategories = ["Personal", "Learning & Study", "Career", "Data Science & Technology", "Projects", "Goals & Ideas", "Books & Reading", "Travel", "Other"];
export const inspirationCategories = ["Motivation", "Life Lessons", "Personal Growth", "Study & Learning", "Career", "Relationships", "Other"];

const blockTypes = new Set(["paragraph", "heading", "bulletList", "orderedList", "blockquote"]);
const markTypes = new Set(["bold", "italic", "underline", "strike", "link"]);
const textAlignments = new Set(["left", "center", "right", "justify"]);
const keyFor = (value) => normalizeGoalCategory(value).toLowerCase();
const string = (value) => typeof value === "string";
const validId = (value) => string(value) && Boolean(value.trim());
const validTime = (value) => string(value) && Number.isFinite(Date.parse(value));
const validTag = (value) => string(value) && Boolean(value.trim());

export function safeJournalLink(value) {
  if (!string(value)) return "";
  const url = value.trim();
  if (!/^(?:https?:\/\/|mailto:)/i.test(url) || /[\u0000-\u001f\u007f]/.test(url)) return "";
  try {
    new URL(url);
    return url;
  } catch {
    return "";
  }
}

export function textDocument(value = "") {
  return {
    type: "doc",
    content: value.split(/\r\n|\n|\r/).map((line) => ({
      type: "paragraph",
      ...(line ? { content: [{ type: "text", text: line }] } : {}),
    })),
  };
}

export function validJournalDocument(document) {
  let visited = 0;

  function validNode(node, depth) {
    if (!node || depth > 50 || ++visited > 25000) return false;
    const { type, attrs, content } = node;
    const children = content === undefined ? [] : content;
    if (!Array.isArray(children)) return false;

    if (type === "text") {
      return children.length === 0 && string(node.text) && node.text.length > 0 &&
        (node.marks === undefined || (Array.isArray(node.marks) && node.marks.every((mark) =>
          markTypes.has(mark?.type) && (mark.type !== "link" || Boolean(safeJournalLink(mark.attrs?.href)))
        )));
    }
    if (type === "hardBreak") return children.length === 0;

    if (type === "paragraph" || type === "heading") {
      if (attrs?.textAlign != null && !textAlignments.has(attrs.textAlign)) return false;
      if (type === "heading" && ![1, 2, 3].includes(attrs?.level)) return false;
      if (children.some((child) => !["text", "hardBreak"].includes(child?.type))) return false;
    } else if (type === "bulletList" || type === "orderedList") {
      if (!children.length || children.some((child) => child?.type !== "listItem")) return false;
      if (type === "orderedList" && attrs?.start != null && (!Number.isSafeInteger(attrs.start) || attrs.start < 1)) return false;
    } else if (type === "doc" || type === "blockquote" || type === "listItem") {
      if (!children.length || children.some((child) => !blockTypes.has(child?.type))) return false;
      if (type === "doc" && depth !== 0) return false;
      if (type === "listItem" && children[0].type !== "paragraph") return false;
    } else {
      return false;
    }

    return children.every((child) => validNode(child, depth + 1));
  }

  return document?.type === "doc" && validNode(document, 0);
}

export function journalText(node) {
  if (node.type === "text") return node.text;
  if (node.type === "hardBreak") return "\n";
  return (node.content ?? []).map(journalText).join(["paragraph", "heading"].includes(node.type) ? "" : "\n");
}

function validEntryMetadata({ title, tags }) {
  return (title === undefined || string(title)) &&
    (tags === undefined || (Array.isArray(tags) && tags.every(validTag)));
}

function validFields(fields, partial = false) {
  if (!fields || !Object.hasOwn(journalTabs, fields.type) ||
      !(partial && fields.date === "" || isCalendarDate(fields.date)) || !validEntryMetadata(fields) ||
      !validJournalDocument(fields.content)) return false;
  if (fields.type === "diary") return fields.mood === "" || diaryMoods.includes(fields.mood);
  if (fields.type === "notebook") return string(fields.category);
  return string(fields.author) && inspirationCategories.includes(fields.category) && validJournalDocument(fields.reflection);
}

export function validJournalEntry(entry) {
  if (!validId(entry?.id) || !validTime(entry.createdAt)) return false;
  if (entry.type === undefined) {
    return string(entry.quote) && string(entry.author) && string(entry.reflection) &&
      (entry.favourite === undefined || typeof entry.favourite === "boolean") && inspirationCategories.includes(entry.category);
  }
  return typeof entry.favourite === "boolean" && validTime(entry.updatedAt) &&
    validFields(entry) && Boolean(journalText(entry.content).trim());
}

export function validDraft(draft) {
  return validId(draft?.id) && validTime(draft.updatedAt) &&
    (draft.entryId === null ? draft.baseRevision === null : validId(draft.entryId) && string(draft.baseRevision)) &&
    validFields(draft.fields, true);
}

function unique(list, validate, key) {
  return Array.isArray(list) && list.every(validate) && new Set(list.map(key)).size === list.length;
}

export function emptyJournal() {
  return { entries: [], drafts: [], notebookCategories: [] };
}

export function validJournalEntries(entries) {
  return unique(entries, validJournalEntry, (entry) => entry.id);
}

export function validJournalMeta(meta) {
  const reserved = new Set(notebookCategories.map(keyFor));
  return Boolean(meta && unique(meta.drafts, validDraft, (draft) => draft.id) &&
    unique(meta.notebookCategories, (name) => string(name) && Boolean(keyFor(name)) &&
      normalizeGoalCategory(name).length <= 80 && !reserved.has(keyFor(name)), keyFor));
}

export function decodeJournal(value) {
  const journal = Array.isArray(value) ? { ...emptyJournal(), entries: value } : value;
  if (!journal || !validJournalEntries(journal.entries) || !validJournalMeta(journal)) {
    throw new Error("DayFlow couldn’t read your saved journal. Your browser data was left intact.");
  }
  return journal;
}

export function journalStorageValue(journal) {
  return journal.drafts.length || journal.notebookCategories.length || journal.entries.some((entry) => entry.type)
    ? journal : journal.entries;
}

export function entryType(entry) {
  return entry.type ?? "inspiration";
}

export function journalEntryView(entry) {
  if (entry.type) return entry;
  return {
    ...entry, type: "inspiration", date: localDate(Date.parse(entry.createdAt)),
    title: string(entry.title) ? entry.title : undefined,
    tags: Array.isArray(entry.tags) ? entry.tags.filter(validTag) : undefined,
    content: textDocument(entry.quote), reflection: textDocument(entry.reflection),
    favourite: Boolean(entry.favourite), updatedAt: entry.createdAt,
  };
}

export function journalPreview(entry) {
  const text = normalizeGoalCategory(journalText(entry.content));
  const characters = Array.from(text);
  return characters.length <= 140 ? text : characters.slice(0, 140).join("").trimEnd() + "…";
}

export function sameJournalDraft(left, right) {
  const encode = (value) => JSON.stringify(value, (_key, nested) =>
    nested && typeof nested === "object" && !Array.isArray(nested)
      ? Object.fromEntries(Object.entries(nested).sort(([first], [second]) => first.localeCompare(second)))
      : nested
  );
  return encode(left) === encode(right);
}

export function journalRevision(entry) {
  // Include the saved fields so a restored copy with the same ID and date is still detected.
  const serialized = JSON.stringify(entry);
  let hash = 2166136261;
  for (let index = 0; index < serialized.length; index++) {
    hash = Math.imul(hash ^ serialized.charCodeAt(index), 16777619);
  }
  return `${entry.updatedAt ?? entry.createdAt}:${(hash >>> 0).toString(16)}`;
}

export function newJournalDraft(id, type, date, original = null, revisionFor = journalRevision) {
  const entry = original ? journalEntryView(original) : null;
  const fields = { type, date: entry?.date ?? date, content: entry?.content ?? textDocument() };
  if (entry?.title !== undefined) fields.title = entry.title;
  if (entry?.tags !== undefined) fields.tags = entry.tags;
  if (type === "diary") fields.mood = entry?.mood ?? "";
  if (type === "notebook") fields.category = entry?.category ?? "";
  if (type === "inspiration") {
    fields.category = entry?.category ?? "Other";
    fields.author = entry?.author ?? "";
    fields.reflection = entry?.reflection ?? textDocument();
  }
  return { id, entryId: original?.id ?? null, baseRevision: original ? revisionFor(original) : null, fields, updatedAt: new Date().toISOString() };
}

class JournalConflictError extends Error {
  constructor(message) {
    super(message);
    this.name = "JournalConflictError";
  }
}

export function putJournalDraft(journal, draft, expected) {
  if (!validDraft(draft)) throw new Error("The draft contains unsupported formatting or fields.");
  const stored = journal.drafts.find(({ id }) => id === draft.id) ?? null;
  if (!sameJournalDraft(stored, expected)) {
    throw new JournalConflictError("This draft changed in another tab. Reopen it or save your writing as a new entry.");
  }
  return { ...journal, drafts: [draft, ...journal.drafts.filter(({ id }) => id !== draft.id)] };
}

export function publishJournalDraft(journal, draft, dateTime, { copyId, expected, revisionFor = journalRevision } = {}) {
  if (expected !== undefined) {
    const stored = journal.drafts.find(({ id }) => id === draft.id) ?? null;
    if (!sameJournalDraft(stored, expected) && !copyId) {
      throw new JournalConflictError("This draft changed in another tab. Reopen it or save your writing as a new entry.");
    }
  }
  if (!isCalendarDate(draft.fields.date)) throw new Error("Choose a valid date.");
  if (!journalText(draft.fields.content).trim()) throw new Error("Write something before saving this entry.");

  const existing = draft.entryId && !copyId ? journal.entries.find(({ id }) => id === draft.entryId) : null;
  if (draft.entryId && !copyId && (!existing || (revisionFor(existing) !== draft.baseRevision && journalRevision(existing) !== draft.baseRevision))) {
    throw new JournalConflictError("The saved entry changed. Save as a new entry to keep both copies.");
  }
  const id = copyId ?? draft.entryId ?? draft.id;
  if (!existing && journal.entries.some((entry) => entry.id === id)) {
    throw new JournalConflictError("This entry was already saved. Save as a new entry to keep another copy.");
  }
  const entry = {
    ...draft.fields, id,
    createdAt: existing?.createdAt ?? dateTime, updatedAt: dateTime, favourite: Boolean(existing?.favourite),
  };
  if (!validJournalEntry(entry)) throw new Error("The entry contains unsupported formatting or fields.");
  const canRemoveDraft = !copyId || expected === undefined ||
    sameJournalDraft(journal.drafts.find((item) => item.id === draft.id) ?? null, expected);
  return {
    ...journal,
    entries: [entry, ...journal.entries.filter((item) => item.id !== id)],
    drafts: canRemoveDraft ? journal.drafts.filter((item) => item.id !== draft.id) : journal.drafts,
  };
}

export function notebookCategoryOptions(journal) {
  const names = new Map();
  for (const name of [...notebookCategories, ...journal.notebookCategories, ...journal.entries.filter((entry) => entry.type === "notebook").map((entry) => entry.category)]) {
    if (name && !names.has(keyFor(name))) names.set(keyFor(name), name);
  }
  return [...names.values()];
}

export function addNotebookCategory(journal, value) {
  const name = normalizeGoalCategory(value);
  if (!name || name.length > 80) throw new Error("Enter a category name with 1–80 characters.");
  if (notebookCategoryOptions(journal).some((existing) => keyFor(existing) === keyFor(name))) {
    throw new Error("A notebook category with this name already exists.");
  }
  return { ...journal, notebookCategories: [...journal.notebookCategories, name] };
}

export function filterJournalEntries(entries, filter) {
  const query = keyFor(filter.query);
  return entries.filter((entry) => {
    if ((filter.type && filter.type !== entry.type) || (filter.favourite && !entry.favourite) ||
        (filter.from && entry.date < filter.from) || (filter.to && entry.date > filter.to) ||
        (filter.category && keyFor(entry.category) !== keyFor(filter.category)) ||
        (filter.mood && entry.mood !== filter.mood)) return false;
    return !query || [
      journalText(entry.content), entry.mood, entry.category, entry.author,
      entry.reflection && journalText(entry.reflection), entry.title, entry.tags?.join(" "),
    ].some((field) => keyFor(field).includes(query));
  }).sort((first, second) => {
    const comparison = first.date.localeCompare(second.date) || Date.parse(first.createdAt) - Date.parse(second.createdAt);
    return filter.sort === "oldest" ? comparison : -comparison;
  });
}

function mergeBy(current, incoming, key) {
  const merged = new Map(current.map((item) => [key(item), item]));
  for (const item of incoming) if (!merged.has(key(item))) merged.set(key(item), item);
  return [...merged.values()];
}

export function restoreJournal(current, notes, meta, mode) {
  if (mode === "merge") return {
    entries: mergeBy(current.entries, notes, (entry) => entry.id),
    drafts: mergeBy(current.drafts, meta?.drafts ?? [], (draft) => draft.id),
    notebookCategories: mergeBy(current.notebookCategories, meta?.notebookCategories ?? [], keyFor),
  };

  if (meta) return { entries: notes, drafts: meta.drafts, notebookCategories: meta.notebookCategories };
  // Legacy replace only covered Inspiration. Keep newer sections and drafts.
  const typed = new Set(notes.map(entryType));
  typed.add("inspiration");
  return {
    ...current,
    entries: mergeBy(notes, current.entries.filter((entry) => !typed.has(entryType(entry))), (entry) => entry.id),
  };
}
