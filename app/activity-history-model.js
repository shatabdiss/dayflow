import { isCalendarDate, localDate } from "./goal-model.js";
import { shiftPlannerDate } from "./planner-model.js";

function invalidDateRange({ startDate, endDate }) {
  return Boolean(
    (startDate && !isCalendarDate(startDate)) ||
    (endDate && !isCalendarDate(endDate)) ||
    (startDate && endDate && startDate > endDate)
  );
}

export function filterActivityHistory(records, range) {
  const { startDate, endDate } = range;
  const invalidRange = invalidDateRange(range);
  if (invalidRange) return { records: [], invalidRange };
  if (!startDate && !endDate) return { records, invalidRange };

  return {
    records: records.filter((record) => {
      const day = localDate(Date.parse(record.date));
      return (!startDate || day >= startDate) && (!endDate || day <= endDate);
    }),
    invalidRange,
  };
}

const earliestDay = "0001-01-01";

export function activityHistoryNavigation(today, selected, range, { earliest = earliestDay, latest = today } = {}) {
  if (!today || invalidDateRange(range)) return null;
  const { startDate, endDate } = range;
  const first = startDate && startDate > earliest ? startDate : earliest;
  const last = endDate && endDate < latest ? endDate : latest;
  if (first > last) return null;

  const requested = selected || today;
  const day = requested < first ? first : requested > last ? last : requested;
  return {
    day,
    previous: day > first ? shiftPlannerDate(day, -1) : "",
    next: day < last ? shiftPlannerDate(day, 1) : "",
    canReturnToday: day !== today && today >= first && today <= last,
  };
}

export function summarizeActivityDay(records, day) {
  const sessions = records.filter(({ date }) => localDate(Date.parse(date)) === day)
    .sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
  return { sessions, duration: sessions.reduce((total, session) => total + session.duration, 0) };
}
