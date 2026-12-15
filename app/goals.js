import { useEffect, useMemo, useState } from "react";
import { Plus, Target, Trash2 } from "lucide-react";
import GoalCategoryManager from "./goal-category-manager";
import { deleteCustomGoalCategory, goalCategories, normalizeGoalCategory, saveCustomGoalCategory } from "./goal-categories";
import GoalForm, { goalField, goalLabel, goalPrimaryButton, goalSecondaryButton } from "./goal-form";
import { createGoal, goalTypes, measurementKey, recurrenceLabels, reachedTarget, removeGoal as removeGoalFromList, trackingMethods, unitLabel, validQuantity } from "./goal-model";
import { changeGoalState, goalProgress, manualQuantity } from "./goal-progress";

const filters = ["All", "Active", "Completed", "Archived"];
const quantityFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 4 });

function quantity(value) {
  return quantityFormat.format(value);
}

function periodLabel(progress) {
  if (!progress.end) return "Overall progress";
  return progress.start === progress.end ? progress.start : `${progress.start} – ${progress.end}`;
}

function savePeriodUpdates(goal, periodUpdates) {
  if (periodUpdates.length === 0) return goal;
  const periods = new Map(goal.history.map((period) => [period.key, period]));
  for (const period of periodUpdates) periods.set(period.key, period);
  return { ...goal, history: [...periods.values()] };
}

export default function Goals({ goals, customCategories, activities, completedSessions, today, ready, onSave, readOnly = false }) {
  const [filter, setFilter] = useState("All");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [editor, setEditor] = useState(null);
  const [error, setError] = useState("");
  const views = useMemo(
    () => today ? goals.map((goal) => goalProgress(goal, completedSessions, today)) : [],
    [goals, completedSessions, today]
  );

  // Save new periods and late credit while keeping archived achievements.
  useEffect(() => {
    if (!readOnly && ready && views.some(({ periodUpdates }) => periodUpdates.length > 0)) {
      onSave({ goals: views.map(({ goal, periodUpdates }) => savePeriodUpdates(goal, periodUpdates)) }, setError);
    }
  }, [onSave, ready, readOnly, views]);

  const categories = [...goalCategories.filter((category) => category !== "Other"), ...customCategories, "Other"];
  const activeCategory = categories.includes(categoryFilter) ? categoryFilter : "";
  const categoryViews = activeCategory ? views.filter(({ goal }) => goal.category === activeCategory) : views;
  const visible = categoryViews.filter(({ goal, status }) => (
    filter === "All" ||
    (filter === "Active" && goal.state === "active" && status !== "Completed") ||
    (filter === "Completed" && goal.state !== "archived" && status === "Completed") ||
    (filter === "Archived" && goal.state === "archived")
  ));
  const stats = {
    Total: categoryViews.length,
    Active: categoryViews.filter(({ goal, status }) => goal.state === "active" && status !== "Completed").length,
    Completed: categoryViews.filter(({ goal, status }) => goal.state !== "archived" && status === "Completed").length,
    Overdue: categoryViews.filter(({ goal, status }) => goal.state !== "archived" && status === "Overdue").length,
  };

  function saveChanges(update) {
    return onSave({ goals: update(goalsWithPeriodUpdates()) }, setError);
  }

  function goalsWithPeriodUpdates() {
    return views.map(({ goal, periodUpdates }) => savePeriodUpdates(goal, periodUpdates));
  }

  function changeCategory(update, reportError) {
    try {
      const changes = update({ customGoalCategories: customCategories, goals: goalsWithPeriodUpdates() });
      return onSave(changes, reportError);
    } catch (failure) {
      reportError(failure.message);
      return false;
    }
  }

  function saveCategory(name, previous, reportError) {
    const saved = changeCategory((data) => saveCustomGoalCategory(data, name, previous), reportError);
    if (saved && previous && previous === activeCategory) setCategoryFilter(normalizeGoalCategory(name));
    return saved;
  }

  function deleteCategory(category, replacement, reportError) {
    const saved = changeCategory((data) => deleteCustomGoalCategory(data, category, replacement), reportError);
    if (saved && category === activeCategory) setCategoryFilter(replacement);
    return saved;
  }

  function updateGoal(id, update) {
    return saveChanges((current) => current.map((goal) => goal.id === id ? update(goal) : goal));
  }

  function saveGoal(fields) {
    if (editor.mode === "edit" && !goals.some((goal) => goal.id === editor.goal.id)) {
      setError("This goal was removed in another tab. Close the editor to add a new one.");
      return;
    }
    const saved = editor.mode === "edit"
      ? updateGoal(editor.goal.id, (goal) => ({ ...goal, ...fields }))
      : saveChanges((current) => [
          ...current,
          createGoal(crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`, fields),
        ]);
    if (saved) setEditor(null);
  }

  function removeGoal(goal) {
    if (!window.confirm(`Delete “${goal.title}” and its progress history?`)) return;
    if (onSave({ goals: (current) => removeGoalFromList(current, goal.id) }, setError) && editor?.goal?.id === goal.id) {
      setEditor(null);
    }
  }

  return (
    <section id="goals" aria-labelledby="goals-title" className="dashboard-panel mt-5 scroll-mt-5 p-4 sm:p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 id="goals-title" className="flex items-center gap-3 text-lg font-semibold">
          <span className="dashboard-heading-icon"><Target size={18} aria-hidden="true" /></span>
          Goals &amp; Targets
        </h2>
        {!readOnly && <button
          type="button"
          disabled={!ready || !today}
          onClick={() => { setEditor({ mode: "add" }); setError(""); }}
          className={goalPrimaryButton + " inline-flex items-center gap-2"}
        >
          <Plus size={16} aria-hidden="true" /> Add Goal
        </button>}
      </div>

      <dl className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {Object.entries(stats).map(([label, count]) => (
          <div key={label} className="dashboard-inset rounded-xl px-3 py-2">
            <dt className="text-sm text-slate-300">{label}</dt>
            <dd className="text-xl font-semibold tabular-nums text-teal-300">{count}</dd>
          </div>
        ))}
      </dl>
      {error && <p role="alert" className="mb-4 text-sm text-rose-300">{error}</p>}
      {!readOnly && editor && (
        <GoalForm
          key={editor.goal?.id ?? "new"}
          goal={goals.find(({ id }) => id === editor.goal?.id) ?? editor.goal}
          today={today}
          activities={activities}
          categories={categories}
          onAddCategory={saveCategory}
          onSave={saveGoal}
          onCancel={() => { setEditor(null); setError(""); }}
        />
      )}
      {!readOnly && !editor && customCategories.length > 0 && (
        <GoalCategoryManager
          customCategories={customCategories}
          categories={categories}
          goals={goals}
          onRename={saveCategory}
          onDelete={deleteCategory}
        />
      )}
      <label className={goalLabel + " mb-3 max-w-xs"}>
        Filter by category
        <select value={activeCategory} onChange={(event) => setCategoryFilter(event.target.value)} className={goalField}>
          <option value="">All categories</option>
          {categories.map((category) => <option key={category}>{category}</option>)}
        </select>
      </label>
      <div role="group" aria-label="Filter goals" className="mb-3 flex flex-wrap gap-2">
        {filters.map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={filter === option}
            onClick={() => setFilter(option)}
            className={filter === option ? goalPrimaryButton : goalSecondaryButton}
          >
            {option}
          </button>
        ))}
      </div>

      {ready && visible.length === 0 && (
        <p className="text-sm text-slate-400">{goals.length ? "No goals match this filter." : "No goals yet."}</p>
      )}
      <ul className="grid gap-3 lg:grid-cols-2 lg:items-start">
        {visible.map((view) => (
          <li key={view.goal.id} className="dashboard-inset min-w-0 space-y-3 rounded-xl p-4">
            <GoalCard
              view={view}
              readOnly={readOnly}
              onUpdate={(update) => updateGoal(view.goal.id, update)}
              onEdit={() => {
                setEditor({ mode: "edit", goal: view.goal });
                setError("");
                document.getElementById("goals")?.scrollIntoView();
              }}
              onDelete={() => removeGoal(view.goal)}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}

function GoalCard({ view, readOnly, onUpdate, onEdit, onDelete }) {
  const { goal, current, status, lastDay, days } = view;
  const total = current.automatic + current.manual;
  const isReached = reachedTarget(current);
  const percent = isReached ? 100 : Math.floor(100 * total / current.target);
  const canRecord = !readOnly && goal.state === "active" && !current.completed && current.start <= lastDay && goal.startDate <= lastDay;
  const previous = current.completed ? [current, ...view.history] : view.history;
  const periodStart = current.start > goal.startDate ? current.start : goal.startDate;

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="min-w-0 text-base font-semibold wrap-anywhere">{goal.title}</h3>
        <div className="flex flex-wrap gap-2 text-sm">
          <span className={status === "Overdue" ? "text-amber-300" : "text-teal-300"}>{status}</span>
          {goal.state !== "active" && <span className="text-slate-300">{goal.state === "archived" ? "Archived" : "Paused"}</span>}
        </div>
      </div>
      <p className="text-sm text-slate-300 wrap-anywhere">
        {goal.category} · {trackingMethods[goal.method]}
        {goal.type === "recurring" ? ` · ${recurrenceLabels[goal.recurrence]}` : ` · ${goalTypes[goal.type]}`}
      </p>
      {goal.deadline && <p className="text-sm text-slate-300">Due <time dateTime={goal.deadline}>{goal.deadline}</time></p>}
      <div>
        <progress
          aria-label={`Progress for ${goal.title}`}
          value={Math.min(total, current.target)}
          max={current.target}
          className="h-2 w-full accent-teal-300"
        />
        <p className="flex flex-wrap justify-between gap-2 text-sm tabular-nums text-slate-300">
          <span>{quantity(total)} / {quantity(current.target)} {current.unit}</span>
          <span>{percent}%</span>
        </p>
      </div>
      {canRecord && isReached && (
        <button
          type="button"
          className={goalPrimaryButton}
          onClick={() => onUpdate((latest) => ({
            ...latest,
            history: [...latest.history, { ...current, completed: true }],
          }))}
        >
          {goal.type === "recurring" ? "Mark Period Complete" : "Mark Goal Complete"}
        </button>
      )}
      <details className="border-t border-slate-700 pt-2">
        <summary className="cursor-pointer py-1 text-sm font-medium text-teal-300">Goal details and history</summary>
        <div className="mt-3 space-y-3">
          {goal.description && <p className="whitespace-pre-wrap text-sm text-slate-300 wrap-anywhere">{goal.description}</p>}
          <p className="text-sm text-slate-300">Started {goal.startDate}{goal.type === "recurring" && ` · Period ${periodLabel(current)}`}</p>
          {goal.method !== "manual" && <p className="text-sm text-slate-300 wrap-anywhere">Linked activity · {goal.activity || "Any activity"}</p>}
          {goal.method === "hybrid" && (
            <p className="text-sm text-slate-300">{quantity(current.automatic)} {current.unit} from saved sessions · {quantity(current.manual)} manual {current.unit} credited</p>
          )}
          {canRecord && goal.method !== "automatic" && (
            <ManualProgress
              key={current.key + ":" + measurementKey(goal) + ":" + goal.method}
              goal={goal}
              minDate={periodStart}
              maxDate={lastDay}
              days={days}
              onUpdate={onUpdate}
            />
          )}
          <h4 className="text-sm font-semibold">Progress history</h4>
          {previous.length === 0 && days.length === 0 && <p className="text-sm text-slate-400">No progress recorded yet.</p>}
          {previous.length > 0 && (
            <ul className="space-y-1 text-sm text-slate-300">
              {previous.map((period) => (
                <li key={period.key} className="flex flex-wrap justify-between gap-x-3">
                  <span>{periodLabel(period)}</span>
                  <span>
                    {quantity(period.automatic + period.manual)} / {quantity(period.target)} {period.unit}
                    {period.completed ? " · Completed" : reachedTarget(period) ? " · Target reached" : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {days.length > 0 && (
            <ul className="space-y-1 text-sm text-slate-300" aria-label="Daily progress this period">
              {days.map((day) => (
                <li key={day.date} className="flex flex-wrap justify-between gap-x-3">
                  <time dateTime={day.date}>{day.date}</time>
                  <span>{quantity(day.automatic + day.manual)} {current.unit}</span>
                </li>
              ))}
            </ul>
          )}
          {!readOnly && <div className="flex flex-wrap gap-2">
            <button type="button" onClick={onEdit} className={goalSecondaryButton}>Edit</button>
            {goal.state !== "archived" && (
              <button
                type="button"
                className={goalSecondaryButton}
                onClick={() => onUpdate((latest) => changeGoalState(latest, goal.state === "paused" ? "active" : "paused"))}
              >
                {goal.state === "paused" ? "Resume" : "Pause"}
              </button>
            )}
            <button
              type="button"
              className={goalSecondaryButton}
              onClick={() => onUpdate((latest) => changeGoalState(latest, goal.state === "archived" ? "active" : "archived"))}
            >
              {goal.state === "archived" ? "Unarchive" : "Archive"}
            </button>
            <button type="button" onClick={onDelete} className="inline-flex items-center gap-1 rounded-xl px-3 py-2 text-sm text-rose-300 hover:bg-rose-400/10">
              <Trash2 size={16} aria-hidden="true" /> Delete
            </button>
          </div>}
        </div>
      </details>
    </>
  );
}

function ManualProgress({ goal, minDate, maxDate, days, onUpdate }) {
  const [date, setDate] = useState("");
  const [amount, setAmount] = useState(null);
  const [error, setError] = useState("");
  const entryDate = date >= minDate && date <= maxDate ? date : maxDate;
  const unit = measurementKey(goal);
  const entry = goal.entries.find((item) => item.date === entryDate && item.unit === unit);
  const automatic = days.find((item) => item.date === entryDate)?.automatic ?? 0;
  const stored = manualQuantity(goal, entry);
  const hybrid = goal.method === "hybrid";
  const displayed = amount === null ? Math.max(stored, hybrid ? automatic : 0) : amount;
  const isDays = goal.unit === "days";

  function save(value) {
    const raw = value * (goal.unit === "hours" ? 60 : 1);
    if (!validQuantity(raw) || (isDays && value !== 0 && value !== 1)) {
      setError(isDays ? "Enter 0 or 1 for this date." : "Enter a valid non-negative quantity.");
      return;
    }

    const saved = onUpdate((latest) => {
      const entries = latest.entries.filter((item) => item.date !== entryDate || item.unit !== unit);
      if (raw > 0) entries.push({ date: entryDate, unit, quantity: raw });
      return { ...latest, entries };
    });
    if (saved) {
      setAmount(null);
      setError("");
    }
  }

  return (
    <form
      aria-label="Update manual progress"
      className="space-y-2"
      onSubmit={(event) => { event.preventDefault(); save(Number(displayed)); }}
    >
      <div className="grid gap-2 sm:grid-cols-2">
        <label className={goalLabel}>
          Progress date
          <input type="date" required min={minDate} max={maxDate} value={entryDate} onChange={(event) => { setDate(event.target.value); setAmount(null); setError(""); }} className={goalField} />
        </label>
        <label className={goalLabel}>
          {hybrid ? "Total achieved that day" : "Completed quantity"} ({unitLabel(goal)})
          <input type="number" required min="0" max={isDays ? 1 : undefined} step={isDays ? 1 : "any"} value={displayed} onChange={(event) => { setAmount(event.target.value); setError(""); }} className={goalField} />
        </label>
      </div>
      {hybrid && <p className="text-sm text-slate-300">Include timed progress in this total. DayFlow credits only the amount above {quantity(automatic)} {unitLabel(goal)} from saved sessions that day.</p>}
      {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={goalPrimaryButton}>Save Progress</button>
        <button type="button" disabled={isDays && Number(displayed) >= 1} onClick={() => save(Number(displayed) + 1)} className={goalSecondaryButton} aria-label="Increase progress by one">+1</button>
        <button type="button" disabled={Number(displayed) <= 0} onClick={() => save(Math.max(0, Number(displayed) - 1))} className={goalSecondaryButton} aria-label="Decrease progress by one">−1</button>
      </div>
    </form>
  );
}
