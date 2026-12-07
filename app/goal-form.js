import { useState } from "react";
import { maxGoalCategoryLength, normalizeGoalCategory } from "./goal-categories";
import { goalTypes, goalUnits, recurrenceLabels, trackingMethods, unitLabel, validGoalFields } from "./goal-model";

export const goalLabel = "flex min-w-0 flex-col gap-1.5 text-sm text-slate-300";
export const goalField = "dashboard-field w-full px-3 py-2 text-slate-100";
export const goalPrimaryButton = "rounded-xl bg-teal-300 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-teal-200";
export const goalSecondaryButton = "dashboard-inset rounded-xl px-3 py-2 text-sm font-semibold text-slate-200 hover:border-teal-400";

export default function GoalForm({ goal, today, activities, categories, onAddCategory, onSave, onCancel }) {
  const [draft, setDraft] = useState(() => goal ? {
    title: goal.title, description: goal.description, category: goal.category, type: goal.type,
    recurrence: goal.recurrence || "weekly", targetValue: String(goal.targetValue),
    unit: goal.unit, customUnit: goal.customUnit, method: goal.method, activity: goal.activity,
    startDate: goal.startDate, deadline: goal.deadline,
  } : {
    title: "", description: "", category: "Other", type: "short", recurrence: "weekly",
    targetValue: "1", unit: "tasks", customUnit: "", method: "manual", activity: "",
    startDate: today, deadline: "",
  });
  const [error, setError] = useState("");
  const [addingCategory, setAddingCategory] = useState(false);
  const [newCategory, setNewCategory] = useState("");
  const [categoryError, setCategoryError] = useState("");
  const selectedCategory = categories.includes(draft.category)
    ? draft.category
    : categories.includes(goal?.category) ? goal.category : "Other";
  const availableActivities = [...new Set([...activities, draft.activity])].filter(Boolean);

  function update(event) {
    const { name, value } = event.target;
    setDraft((current) => ({ ...current, [name]: value }));
    setError("");
  }

  function createCategory() {
    if (onAddCategory(newCategory, "", setCategoryError)) {
      setDraft((current) => ({ ...current, category: normalizeGoalCategory(newCategory) }));
      closeCategoryInput();
    }
  }

  function closeCategoryInput() {
    setAddingCategory(false);
    setNewCategory("");
    setCategoryError("");
  }

  function submit(event) {
    event.preventDefault();
    if (addingCategory) {
      createCategory();
      return;
    }
    const fields = {
      ...draft,
      title: draft.title.trim(),
      category: selectedCategory,
      description: draft.description.trim(),
      targetValue: Number(draft.targetValue),
      recurrence: draft.type === "recurring" ? draft.recurrence : "",
      customUnit: draft.unit === "custom" ? draft.customUnit.trim() : "",
      activity: draft.method === "manual" ? "" : draft.activity,
    };
    if (!validGoalFields(fields)) {
      setError("Enter a title and a positive target. The deadline must be on or after the start date.");
      return;
    }
    onSave(fields);
  }

  return (
    <form onSubmit={submit} className="dashboard-inset mb-5 space-y-4 rounded-xl p-4" aria-label={goal ? "Edit goal" : "Add goal"}>
      <h3 className="text-base font-semibold">{goal ? "Edit goal" : "New goal"}</h3>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <label className={`${goalLabel} sm:col-span-2`}>
          Goal title
          <input name="title" required maxLength={160} value={draft.title} onChange={update} className={goalField} />
        </label>
        <div className="space-y-2">
          <label className={goalLabel}>
            Category
            <select
              name="category"
              value={addingCategory ? "" : selectedCategory}
              onChange={(event) => {
                if (event.target.value) {
                  update(event);
                  closeCategoryInput();
                } else {
                  setAddingCategory(true);
                }
              }}
              className={goalField}
            >
              {categories.map((category) => <option key={category}>{category}</option>)}
              <option value="">Add Custom Category</option>
            </select>
          </label>
          {addingCategory && (
            <>
              <label className={goalLabel}>
                New category name
                <input
                  value={newCategory}
                  maxLength={maxGoalCategoryLength}
                  onChange={(event) => { setNewCategory(event.target.value); setCategoryError(""); }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                      event.preventDefault();
                      createCategory();
                    }
                  }}
                  className={goalField}
                />
              </label>
              {categoryError && <p role="alert" className="text-sm text-rose-300">{categoryError}</p>}
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={createCategory} className={goalSecondaryButton}>Add Category</button>
                <button type="button" onClick={closeCategoryInput} className={goalSecondaryButton}>Cancel</button>
              </div>
            </>
          )}
        </div>
        <label className={`${goalLabel} sm:col-span-2 lg:col-span-3`}>
          Description (optional)
          <textarea name="description" rows={2} maxLength={1000} value={draft.description} onChange={update} className={goalField} />
        </label>
        <label className={goalLabel}>
          Goal type
          <select name="type" value={draft.type} onChange={update} className={goalField}>
            {Object.entries(goalTypes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        {draft.type === "recurring" && (
          <label className={goalLabel}>
            Repeat
            <select name="recurrence" value={draft.recurrence} onChange={update} className={goalField}>
              {Object.entries(recurrenceLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
        )}
        <label className={goalLabel}>
          Target value
          <input name="targetValue" type="number" required min="0" step="any" value={draft.targetValue} onChange={update} className={goalField} />
        </label>
        <label className={goalLabel}>
          Unit
          <select name="unit" value={draft.unit} onChange={update} className={goalField}>
            {goalUnits.map((unit) => <option key={unit} value={unit}>{unit === "custom" ? "Custom unit" : unit}</option>)}
          </select>
        </label>
        {draft.unit === "custom" && (
          <label className={goalLabel}>
            Custom unit name
            <input name="customUnit" required maxLength={40} value={draft.customUnit} onChange={update} className={goalField} />
          </label>
        )}
        <label className={goalLabel}>
          Tracking method
          <select name="method" value={draft.method} onChange={update} className={goalField}>
            {Object.entries(trackingMethods).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        {draft.method !== "manual" && (
          <label className={goalLabel}>
            Linked activity (optional)
            <select name="activity" value={draft.activity} onChange={update} className={goalField}>
              <option value="">Any activity</option>
              {availableActivities.map((activity) => <option key={activity}>{activity}</option>)}
            </select>
          </label>
        )}
        <label className={goalLabel}>
          Start date
          <input name="startDate" type="date" required value={draft.startDate} onChange={update} className={goalField} />
        </label>
        <label className={goalLabel}>
          Deadline (optional)
          <input name="deadline" type="date" min={draft.startDate || undefined} value={draft.deadline} onChange={update} className={goalField} />
        </label>
      </div>
      {draft.method !== "manual" && ["tasks", "books", "custom"].includes(draft.unit) && (
        <p className="text-sm text-slate-300">Each saved session adds one toward your target in {unitLabel(draft) || "the chosen unit"}.</p>
      )}
      {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={addingCategory} className={goalPrimaryButton}>{goal ? "Save Changes" : "Create Goal"}</button>
        <button type="button" onClick={onCancel} className={goalSecondaryButton}>Cancel</button>
      </div>
    </form>
  );
}
