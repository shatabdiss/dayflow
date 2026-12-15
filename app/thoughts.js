import { useMemo, useRef, useState, useSyncExternalStore } from "react";
import dynamic from "next/dynamic";
import { BookOpen, BookText, NotebookPen, Plus, Quote, Star } from "lucide-react";
import { cloudJournalRevision } from "./cloud-sync-model";
import JournalContent from "./journal-content";
import {
  filterJournalEntries, inspirationCategories, journalEntryView, journalTabs, journalText,
  journalPreview, newJournalDraft, notebookCategoryOptions, sameJournalDraft,
} from "./journal-model";
import { journalFromSnapshot, readNotesSnapshot, subscribeToNotes, writeJournal } from "./notes-storage";
import { displayPlannerDate, PlannerCalendar, plannerField, plannerId, plannerLabel, plannerPrimary, plannerSecondary } from "./planner-ui";
import "./journal.css";

const JournalWriting = dynamic(() => import("./journal-writing"), {
  ssr: false,
  loading: () => <p role="status" className="text-sm text-slate-400">Opening writing space…</p>,
});
const icons = { diary: BookOpen, notebook: NotebookPen, inspiration: Quote };
const emptyFilters = { query: "", from: "", to: "", category: "", mood: "", favourite: false, sort: "newest" };
const serverSnapshot = () => null;
const ignoreStorage = () => () => {};

function entryLabel(entry) {
  return journalPreview(entry) || (entry.date ? displayPlannerDate(entry.date) : "Draft");
}

export default function MyJournal({ today, cloudJournal, legacyJournalDates, onCloudChange }) {
  const [type, setType] = useState("diary");
  const [tabFilters, setTabFilters] = useState({});
  const [searchAll, setSearchAll] = useState(false);
  const [allQuery, setAllQuery] = useState("");
  const [reading, setReading] = useState("");
  const [writing, setWriting] = useState(null);
  const [error, setError] = useState("");
  const [pendingDeletion, setPendingDeletion] = useState(null);
  const deleteDialog = useRef(null);
  const usingCloud = Boolean(cloudJournal);
  const readOnly = usingCloud && !onCloudChange;
  const snapshot = useSyncExternalStore(
    usingCloud ? ignoreStorage : subscribeToNotes, usingCloud ? serverSnapshot : readNotesSnapshot, serverSnapshot
  );
  const { journal, error: storageError } = useMemo(
    () => cloudJournal ? { journal: cloudJournal } : journalFromSnapshot(snapshot), [cloudJournal, snapshot]
  );
  const entries = useMemo(() => journal.entries.map((entry) => {
    const view = journalEntryView(entry);
    return legacyJournalDates && Object.hasOwn(legacyJournalDates, entry.id)
      ? { ...view, date: legacyJournalDates[entry.id] } : view;
  }), [journal, legacyJournalDates]);
  const savedEntry = entries.find(({ id }) => id === reading);
  const filters = tabFilters[type] ?? emptyFilters;
  const categoryOptions = notebookCategoryOptions(journal);
  const tabEntries = entries.filter((entry) => entry.type === type);
  const filterOptions = type === "diary"
    ? [...new Set(tabEntries.map((entry) => entry.mood).filter(Boolean))].sort()
    : type === "notebook" ? categoryOptions : inspirationCategories;
  const results = filterJournalEntries(entries, searchAll ? { query: allQuery } : { ...filters, type });
  const tabDrafts = journal.drafts.filter((draft) => draft.fields.type === type).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const ready = (usingCloud || snapshot !== null) && today && !storageError;

  function update(change) {
    if (readOnly) return false;
    try {
      (onCloudChange ?? writeJournal)(change);
      setError("");
      return true;
    } catch (failure) {
      setError(failure.message);
      return false;
    }
  }

  function filter(changes) {
    setTabFilters((previous) => ({ ...previous, [type]: { ...(previous[type] ?? emptyFilters), ...changes } }));
  }

  function selectTab(tab) {
    setType(tab);
    setSearchAll(false);
    setReading("");
    setError("");
  }

  function openEntry(entry) {
    setType(entry.type);
    setSearchAll(false);
    setReading(entry.id);
    setError("");
    document.getElementById("thoughts")?.scrollIntoView({ block: "start" });
  }

  function openWriter(entry = null) {
    const original = entry && journal.entries.find(({ id }) => id === entry.id);
    const savedDraft = original && journal.drafts.find((draft) => draft.entryId === original.id);
    const draft = savedDraft ?? newJournalDraft(plannerId(), entry?.type ?? type, today, original || null,
      usingCloud ? cloudJournalRevision : undefined);
    if (!savedDraft && entry && usingCloud) draft.fields.date = entry.date;
    setWriting({ draft, persisted: Boolean(savedDraft) });
    setError("");
    document.getElementById("thoughts")?.scrollIntoView({ block: "start" });
  }

  function confirmDeletion(entry) {
    setError("");
    setPendingDeletion({ id: entry.id, label: entryLabel(entry) });
    deleteDialog.current.showModal();
  }

  function deleteEntry() {
    if (!pendingDeletion) return;
    const removed = update((data) => ({
      ...data,
      entries: data.entries.filter(({ id }) => id !== pendingDeletion.id),
    }));
    if (removed) closeDeletion();
  }

  function closeDeletion() {
    deleteDialog.current.close();
    setPendingDeletion(null);
    setError("");
  }

  function toggleFavourite(entry) {
    update((data) => ({
      ...data,
      entries: data.entries.map((item) => item.id === entry.id ? { ...item, favourite: !item.favourite } : item),
    }));
  }

  function resumeDraft(draft) {
    setWriting({ draft, persisted: true });
    setReading("");
    setError("");
  }

  function discardDraft(draft) {
    if (!window.confirm("Discard this draft? Any published entry will be kept.")) return;
    update((data) => {
      const saved = data.drafts.find(({ id }) => id === draft.id);
      if (saved && !sameJournalDraft(saved, draft)) {
        throw new Error("This draft changed in another tab. Reopen it before discarding it.");
      }
      return { ...data, drafts: data.drafts.filter(({ id }) => id !== draft.id) };
    });
  }

  return (
    <section id="thoughts" aria-labelledby="journal-title" className="dashboard-panel mt-5 scroll-mt-5 p-4 sm:p-6">
      <header className="mb-4">
        <h2 id="journal-title" className="flex items-center gap-3 text-lg font-semibold">
          <span className="dashboard-heading-icon"><BookText size={18} aria-hidden="true" /></span>
          My Journal
        </h2>
        <p className="mt-2 text-sm text-slate-300">A personal space for your memories, thoughts, ideas, and inspiration.</p>
      </header>
      {((!pendingDeletion && error) || storageError) && <p role="alert" className="mb-4 rounded-lg border border-rose-900 p-3 text-sm text-rose-300">{storageError || error}</p>}

      {writing ? (
        <JournalWriting
          key={writing.draft.id}
          draft={writing.draft}
          persisted={writing.persisted}
          saveJournal={onCloudChange}
          revisionFor={usingCloud ? cloudJournalRevision : undefined}
          categories={categoryOptions}
          onClose={() => setWriting(null)}
          onPublished={(id) => { setWriting(null); setReading(id); }}
        />
      ) : (
        <>
          <dl className="mb-4 grid grid-cols-3 gap-2 sm:gap-3">
            {Object.entries(journalTabs).map(([tab, { label }]) => {
              const Icon = icons[tab];
              return (
                <div key={tab} className="dashboard-inset min-w-0 rounded-xl p-2.5 sm:p-4">
                  <dt className="flex flex-wrap items-center gap-1 text-xs text-slate-300 sm:gap-2 sm:text-sm">
                    <Icon size={15} className="shrink-0 text-teal-300" aria-hidden="true" /> {label} Entries
                  </dt>
                  <dd className="mt-1 text-xl font-semibold tabular-nums text-teal-300">{entries.filter((entry) => entry.type === tab).length}</dd>
                </div>
              );
            })}
          </dl>

          <div role="group" aria-label="Journal tabs" className="mb-4 flex flex-wrap gap-2 border-b border-slate-700 pb-3">
            {Object.entries(journalTabs).map(([tab, { label }]) => (
              <button key={tab} type="button" aria-pressed={type === tab} onClick={() => selectTab(tab)} className={type === tab ? plannerPrimary : plannerSecondary}>
                {label}
              </button>
            ))}
          </div>

          {savedEntry ? (
            <JournalReader entry={savedEntry} onBack={() => setReading("")} onFavourite={readOnly ? undefined : toggleFavourite} onEdit={readOnly ? undefined : openWriter} />
          ) : (
            <>
              <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="text-lg font-semibold">{journalTabs[type].label}</h3>
                  <p className="text-sm text-slate-300">{journalTabs[type].description}</p>
                </div>
                {!readOnly && <button type="button" disabled={!ready} onClick={() => openWriter()} className={plannerPrimary + " inline-flex items-center gap-2"}>
                  <Plus size={16} aria-hidden="true" /> New Entry
                </button>}
              </div>

              {tabDrafts.length > 0 && (
                <section aria-labelledby="journal-drafts" className="dashboard-inset mb-4 rounded-xl p-3">
                  <h4 id="journal-drafts" className="mb-2 font-semibold">{readOnly ? "Saved Drafts" : "Continue Writing"}</h4>
                  <ul className="divide-y divide-slate-700">
                    {tabDrafts.map((draft) => (
                      <li key={draft.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                        {readOnly ? (
                          <details className="min-w-0 w-full">
                            <summary className="cursor-pointer text-sm text-teal-300">{entryLabel(draft.fields)}</summary>
                            <JournalContent document={draft.fields.content} />
                            {draft.fields.reflection && journalText(draft.fields.reflection).trim() && (
                              <div className="mt-2 border-l-2 border-teal-400/50 pl-3">
                                <h5 className="font-semibold">Reflection</h5>
                                <JournalContent document={draft.fields.reflection} />
                              </div>
                            )}
                          </details>
                        ) : <span className="min-w-0 text-sm text-slate-200 wrap-anywhere">{entryLabel(draft.fields)}</span>}
                        {!readOnly && <div className="flex flex-wrap gap-2">
                          <button type="button" onClick={() => resumeDraft(draft)} className={plannerSecondary}>Continue Writing</button>
                          <button type="button" onClick={() => discardDraft(draft)} className={plannerSecondary}>Discard Draft</button>
                        </div>}
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              <div className="mb-4 space-y-3">
                <label className={plannerLabel}>
                  {searchAll ? "Search all journal entries" : `Search ${journalTabs[type].label.toLowerCase()}`}
                  <input type="search" value={searchAll ? allQuery : filters.query} onChange={(event) => {
                    if (searchAll) setAllQuery(event.target.value);
                    else filter({ query: event.target.value });
                  }} className={plannerField} />
                </label>
                <label className="flex items-center gap-2 text-sm text-slate-300">
                  <input type="checkbox" checked={searchAll} onChange={(event) => {
                    if (event.target.checked && !allQuery) setAllQuery(filters.query);
                    setSearchAll(event.target.checked);
                  }} className="size-4 accent-teal-300" />
                  Search all tabs
                </label>

                {!searchAll && (
                  <JournalFilters
                    filters={filters}
                    type={type}
                    options={filterOptions}
                    onChange={filter}
                    dates={tabEntries}
                    today={today}
                  />
                )}
              </div>

              <h4 className="mb-2 font-semibold">{searchAll ? "Journal search results" : "Entries"}</h4>
              {results.length > 0 ? (
                <ul className="grid gap-3 md:grid-cols-2">
                  {results.map((entry) => (
                    <li key={entry.id} className="dashboard-inset flex min-w-0 flex-col justify-between rounded-xl p-4">
                      <div className="flex min-w-0 items-start justify-between gap-2">
                        <button
                          type="button"
                          className={`min-w-0 text-left leading-relaxed wrap-anywhere hover:text-teal-300 ${entry.type === "inspiration" ? "font-semibold text-slate-100" : "text-sm text-slate-200"}`}
                          onClick={() => openEntry(entry)}
                        >
                          {entryLabel(entry)}
                        </button>
                        <FavouriteButton entry={entry} onToggle={readOnly ? undefined : toggleFavourite} />
                      </div>
                      <EntryMetadata entry={entry} showType={searchAll} />
                      {!readOnly && <div className="mt-3 flex flex-wrap gap-2">
                        <button type="button" onClick={() => openWriter(entry)} aria-label={`Edit entry: ${entryLabel(entry)}`} className={plannerSecondary}>Edit</button>
                        <button type="button" onClick={() => confirmDeletion(entry)} aria-label={`Delete entry: ${entryLabel(entry)}`} className={plannerSecondary}>Delete</button>
                      </div>}
                    </li>
                  ))}
                </ul>
              ) : <p role="status" className="text-sm text-slate-400">{tabEntries.length || searchAll ? "No entries match your search or filters." : "No entries yet."}</p>}
            </>
          )}
        </>
      )}

      <dialog
        ref={deleteDialog}
        onCancel={(event) => {
          event.preventDefault();
          closeDeletion();
        }}
        aria-labelledby="journal-delete-title"
        aria-describedby="journal-delete-description"
        className="dashboard-panel fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg overflow-y-auto p-5 text-slate-100 sm:p-6 backdrop:bg-slate-950/80"
      >
        <h3 id="journal-delete-title" className="text-lg font-semibold">Delete journal entry?</h3>
        <p id="journal-delete-description" className="mt-2 text-sm text-slate-300 wrap-anywhere">
          Delete “{pendingDeletion?.label}”?
        </p>
        {pendingDeletion && error && <p role="alert" className="mt-3 text-sm text-rose-300">{error}</p>}
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <button type="button" onClick={closeDeletion} className={plannerSecondary}>Cancel</button>
          <button type="button" onClick={deleteEntry} className={plannerPrimary}>Delete</button>
        </div>
      </dialog>
    </section>
  );
}

function JournalFilters({ filters, type, options, onChange, dates, today }) {
  const filterField = type === "diary" ? "mood" : "category";
  const date = filters.from || today;
  return (
    <div className="flex flex-wrap items-start gap-2">
      {type === "diary" && date && (
        <details className="dashboard-inset max-w-full rounded-xl px-3 py-2">
          <summary className="cursor-pointer text-sm font-semibold text-teal-300">Diary calendar</summary>
          <div className="mt-2 w-72 max-w-full">
            <PlannerCalendar key={date.slice(0, 7)} selected={date} today={today} plans={dates} markLabel="journal entry" onSelect={(day) => onChange({ from: day, to: day })} />
          </div>
        </details>
      )}
      <details className="dashboard-inset min-w-0 flex-1 rounded-xl px-3 py-2">
        <summary className="cursor-pointer text-sm font-semibold text-teal-300">Filters and sorting</summary>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          <label className={plannerLabel}>
            From date
            <input type="date" value={filters.from} max={filters.to || undefined} onChange={(event) => onChange({ from: event.target.value })} className={plannerField} />
          </label>
          <label className={plannerLabel}>
            To date
            <input type="date" value={filters.to} min={filters.from || undefined} onChange={(event) => onChange({ to: event.target.value })} className={plannerField} />
          </label>
          <label className={plannerLabel}>
            Filter by {filterField}
            <select value={filters[filterField]} onChange={(event) => onChange({ [filterField]: event.target.value })} className={plannerField}>
              <option value="">{type === "diary" ? "All moods" : "All categories"}</option>
              {options.map((option) => <option key={option}>{option}</option>)}
            </select>
          </label>
          <label className={plannerLabel}>
            Sort entries
            <select value={filters.sort} onChange={(event) => onChange({ sort: event.target.value })} className={plannerField}>
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
            </select>
          </label>
          <label className="flex items-center gap-2 text-sm text-slate-300">
            <input type="checkbox" checked={filters.favourite} onChange={(event) => onChange({ favourite: event.target.checked })} className="size-4 accent-teal-300" />
            Favourites only
          </label>
        </div>
      </details>
      {(filters.from || filters.to || filters.category || filters.mood || filters.favourite) && (
        <button type="button" onClick={() => onChange({ ...emptyFilters, query: filters.query, sort: filters.sort })} className={plannerSecondary}>Clear filters</button>
      )}
    </div>
  );
}

function FavouriteButton({ entry, onToggle }) {
  if (!onToggle) return entry.favourite ? <Star role="img" aria-label="Favourite" size={18} className="shrink-0 fill-current text-teal-300" /> : null;
  return (
    <button
      type="button"
      onClick={() => onToggle(entry)}
      aria-label={`Favourite: ${entryLabel(entry)}`}
      aria-pressed={entry.favourite}
      className={`shrink-0 rounded-lg p-2 hover:bg-teal-400/10 ${entry.favourite ? "text-teal-300" : "text-slate-400"}`}
    >
      <Star size={18} fill={entry.favourite ? "currentColor" : "none"} aria-hidden="true" />
    </button>
  );
}

function EntryMetadata({ entry, showType, showDate = true }) {
  const parts = [showType ? journalTabs[entry.type].label : "", entry.category, entry.mood, entry.author].filter(Boolean);
  if (!showDate && !parts.length) return null;
  return (
    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-slate-400">
      {showDate && <time dateTime={entry.date} className="font-medium text-slate-300">{displayPlannerDate(entry.date)}</time>}
      {parts.map((part, index) => <span key={index} className="wrap-anywhere">{(showDate || index > 0) && "· "}{part}</span>)}
    </div>
  );
}

function JournalReader({ entry, onBack, onFavourite, onEdit }) {
  return (
    <article className="dashboard-inset mx-auto max-w-3xl min-w-0 rounded-2xl px-4 py-5 sm:px-8">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <button type="button" onClick={onBack} className={plannerSecondary}>Back to Entries</button>
        {onEdit && <button type="button" onClick={() => onEdit(entry)} className={plannerSecondary}>Edit Entry</button>}
        <FavouriteButton entry={entry} onToggle={onFavourite} />
      </div>
      <h3 className="text-2xl font-semibold wrap-anywhere"><time dateTime={entry.date}>{displayPlannerDate(entry.date)}</time></h3>
      <EntryMetadata entry={entry} showDate={false} />
      {entry.title?.trim() && <p className="mt-2 font-medium text-slate-200 wrap-anywhere">{entry.title}</p>}
      {entry.tags?.length > 0 && <p className="mt-2 text-sm text-teal-300 wrap-anywhere">{entry.tags.join(" · ")}</p>}
      <div className="mt-4 border-t border-slate-700 pt-4">
        <JournalContent document={entry.content} />
      </div>
      {entry.reflection && journalText(entry.reflection).trim() && (
        <section className="mt-5 border-l-2 border-teal-400/50 pl-4">
          <h4 className="mb-1 font-semibold">Reflection</h4>
          <JournalContent document={entry.reflection} />
        </section>
      )}
    </article>
  );
}
