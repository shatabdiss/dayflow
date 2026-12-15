import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Download, History, Trash2 } from "lucide-react";
import { activityHistoryNavigation, summarizeActivityDay } from "./activity-history-model";
import SessionEditor from "./session-editor";
import { categoryFor, formatTime, sessionCategory, sessionName } from "./tracker";

const fullDate = new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeZone: "UTC" });
const startTime = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short" });
const emptyToday = "No activities tracked today yet. Start tracking your activities to see them here.";

function sessionCount(count) {
  return `${count} ${count === 1 ? "session" : "sessions"}`;
}

function dayLabel(date) {
  return fullDate.format(new Date(`${date}T00:00:00Z`));
}

export default function ActivityHistory({
  records, totalCount, today, ready, range, invalidRange, exportError,
  onRangeChange, onClearFilter, onExport, readOnly = false, cloudHistory = readOnly, initialDate = "", savedDates = [], ...sessionActions
}) {
  const [selectedDate, setSelectedDate] = useState(initialDate);
  const { startDate, endDate } = range;
  const filtering = Boolean(startDate || endDate);
  const latestSaved = savedDates.at(-1);
  const navigationLimits = cloudHistory ? {
    earliest: "0000-01-01", latest: latestSaved > today ? latestSaved : today,
  } : undefined;
  const navigation = invalidRange ? null : activityHistoryNavigation(today, selectedDate, range, navigationLimits);
  const day = navigation?.day;
  const summary = useMemo(() => day ? summarizeActivityDay(records, day) : null, [records, day]);
  const isToday = day === today;

  function selectDay(date) {
    if (date !== day) sessionActions.onEditingChange(null);
    setSelectedDate(date === today ? "" : date);
  }

  function changeRange(name, value) {
    onRangeChange(name, value);
    const updatedRange = { ...range, [name]: value };
    const next = activityHistoryNavigation(today, day ?? selectedDate, updatedRange, navigationLimits);
    if (next) selectDay(next.day);
  }

  function clearFilter() {
    selectDay(today);
    onClearFilter();
  }

  return (
    <section id="history" aria-labelledby="activity-history-title" className="dashboard-panel scroll-mt-5 p-4 sm:p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 id="activity-history-title" className="flex items-center gap-3 text-lg font-semibold">
          <span className="dashboard-heading-icon"><History size={18} aria-hidden="true" /></span>
          Activity History
        </h2>
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-sm text-slate-400">
            {filtering ? `${records.length} of ${sessionCount(totalCount)}` : sessionCount(totalCount)}
          </span>
          <button type="button" onClick={onExport} disabled={!ready} className="dashboard-inset inline-flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold text-teal-300 hover:border-teal-400">
            <Download size={16} aria-hidden="true" /> Export CSV
          </button>
        </div>
      </div>
      <div className="dashboard-inset mb-3 grid grid-cols-1 items-end gap-3 rounded-xl p-3 sm:grid-cols-[auto_auto_1fr]">
        <label className="flex flex-col gap-2 text-sm text-slate-300">
          Start Date
          <input type="date" value={startDate} onChange={(event) => changeRange("startDate", event.target.value)} aria-invalid={invalidRange} className="dashboard-field min-w-0 px-3 py-2" />
        </label>
        <label className="flex flex-col gap-2 text-sm text-slate-300">
          End Date
          <input type="date" value={endDate} onChange={(event) => changeRange("endDate", event.target.value)} aria-invalid={invalidRange} className="dashboard-field min-w-0 px-3 py-2" />
        </label>
        <button type="button" onClick={clearFilter} disabled={!filtering} className="justify-self-start rounded-lg px-3 py-2 text-sm font-semibold text-teal-300 hover:bg-teal-400/10">
          Clear Filter
        </button>
      </div>
      {filtering && <p className="mb-3 text-sm text-teal-300">Filtered history · CSV uses this date range.</p>}
      {exportError && !invalidRange && !records.length && <p role="status" className="mb-3 text-sm text-slate-300">{exportError}</p>}
      {invalidRange && (
        <p role="alert" className="text-sm text-amber-200">Choose valid dates and an end date on or after the start date.</p>
      )}
      {!invalidRange && today && !navigation && (
        <p role="status" className="text-sm text-slate-400">The selected range has no dates on or before today.</p>
      )}
      {cloudHistory && navigation && savedDates.some((date) =>
        (!startDate || date >= startDate) && (!endDate || date <= endDate)
      ) && (
        <label className="mb-3 flex max-w-xs flex-col gap-2 text-sm text-slate-300">
          Jump to a recorded day
          <select value={savedDates.includes(day) ? day : ""} onChange={(event) => event.target.value && selectDay(event.target.value)} className="dashboard-field px-3 py-2">
            <option value="" disabled>Choose a recorded day</option>
            {savedDates.filter((date) => (!startDate || date >= startDate) && (!endDate || date <= endDate)).toReversed().map((date) => (
              <option key={date} value={date}>{date}</option>
            ))}
          </select>
        </label>
      )}
      {summary && (
        <section aria-labelledby="selected-history-title" className="space-y-3 border-t border-slate-800 pt-3">
          <div aria-live="polite" aria-atomic="true">
            <h3 id="selected-history-title" className="font-semibold">{isToday ? "Today’s History" : "Selected Day’s History"}</h3>
            <div className="mt-1 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <time dateTime={day} className="text-sm text-slate-300">{dayLabel(day)}</time>
              <span className="inline-flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm text-slate-400">
                <span>{sessionCount(summary.sessions.length)}</span>
                <span className="font-mono font-semibold tabular-nums text-teal-300">{formatTime(summary.duration)}</span>
              </span>
            </div>
          </div>

          <nav aria-label="Activity history dates" className="flex flex-wrap items-center gap-2">
            <button type="button" disabled={!navigation.previous} onClick={() => selectDay(navigation.previous)} className="dashboard-inset inline-flex items-center gap-1 rounded-lg px-2.5 py-2 text-sm font-semibold text-teal-300 hover:border-teal-400">
              <ChevronLeft size={16} aria-hidden="true" /> Previous
            </button>
            <button type="button" disabled={!navigation.next} onClick={() => selectDay(navigation.next)} className="dashboard-inset inline-flex items-center gap-1 rounded-lg px-2.5 py-2 text-sm font-semibold text-teal-300 hover:border-teal-400">
              Next <ChevronRight size={16} aria-hidden="true" />
            </button>
            {navigation.canReturnToday && (
              <button type="button" onClick={() => selectDay(today)} className="rounded-lg px-2.5 py-2 text-sm font-semibold text-teal-300 hover:bg-teal-400/10">Today</button>
            )}
          </nav>

          {summary.sessions.length
            ? <SessionList readOnly={readOnly} sessions={summary.sessions} {...sessionActions} />
            : <p className="text-sm text-slate-400">{isToday && !readOnly ? emptyToday : "No activities recorded on this day."}</p>}
        </section>
      )}
    </section>
  );
}

function SessionList({ sessions, readOnly, editingSession, onEditingChange, onSaveSession, onDeleteSession }) {
  return (
    <ul className="mt-2 space-y-2">
      {sessions.map((item) => {
        const name = sessionName(item);
        const category = sessionCategory(item);
        const details = [name !== category ? name : "", item.description !== name ? item.description : ""].filter(Boolean).join(" · ");
        const isEditing = (editingSession?.sessionKey ?? editingSession?.id) === (item.sessionKey ?? item.id);

        return (
          <li key={item.sessionKey ?? item.id} className="dashboard-inset rounded-xl px-3 py-2.5">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
              <div className="min-w-0 flex-1 basis-44">
                <h4 className="font-medium wrap-anywhere">{category}</h4>
                {details && <p className="text-sm text-slate-300 wrap-anywhere">{details}</p>}
                <time dateTime={item.date} className="mt-1 block text-sm text-slate-400">{startTime.format(new Date(item.date))}</time>
              </div>
              <div className="flex shrink-0 items-center gap-2 sm:gap-3">
                <span className="text-sm font-semibold tabular-nums text-teal-400">{formatTime(item.duration)}</span>
                {!readOnly && <button type="button" onClick={() => onEditingChange(isEditing ? null : item)} aria-label={`Edit ${name} session`} aria-expanded={isEditing} className="rounded-lg px-2 py-2 text-sm text-teal-400 hover:bg-teal-400/10">Edit</button>}
                {!readOnly && categoryFor(item.activity) === "Other" && (
                  <button type="button" onClick={() => onDeleteSession(item)} aria-label={`Delete ${name} session`} title="Delete session" className="rounded-lg p-2 text-slate-400 hover:bg-rose-400/10 hover:text-rose-400">
                    <Trash2 size={17} aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
            {!readOnly && isEditing && <SessionEditor record={editingSession} onSave={onSaveSession} onCancel={() => onEditingChange(null)} />}
          </li>
        );
      })}
    </ul>
  );
}
