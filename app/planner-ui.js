import { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { plannerMonthDays, shiftPlannerMonth } from "./planner-model";

export const plannerLabel = "flex min-w-0 flex-col gap-1.5 text-sm text-slate-300";
export const plannerField = "dashboard-field w-full px-3 py-2 text-slate-100";
export const plannerPrimary = "rounded-xl bg-teal-300 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-teal-200";
export const plannerSecondary = "dashboard-inset rounded-xl px-3 py-2 text-sm font-semibold text-slate-200 hover:border-teal-400";

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "full", timeZone: "UTC" });
const monthFormat = new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric", timeZone: "UTC" });

export function displayPlannerDate(day) {
  return dateFormat.format(new Date(day + "T00:00:00Z"));
}

export function plannerId() {
  return crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function PlannerCalendar({ selected, today, plans, markLabel = "plan saved", onSelect }) {
  const [month, setMonth] = useState(selected.slice(0, 7));
  const planned = new Set(plans.map((plan) => plan.date));
  const days = plannerMonthDays(month);

  function choose(date) {
    setMonth(date.slice(0, 7));
    onSelect(date);
  }

  return (
    <div className="dashboard-inset rounded-xl p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <button type="button" aria-label="Previous month" disabled={month === "0001-01"} onClick={() => setMonth(shiftPlannerMonth(month, -1))} className={plannerSecondary}>
          <ChevronLeft size={16} aria-hidden="true" />
        </button>
        <h3 aria-live="polite" className="text-center text-sm font-semibold">{monthFormat.format(new Date(month + "-01T00:00:00Z"))}</h3>
        <button type="button" aria-label="Next month" disabled={month === "9999-12"} onClick={() => setMonth(shiftPlannerMonth(month, 1))} className={plannerSecondary}>
          <ChevronRight size={16} aria-hidden="true" />
        </button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center">
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((day) => <span key={day} className="text-xs text-slate-400">{day}</span>)}
        {days.map((date, index) => {
          if (!date) return <span key={index} />;
          const hasPlan = planned.has(date);
          return (
            <button
              key={date}
              type="button"
              aria-current={date === today ? "date" : undefined}
              aria-pressed={date === selected}
              aria-label={displayPlannerDate(date) + (hasPlan ? ", " + markLabel : "")}
              className={`flex min-h-9 flex-col items-center justify-center rounded-lg text-sm tabular-nums ${date === selected
                ? "bg-teal-300 font-semibold text-slate-950"
                : date.startsWith(month) ? "text-slate-200 hover:bg-teal-300/10" : "text-slate-500 hover:bg-teal-300/10"}`}
              onClick={() => choose(date)}
            >
              {Number(date.slice(-2))}
              <span aria-hidden="true" className={`size-1 rounded-full ${hasPlan ? date === selected ? "bg-slate-950" : "bg-teal-300" : ""}`} />
            </button>
          );
        })}
      </div>
    </div>
  );
}
