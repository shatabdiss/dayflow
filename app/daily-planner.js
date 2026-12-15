import { useRef, useState } from "react";
import { CalendarDays, Plus } from "lucide-react";
import PlannerTasks from "./planner-tasks";
import {
  addPlannerHabit, archivePlannerHabit, checkPlannerHabit, createPlan, defaultPlannerDate,
  deletePlan, plannerProgress, reflectionQuestions, savePlan,
} from "./planner-model";
import {
  displayPlannerDate, PlannerCalendar, plannerField, plannerId, plannerLabel, plannerPrimary, plannerSecondary,
} from "./planner-ui";

export default function DailyPlanner({ planner, today, ready, onSave, readOnly = false, initialDate = "" }) {
  const [expanded, setExpanded] = useState(readOnly);
  const [selectedDate, setSelectedDate] = useState(initialDate);
  const editedForms = useRef(new Set());
  const initialNewDate = useRef("");
  const [newDate, setNewDate] = useState(null);
  const [error, setError] = useState("");
  const date = selectedDate || today;
  const plan = planner.plans.find((item) => item.date === date);
  const upcoming = planner.plans.filter((item) => item.date > today).sort((first, second) => first.date.localeCompare(second.date));
  const hasToday = planner.plans.some((item) => item.date === today);
  const progress = expanded && date && today ? plannerProgress(planner, date, today) : null;

  function change(update, reportError = setError) {
    if (readOnly) return false;
    try {
      const next = update(planner);
      if (next === planner) {
        reportError("");
        return true;
      }
      return onSave({ planner: next }, reportError);
    } catch (failure) {
      reportError(failure.message);
      return false;
    }
  }

  function markEdited(form, edited) {
    if (edited) editedForms.current.add(form);
    else editedForms.current.delete(form);
  }

  function confirmDiscard(ignoredForm) {
    const hasEdits = [...editedForms.current].some((form) => form !== ignoredForm);
    return !hasEdits || window.confirm("Discard unsaved planner changes? Saved plans will be kept.");
  }

  function closeDateForm() {
    setNewDate(null);
    markEdited("date", false);
  }

  function showDate(day) {
    if (day !== date) editedForms.current.clear();
    setSelectedDate(day);
    closeDateForm();
    setError("");
  }

  function chooseDate(day) {
    if (day === date || confirmDiscard("date")) showDate(day);
  }

  function openPlan(day) {
    if (day !== date && !confirmDiscard("date")) return;
    if (change((current) => createPlan(current, day))) showDate(day);
  }

  function startNewPlan() {
    const nextDate = defaultPlannerDate();
    initialNewDate.current = nextDate;
    setNewDate(nextDate);
    setExpanded(true);
    setError("");
  }

  function closePlanner() {
    if (!confirmDiscard()) return;
    editedForms.current.clear();
    closeDateForm();
    setExpanded(false);
    setError("");
  }

  function removePlan() {
    if (!window.confirm(`Delete the plan for ${displayPlannerDate(date)}, including its tasks and reflection?`)) return;
    if (change((current) => deletePlan(current, date))) {
      for (const form of ["task", "carry", "intention", "reflection"]) markEdited(form, false);
    }
  }

  return (
    <section id="daily-planner" aria-labelledby="daily-planner-title" className="dashboard-panel mt-5 scroll-mt-5 p-4 sm:p-6">
      <div className={`flex flex-wrap items-center justify-between gap-3 ${expanded ? "mb-4" : ""}`}>
        <h2 id="daily-planner-title" className="flex items-center gap-3 text-lg font-semibold">
          <span className="dashboard-heading-icon"><CalendarDays size={18} aria-hidden="true" /></span>
          Daily Planner
        </h2>
        <div className="flex flex-wrap gap-2">
          {expanded ? (
            <button type="button" onClick={closePlanner} className={plannerSecondary}>Close Planner</button>
          ) : (
            <button type="button" disabled={!ready || !today} aria-controls="daily-planner-body" aria-expanded={false} onClick={() => setExpanded(true)} className={plannerSecondary}>
              {plan ? "Open Plan" : "Open Planner"}
            </button>
          )}
          {!readOnly && <button
            type="button"
            disabled={!ready || !today || newDate !== null}
            aria-controls="daily-planner-body"
            aria-expanded={expanded}
            onClick={startNewPlan}
            className={plannerPrimary + " inline-flex items-center gap-2"}
          >
            <Plus size={16} aria-hidden="true" /> New Plan
          </button>}
        </div>
      </div>
      {!expanded && plan && (
        <p className="mt-2 text-sm text-slate-300">
          {displayPlannerDate(plan.date)} · {plan.tasks.length} {plan.tasks.length === 1 ? "task" : "tasks"}
        </p>
      )}
      <div id="daily-planner-body" hidden={!expanded}>
        {error && <p role="alert" className="mb-3 text-sm text-rose-300">{error}</p>}
        {newDate !== null && (
          <form aria-label="New daily plan" className="dashboard-inset mb-4 flex flex-wrap items-end gap-2 rounded-xl p-3" onSubmit={(event) => { event.preventDefault(); openPlan(newDate); }}>
            <label className={plannerLabel}>
              Plan date
              <input type="date" min="0001-01-01" max="9999-12-31" value={newDate} required onChange={(event) => {
                setNewDate(event.target.value);
                markEdited("date", event.target.value !== initialNewDate.current);
              }} className={plannerField} />
            </label>
            <button type="submit" className={plannerPrimary}>{planner.plans.some((item) => item.date === newDate) ? "Open Plan" : "Create Plan"}</button>
            <button type="button" onClick={closePlanner} className={plannerSecondary}>Cancel</button>
          </form>
        )}

        {progress && (
          <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.85fr)]">
            <div className="space-y-3">
              <button type="button" className={plannerSecondary + " w-full text-left"} onClick={() => chooseDate(today)}>
                Today’s Plan <span className="block text-xs font-normal text-slate-400">{hasToday ? displayPlannerDate(today) : "No plan yet"}</span>
              </button>

              <PlannerCalendar key={date.slice(0, 7)} selected={date} today={today} plans={planner.plans} onSelect={chooseDate} />

              <div className="dashboard-inset rounded-xl p-3">
                <h3 className="mb-2 font-semibold">Upcoming Plans</h3>
                {upcoming.length ? (
                  <ul className="max-h-48 space-y-1 overflow-y-auto">
                    {upcoming.map((item) => (
                      <li key={item.date}>
                        <button type="button" onClick={() => chooseDate(item.date)} className="w-full rounded-lg px-2 py-1.5 text-left text-sm text-teal-300 hover:bg-teal-300/10">
                          {displayPlannerDate(item.date)}
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : <p className="text-sm text-slate-400">No upcoming plans.</p>}
              </div>
            </div>

            <div className="min-w-0 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold">{displayPlannerDate(date)}</h3>
                {!readOnly && plan && (
                  <button
                    type="button"
                    className={plannerSecondary}
                    onClick={removePlan}
                  >Delete Plan</button>
                )}
              </div>

              <PlannerDashboard progress={progress} />
              {plan ? (
                <div key={`plan-${date}`} className="space-y-4">
                  <PlannerWriting readOnly={readOnly} plan={plan} kind="intention" onChange={change} onDraftChange={markEdited} />
                  <PlannerTasks readOnly={readOnly} plan={plan} today={today} onChange={change} onDraftChange={markEdited} />
                </div>
              ) : (
                <div className="dashboard-inset flex flex-wrap items-center justify-between gap-2 rounded-xl p-3">
                  <p className="text-sm text-slate-300">There’s no plan for this date.</p>
                  {!readOnly && <button type="button" disabled={!ready} onClick={() => openPlan(date)} className={plannerPrimary}>Plan This Day</button>}
                </div>
              )}

              <PlannerHabits readOnly={readOnly} key={`habits-${date}`} progress={progress} day={date} today={today} onChange={change} onDraftChange={markEdited} />
              {plan && <PlannerWriting readOnly={readOnly} key={`reflection-${date}`} plan={plan} kind="reflection" onChange={change} onDraftChange={markEdited} />}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

function PlannerDashboard({ progress }) {
  const measures = [
    ["Total tasks", progress.tasks],
    ["Completed", progress.completed],
    ["Remaining", progress.remaining],
    ["Daily finish rate", progress.percentage + "%"],
    ["Habits checked", progress.habitsCompleted + " / " + progress.habitsScheduled],
    ["Days planned this week", progress.elapsedDays ? progress.plannedDays + " / " + progress.elapsedDays : "—"],
  ];

  return (
    <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      {measures.map(([label, value]) => (
        <div key={label} className="dashboard-inset rounded-xl px-3 py-2">
          <dt className="text-sm text-slate-300">{label}</dt>
          <dd className="text-lg font-semibold tabular-nums text-teal-300">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function PlannerWriting({ plan, kind, readOnly, onChange, onDraftChange }) {
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const intention = kind === "intention";
  const fields = intention ? { intention: "Daily Intention" } : reflectionQuestions;

  function readAnswers(form) {
    const values = new FormData(form);
    return Object.fromEntries(Object.keys(fields).map((field) => [field, values.get(field).trim()]));
  }

  function handleInput(event) {
    const answers = readAnswers(event.currentTarget);
    const edited = intention ? answers.intention !== plan.intention
      : Object.keys(fields).some((field) => answers[field] !== plan.reflection[field]);
    onDraftChange(kind, edited);
    setSaved(false);
  }

  function submit(event) {
    event.preventDefault();
    const answers = readAnswers(event.currentTarget);
    const updated = onChange((planner) => savePlan(planner, plan.date, (current) => intention
      ? { ...current, intention: answers.intention }
      : { ...current, reflection: answers }), setError);
    if (updated) onDraftChange(kind, false);
    setSaved(updated);
  }

  return (
    <form aria-label={intention ? "Daily Intention" : "Evening Reflection"} onSubmit={submit} onChange={handleInput} className="dashboard-inset space-y-3 rounded-xl p-3">
      {!intention && <h4 className="font-semibold">Evening Reflection</h4>}
      {Object.entries(fields).map(([field, label]) => (
        <label key={field} className={plannerLabel}>
          <span className={intention ? "text-base font-semibold text-slate-100" : ""}>{label}</span>
          <textarea
            name={field}
            rows={2}
            maxLength={intention ? 280 : 2000}
            readOnly={readOnly}
            defaultValue={intention ? plan.intention : plan.reflection[field]}
            className={plannerField}
          />
        </label>
      ))}
      {!readOnly && <div className="flex flex-wrap items-center gap-2">
        <button type="submit" className={plannerSecondary}>{intention ? "Save Intention" : "Save Reflection"}</button>
        {saved && <p role="status" className="text-sm text-teal-300">Saved.</p>}
        {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
      </div>}
    </form>
  );
}

function PlannerHabits({ day, today, progress, readOnly, onChange, onDraftChange }) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const visible = progress.habits.filter((item) => item.scheduledToday || item.weekTotal > 0);

  function closeHabitForm() {
    setAdding(false);
    setName("");
    setError("");
    onDraftChange("habit", false);
  }

  function add(event) {
    event.preventDefault();
    if (onChange((planner) => addPlannerHabit(planner, plannerId(), name, today), setError)) closeHabitForm();
  }

  return (
    <section aria-labelledby="planner-habits-title" className="dashboard-inset space-y-2 rounded-xl p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 id="planner-habits-title" className="font-semibold">Daily Habits</h4>
        {!readOnly && !adding && <button type="button" onClick={() => setAdding(true)} className={plannerSecondary}>Add Habit</button>}
      </div>
      {adding && (
        <form aria-label="New habit" onSubmit={add} className="flex flex-wrap items-end gap-2">
          <label className={plannerLabel + " min-w-32 flex-1"}>
            New habit
            <input
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                onDraftChange("habit", Boolean(event.target.value.trim()));
              }}
              maxLength={160}
              required
              className={plannerField}
            />
          </label>
          <button type="submit" className={plannerPrimary}>Save Habit</button>
          <button type="button" onClick={closeHabitForm} className={plannerSecondary}>Cancel</button>
        </form>
      )}
      {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
      {visible.length ? (
        <ul className="divide-y divide-slate-700/60">
          {visible.map(({ habit, scheduledToday, completedToday, weekCompleted, weekTotal }) => (
            <li key={habit.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <div className="min-w-0">
                <label className="flex items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={completedToday}
                    disabled={readOnly || !scheduledToday || day > today}
                    className="mt-0.5 size-4 shrink-0 accent-teal-300"
                    onChange={(event) => onChange((planner) => checkPlannerHabit(planner, habit.id, day, event.target.checked, today), setError)}
                  />
                  <span className="wrap-anywhere">{habit.title}</span>
                </label>
                <p className="mt-1 text-xs text-slate-400">{weekCompleted} / {weekTotal} scheduled days this week</p>
              </div>
              {!readOnly && !habit.endDate && day === today && (
                <button type="button" aria-label={`Archive habit: ${habit.title}`} onClick={() => onChange((planner) => archivePlannerHabit(planner, habit.id, today), setError)} className={plannerSecondary}>Archive</button>
              )}
            </li>
          ))}
        </ul>
      ) : <p className="text-sm text-slate-400">No habits scheduled for this date.</p>}
    </section>
  );
}
