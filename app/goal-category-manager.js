import { useState } from "react";
import { goalField, goalLabel, goalPrimaryButton, goalSecondaryButton } from "./goal-form";
import { maxGoalCategoryLength } from "./goal-categories";

export default function GoalCategoryManager({ customCategories, categories, goals, onRename, onDelete }) {
  const [action, setAction] = useState(null);
  const [name, setName] = useState("");
  const [replacement, setReplacement] = useState("Other");
  const [error, setError] = useState("");
  const selected = customCategories.includes(action?.category) ? action : null;
  const affected = selected ? goals.filter((goal) => goal.category === selected.category).length : 0;

  function begin(mode, category) {
    setAction({ mode, category });
    setName(category);
    setReplacement("Other");
    setError("");
  }

  function submit(event) {
    event.preventDefault();
    const saved = selected.mode === "rename"
      ? onRename(name, selected.category, setError)
      : onDelete(selected.category, replacement, setError);
    if (saved) setAction(null);
  }

  return (
    <details className="dashboard-inset mb-4 rounded-xl px-3 py-2">
      <summary className="cursor-pointer py-1 text-sm font-medium text-teal-300">Manage custom categories</summary>
      <ul className="divide-y divide-slate-700/60">
        {customCategories.map((category) => (
          <li key={category} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span className="min-w-0 text-sm text-slate-200 wrap-anywhere">{category}</span>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={goalSecondaryButton} aria-label={`Rename category: ${category}`} onClick={() => begin("rename", category)}>Rename</button>
              <button type="button" className={goalSecondaryButton} aria-label={`Delete category: ${category}`} onClick={() => begin("delete", category)}>Delete</button>
            </div>
          </li>
        ))}
      </ul>
      {selected && (
        <form onSubmit={submit} className="space-y-3 border-t border-slate-700 py-3">
          {selected.mode === "rename" ? (
            <label className={goalLabel}>
              Category name
              <input required maxLength={maxGoalCategoryLength} value={name} onChange={(event) => { setName(event.target.value); setError(""); }} className={goalField} />
            </label>
          ) : (
            <>
              <p className="text-sm text-amber-200 wrap-anywhere">
                Delete “{selected.category}”? {affected > 0 && `This category is used by ${affected} ${affected === 1 ? "goal" : "goals"}. Choose where to move them.`}
              </p>
              {affected > 0 && (
                <label className={goalLabel}>
                  Move goals to
                  <select value={replacement} onChange={(event) => setReplacement(event.target.value)} className={goalField}>
                    {categories.filter((category) => category !== selected.category).map((category) => <option key={category}>{category}</option>)}
                  </select>
                </label>
              )}
            </>
          )}
          {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="submit" className={goalPrimaryButton}>{selected.mode === "rename" ? "Save Category" : "Confirm Delete"}</button>
            <button type="button" className={goalSecondaryButton} onClick={() => setAction(null)}>Cancel</button>
          </div>
        </form>
      )}
    </details>
  );
}
