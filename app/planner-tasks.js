import { useState } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import {
  carryPlannerTask, deletePlannerTask, reorderPlannerTask, savePlannerTask,
  setPlannerTaskStatus, shiftPlannerDate, toggleTopPriority,
} from "./planner-model";
import { plannerField, plannerId, plannerLabel, plannerPrimary, plannerSecondary } from "./planner-ui";

export default function PlannerTasks({ plan, today, onChange, onDraftChange, readOnly = false }) {
  const [editor, setEditor] = useState(null);
  const [carry, setCarry] = useState(null);
  const [error, setError] = useState("");
  const priorities = plan.topPriorities.map((id) => plan.tasks.find((task) => task.id === id));
  const unfinished = plan.tasks.filter((task) => task.status === "pending" || task.status === "postponed");

  function update(change) {
    return onChange(change, setError);
  }

  function changeStatus(task, status) {
    if (update((planner) => setPlannerTaskStatus(planner, plan.date, task.id, status)) &&
        carry?.id === task.id && (status === "completed" || status === "cancelled")) {
      closeCarryForm();
    }
  }

  function removeTask(task) {
    if (!update((planner) => deletePlannerTask(planner, plan.date, task.id))) return;
    if (carry?.id === task.id) closeCarryForm();
    if (editor?.id === task.id) showTaskForm(null);
  }

  function showTaskForm(task) {
    if (task && editor && task.id === editor.id) return;
    setEditor(task);
    setError("");
    onDraftChange("task", false);
  }

  function closeCarryForm() {
    setCarry(null);
    onDraftChange("carry", false);
  }

  function startCarry(task) {
    const nextDay = shiftPlannerDate(plan.date, 1);
    setCarry({ id: task.id, title: task.title, date: nextDay > today ? nextDay : today });
    onDraftChange("carry", true);
  }

  function confirmCarry(event) {
    event.preventDefault();
    if (update((planner) => carryPlannerTask(planner, plan.date, carry.date, carry.id))) closeCarryForm();
  }

  return (
    <div className="space-y-4">
      <section aria-labelledby="planner-priority-heading" className="dashboard-inset rounded-xl p-3">
        <h4 id="planner-priority-heading" className="font-semibold">Top Three Priorities</h4>
        {priorities.length ? (
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm">
            {priorities.map((task) => (
              <li key={task.id} className={task.status === "completed" ? "text-slate-400 line-through wrap-anywhere" : "text-slate-200 wrap-anywhere"}>
                {task.title}
              </li>
            ))}
          </ol>
        ) : <p className="mt-1 text-sm text-slate-400">{readOnly ? "No top priorities saved." : "Open Task actions to pin up to three tasks."}</p>}
      </section>

      <section aria-labelledby="planner-tasks-heading">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h4 id="planner-tasks-heading" className="font-semibold">Tasks</h4>
          {!readOnly && <button type="button" onClick={() => showTaskForm({})} className={plannerSecondary}>Add Task</button>}
        </div>
        {error && <p role="alert" className="mb-2 text-sm text-rose-300">{error}</p>}
        {editor && (
          <TaskForm
            key={editor.id ?? "new"}
            task={editor}
            onCancel={() => showTaskForm(null)}
            onDraftChange={(edited) => onDraftChange("task", edited)}
            onSave={(title) => {
              const taskId = editor.id ?? plannerId();
              if (update((planner) => savePlannerTask(planner, plan.date, { title }, taskId, Boolean(editor.id)))) showTaskForm(null);
            }}
          />
        )}
        {plan.tasks.length === 0 && <p className="text-sm text-slate-400">No tasks planned yet.</p>}
        <ul className={plan.tasks.length ? "dashboard-inset divide-y divide-slate-700/60 rounded-xl" : undefined}>
          {plan.tasks.map((task, index) => {
            const done = task.status === "completed";
            const pinned = plan.topPriorities.includes(task.id);
            const deferred = task.status === "postponed" || task.status === "cancelled";
            return (
              <li key={task.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
                <label className="flex min-h-9 min-w-0 flex-1 basis-36 cursor-pointer items-center gap-2.5">
                  <input
                    type="checkbox"
                    checked={done}
                    disabled={readOnly || deferred}
                    onChange={(event) => changeStatus(task, event.target.checked ? "completed" : "pending")}
                    className="size-4 shrink-0 accent-teal-300"
                  />
                  <span className={done ? "min-w-0 text-slate-400 line-through wrap-anywhere" : "min-w-0 wrap-anywhere"}>{task.title}</span>
                  {deferred && <span className="shrink-0 text-xs text-slate-400">{task.status === "postponed" ? "Postponed" : "Cancelled"}</span>}
                </label>
                {readOnly && (task.description || task.startTime || task.endTime || task.priority) && (
                  <p className="basis-full pl-6 text-sm text-slate-400 wrap-anywhere">
                    {[task.description, [task.startTime, task.endTime].filter(Boolean).join(" – "), task.priority].filter(Boolean).join(" · ")}
                  </p>
                )}
                {!readOnly && <details className="ml-auto open:w-full">
                  <summary className="w-fit cursor-pointer rounded-md py-1.5 text-sm font-medium text-teal-300 hover:text-teal-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-300">
                    Task actions
                  </summary>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <button type="button" aria-pressed={pinned} onClick={() => update((planner) => toggleTopPriority(planner, plan.date, task.id))} className={pinned ? plannerPrimary : plannerSecondary}>Top priority</button>
                    <button type="button" onClick={() => showTaskForm(task)} aria-label={`Edit task: ${task.title}`} className={plannerSecondary}>Edit</button>
                    <button type="button" onClick={() => removeTask(task)} aria-label={`Delete task: ${task.title}`} className={plannerSecondary}>Delete</button>
                    <button type="button" disabled={index === 0} onClick={() => update((planner) => reorderPlannerTask(planner, plan.date, task.id, -1))} aria-label={`Move task up: ${task.title}`} className={plannerSecondary}><ArrowUp size={16} aria-hidden="true" /></button>
                    <button type="button" disabled={index === plan.tasks.length - 1} onClick={() => update((planner) => reorderPlannerTask(planner, plan.date, task.id, 1))} aria-label={`Move task down: ${task.title}`} className={plannerSecondary}><ArrowDown size={16} aria-hidden="true" /></button>
                    {deferred && <button type="button" onClick={() => changeStatus(task, "pending")} className={plannerSecondary}>Return to plan</button>}
                  </div>
                </details>}
              </li>
            );
          })}
        </ul>
      </section>

      {plan.date <= today && unfinished.length > 0 && (
        <section aria-labelledby="planner-unfinished-heading" className="dashboard-inset rounded-xl p-3">
          <h4 id="planner-unfinished-heading" className="mb-2 font-semibold">Unfinished Tasks</h4>
          <ul className="divide-y divide-slate-700/60">
            {unfinished.map((task) => (
              <li key={task.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="min-w-0 text-sm text-slate-200 wrap-anywhere">{task.title}</span>
                {!readOnly && <div className="flex flex-wrap gap-2">
                  {task.status === "pending" && <button type="button" onClick={() => changeStatus(task, "postponed")} className={plannerSecondary}>Postpone</button>}
                  <button type="button" onClick={() => changeStatus(task, "cancelled")} className={plannerSecondary}>Cancel task</button>
                  <button type="button" onClick={() => startCarry(task)} className={plannerSecondary}>Carry forward</button>
                </div>}
              </li>
            ))}
          </ul>
          {carry && (
            <form onSubmit={confirmCarry} className="mt-2 space-y-2 border-t border-slate-700 pt-2">
              <p className="text-sm text-slate-300 wrap-anywhere">Move “{carry.title}” to another day?</p>
              <label className={plannerLabel}>
                Destination date
                <input type="date" min={shiftPlannerDate(plan.date, 1)} max="9999-12-31" required value={carry.date} onChange={(event) => setCarry({ ...carry, date: event.target.value })} className={plannerField} />
              </label>
              <div className="flex flex-wrap gap-2">
                <button type="submit" className={plannerPrimary}>Confirm Carry Forward</button>
                <button type="button" onClick={closeCarryForm} className={plannerSecondary}>Keep Task Here</button>
              </div>
            </form>
          )}
        </section>
      )}
    </div>
  );
}

function TaskForm({ task, onSave, onCancel, onDraftChange }) {
  const originalTitle = task.title ?? "";
  const [title, setTitle] = useState(originalTitle);

  return (
    <form aria-label={task.id ? "Edit planner task" : "Add planner task"} onSubmit={(event) => { event.preventDefault(); onSave(title); }} className="dashboard-inset mb-3 flex flex-wrap items-end gap-2 rounded-xl p-3">
      <label className={plannerLabel + " min-w-36 flex-1"}>
        Task title
        <input
          name="title"
          required
          maxLength={160}
          value={title}
          onChange={(event) => {
            setTitle(event.target.value);
            onDraftChange(event.target.value !== originalTitle);
          }}
          className={plannerField}
        />
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={plannerPrimary}>{task.id ? "Save Task Changes" : "Save Task"}</button>
        <button type="button" onClick={onCancel} className={plannerSecondary}>Cancel</button>
      </div>
    </form>
  );
}
