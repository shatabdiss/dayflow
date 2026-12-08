import { useCallback, useEffect, useRef, useState } from "react";
import JournalEditor from "./journal-editor";
import { addNotebookCategory, diaryMoods, inspirationCategories, journalTabs, publishJournalDraft, putJournalDraft } from "./journal-model";
import { writeJournal } from "./notes-storage";
import { plannerField, plannerId, plannerLabel, plannerPrimary, plannerSecondary } from "./planner-ui";
import { normalizeGoalCategory } from "./goal-categories";

function parseTags(text) {
  const tags = new Map();
  for (const part of text.split(",")) {
    const tag = part.trim();
    if (tag && !tags.has(tag.toLowerCase())) tags.set(tag.toLowerCase(), tag);
  }
  return [...tags.values()];
}

export default function JournalWriting({ draft, persisted, categories, onClose, onPublished }) {
  const current = useRef(draft);
  const lastSaved = useRef(persisted ? draft : null);
  const dirty = useRef(false);
  const timer = useRef(null);
  const [fields, setFields] = useState(draft.fields);
  const [tagText, setTagText] = useState(draft.fields.tags?.join(", ") ?? "");
  const [status, setStatus] = useState(persisted ? "Draft saved" : "No draft saved yet");
  const [error, setError] = useState("");
  const [canCopy, setCanCopy] = useState(false);
  const [addingCategory, setAddingCategory] = useState(false);
  const [categoryName, setCategoryName] = useState("");
  const [categoryError, setCategoryError] = useState("");
  const { type } = fields;

  const flush = useCallback((updateStatus = true) => {
    window.clearTimeout(timer.current);
    if (!dirty.current) return true;
    const next = { ...current.current, updatedAt: new Date().toISOString() };
    try {
      writeJournal((journal) => putJournalDraft(journal, next, lastSaved.current));
      lastSaved.current = next;
      current.current = next;
      dirty.current = false;
      if (updateStatus) {
        setStatus("Draft saved");
        setError("");
      }
      return true;
    } catch (failure) {
      if (updateStatus) {
        setStatus("Unsaved changes");
        setError(failure.message);
        if (failure.name === "JournalConflictError") setCanCopy(true);
      }
      return false;
    }
  }, []);

  useEffect(() => {
    function pageLeaving() { flush(false); }
    function visibilityChanged() {
      if (document.visibilityState === "hidden") flush();
    }
    window.addEventListener("pagehide", pageLeaving);
    document.addEventListener("visibilitychange", visibilityChanged);
    return () => {
      window.removeEventListener("pagehide", pageLeaving);
      document.removeEventListener("visibilitychange", visibilityChanged);
      window.clearTimeout(timer.current);
    };
  }, [flush]);

  function update(name, value) {
    const next = { ...current.current.fields, [name]: value };
    current.current = { ...current.current, fields: next };
    dirty.current = true;
    if (name !== "content" && name !== "reflection") setFields(next);
    setStatus("Saving draft…");
    setError("");
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(flush, 350);
  }

  function save(copy = false) {
    window.clearTimeout(timer.current);
    const copyId = copy ? plannerId() : undefined;
    try {
      writeJournal((journal) => publishJournalDraft(journal, current.current, new Date().toISOString(), {
        copyId, expected: lastSaved.current,
      }));
      dirty.current = false;
      onPublished(copyId ?? draft.entryId ?? draft.id);
    } catch (failure) {
      if (failure.name === "JournalConflictError") setCanCopy(true);
      flush();
      setError(failure.message);
    }
  }

  function saveCategory() {
    try {
      writeJournal((journal) => addNotebookCategory(journal, categoryName));
      update("category", normalizeGoalCategory(categoryName));
      setAddingCategory(false);
      setCategoryName("");
      setCategoryError("");
    } catch (failure) {
      setCategoryError(failure.message);
    }
  }

  return (
    <form
      aria-label={`Write ${journalTabs[type].label} entry`}
      className="dashboard-inset space-y-5 rounded-2xl p-4 sm:p-6"
      onSubmit={(event) => { event.preventDefault(); if (!addingCategory) save(); }}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="text-xl font-semibold">{draft.entryId ? "Edit" : "Write"} · {journalTabs[type].label}</h3>
        <p role="status" aria-live="polite" className="text-sm text-slate-300">{status}</p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <label className={plannerLabel + " lg:col-span-2"}>
          {type === "notebook" ? "Title" : "Title (optional)"}
          <input name="title" value={fields.title} required={type === "notebook"} onChange={(event) => update("title", event.target.value)} className={plannerField} />
        </label>
        <label className={plannerLabel}>
          Entry date
          <input name="date" type="date" min="0001-01-01" max="9999-12-31" required value={fields.date} onChange={(event) => update("date", event.target.value)} className={plannerField} />
        </label>
        {type === "diary" && (
          <label className={plannerLabel}>
            Mood (optional)
            <select value={fields.mood} onChange={(event) => update("mood", event.target.value)} className={plannerField}>
              <option value="">Choose a mood</option>
              {diaryMoods.map((mood) => <option key={mood}>{mood}</option>)}
            </select>
          </label>
        )}
        {type === "notebook" && (
          <div className="space-y-2">
            <label className={plannerLabel}>
              Category (optional)
              <select
                value={addingCategory ? "add" : fields.category ? "category:" + fields.category : ""}
                onChange={(event) => {
                  if (event.target.value === "add") setAddingCategory(true);
                  else {
                    update("category", event.target.value.slice("category:".length));
                    setAddingCategory(false);
                  }
                }}
                className={plannerField}
              >
                <option value="">No category</option>
                {[...new Set([...categories, fields.category])].filter(Boolean).map((category) => <option key={category} value={"category:" + category}>{category}</option>)}
                <option value="add">Add custom category</option>
              </select>
            </label>
            {addingCategory && (
              <div className="space-y-2">
                <label className={plannerLabel}>
                  Category name
                  <input value={categoryName} maxLength={80} onChange={(event) => { setCategoryName(event.target.value); setCategoryError(""); }} className={plannerField} />
                </label>
                {categoryError && <p role="alert" className="text-sm text-rose-300">{categoryError}</p>}
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={saveCategory} className={plannerSecondary}>Add Category</button>
                  <button type="button" onClick={() => setAddingCategory(false)} className={plannerSecondary}>Cancel Category</button>
                </div>
              </div>
            )}
          </div>
        )}
        {type === "inspiration" && (
          <>
            <label className={plannerLabel + " lg:col-span-2"}>
              Author or source (optional)
              <input value={fields.author} onChange={(event) => update("author", event.target.value)} className={plannerField} />
            </label>
            <label className={plannerLabel}>
              Category
              <select value={fields.category} onChange={(event) => update("category", event.target.value)} className={plannerField}>
                {inspirationCategories.map((category) => <option key={category}>{category}</option>)}
              </select>
            </label>
          </>
        )}
        <label className={plannerLabel + " lg:col-span-2"}>
          Tags (optional, comma-separated)
          <input value={tagText} onChange={(event) => {
            setTagText(event.target.value);
            update("tags", parseTags(event.target.value));
          }} className={plannerField} />
        </label>
      </div>

      <JournalEditor label={type === "inspiration" ? "Quote or thought" : "Journal content"} content={draft.fields.content} onChange={(content) => update("content", content)} />
      {type === "inspiration" && (
        <JournalEditor label="Reflection (optional)" content={draft.fields.reflection} onChange={(content) => update("reflection", content)} compact />
      )}

      {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" disabled={addingCategory} className={plannerPrimary}>Save Entry</button>
        {canCopy && <button type="button" onClick={() => save(true)} className={plannerSecondary}>Save as New Entry</button>}
        <button type="button" onClick={() => { if (flush()) onClose(); }} className={plannerSecondary}>Cancel</button>
        <p className="text-sm text-slate-400">Drafts stay in Continue Writing.</p>
      </div>
    </form>
  );
}
