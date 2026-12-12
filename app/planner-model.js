import { isCalendarDate, localDate } from "./goal-model.js";

export const plannerPriorities = ["High", "Medium", "Low"];
export const reflectionQuestions = {
  accomplished: "What did I accomplish today?",
  unexpected: "What didn't go as planned?",
  learned: "What did I learn today?",
  grateful: "What am I grateful for?",
  improve: "What should I improve tomorrow?",
};

const taskStatuses = ["pending", "completed", "postponed", "cancelled"];
const isTime = (value) => value === "" || (typeof value === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value));
const text = (value, max) => typeof value === "string" && value.length <= max;
const title = (value) => text(value, 160) && Boolean(value.trim());
export const isPlannerDate = (value) => isCalendarDate(value) && value >= "0001-01-01";
const id = (value) => typeof value === "string" && Boolean(value.trim());
const emptyReflection = () => Object.fromEntries(Object.keys(reflectionQuestions).map((key) => [key, ""]));

export function emptyPlanner() {
  return { plans: [], habits: [], checks: [] };
}

function dateObject(day) {
  return new Date(day + "T00:00:00Z");
}

function dateKey(date) {
  return date.toISOString().slice(0, 10);
}

export function shiftPlannerDate(day, days) {
  const date = dateObject(day);
  date.setUTCDate(date.getUTCDate() + days);
  return dateKey(date);
}

export function defaultPlannerDate(now = new Date()) {
  const today = localDate(now);
  return now.getHours() >= 18 ? shiftPlannerDate(today, 1) : today;
}

function mondayOf(day) {
  return shiftPlannerDate(day, -((dateObject(day).getUTCDay() + 6) % 7));
}

export function shiftPlannerMonth(month, offset) {
  const date = dateObject(month + "-01");
  date.setUTCMonth(date.getUTCMonth() + offset);
  return dateKey(date).slice(0, 7);
}

export function plannerMonthDays(month) {
  const first = month + "-01";
  const last = dateObject(first);
  last.setUTCMonth(last.getUTCMonth() + 1, 0);
  const leading = (dateObject(first).getUTCDay() + 6) % 7;
  const length = Math.ceil((last.getUTCDate() + leading) / 7) * 7;
  return Array.from({ length }, (_, index) => {
    const day = shiftPlannerDate(first, index - leading);
    return isPlannerDate(day) ? day : null;
  });
}

export function validTask(task) {
  return id(task?.id) && title(task.title) && text(task.description, 1000) &&
    plannerPriorities.includes(task.priority) && taskStatuses.includes(task.status) &&
    isTime(task.startTime) && isTime(task.endTime) &&
    (!task.startTime || !task.endTime || task.endTime >= task.startTime);
}

export function validReflection(reflection) {
  return reflection && Object.keys(reflectionQuestions).every((key) => text(reflection[key], 2000));
}

function unique(items, validate, key) {
  return Array.isArray(items) && items.every(validate) && new Set(items.map(key)).size === items.length;
}

function validPlan(plan) {
  return isPlannerDate(plan?.date) && text(plan.intention, 280) && validReflection(plan.reflection) &&
    unique(plan.tasks, validTask, (task) => task.id) &&
    unique(plan.topPriorities, (taskId) => plan.tasks.some((task) => task.id === taskId), (taskId) => taskId) &&
    plan.topPriorities.length <= 3;
}

export function validHabit(habit) {
  return id(habit?.id) && title(habit.title) && isPlannerDate(habit.startDate) &&
    (habit.endDate === "" || (isPlannerDate(habit.endDate) && habit.endDate >= habit.startDate));
}

function checkKey(check) {
  return check.date + ":" + check.habitId;
}

export function validPlanner(planner) {
  if (!planner || !unique(planner.plans, validPlan, (plan) => plan.date) ||
      !unique(planner.habits, validHabit, (habit) => habit.id)) return false;
  const taskIds = planner.plans.flatMap((plan) => plan.tasks.map((task) => task.id));
  const habitIds = new Set(planner.habits.map((habit) => habit.id));
  return new Set(taskIds).size === taskIds.length &&
    unique(planner.checks, (check) => isPlannerDate(check?.date) && habitIds.has(check.habitId) &&
      typeof check.completed === "boolean", checkKey);
}

export function readPlanner(value) {
  return validPlanner(value) ? value : emptyPlanner();
}

export function createPlan(planner, date) {
  if (!isPlannerDate(date)) throw new Error("Choose a valid plan date.");
  if (planner.plans.some((plan) => plan.date === date)) return planner;
  const plan = { date, intention: "", reflection: emptyReflection(), tasks: [], topPriorities: [] };
  return { ...planner, plans: [...planner.plans, plan] };
}

export function savePlan(planner, date, update) {
  const plan = planner.plans.find((item) => item.date === date);
  if (!plan) throw new Error("This plan is no longer available.");
  const updated = update(plan);
  if (!validPlan(updated)) throw new Error("Check the plan details and try again.");
  return { ...planner, plans: planner.plans.map((item) => item === plan ? updated : item) };
}

export function deletePlan(planner, date) {
  return { ...planner, plans: planner.plans.filter((plan) => plan.date !== date) };
}

export function savePlannerTask(planner, date, fields, taskId, editing = false) {
  return savePlan(planner, date, (plan) => {
    const existing = plan.tasks.find((task) => task.id === taskId);
    if (editing && !existing) throw new Error("This task is no longer in the plan.");
    if (!editing && planner.plans.some((item) => item.tasks.some((task) => task.id === taskId))) {
      throw new Error("This task already exists.");
    }
    const task = {
      ...existing,
      id: taskId,
      title: fields.title.trim(),
      description: fields.description === undefined ? existing?.description ?? "" : fields.description.trim(),
      priority: fields.priority ?? existing?.priority ?? "Medium",
      startTime: fields.startTime ?? existing?.startTime ?? "",
      endTime: fields.endTime ?? existing?.endTime ?? "",
      status: existing?.status ?? "pending",
    };
    if (!title(task.title)) throw new Error("Enter a task title.");
    if (!validTask(task)) throw new Error("Check the task details and make sure the end time follows the start time.");
    return { ...plan, tasks: existing ? plan.tasks.map((item) => item === existing ? task : item) : [...plan.tasks, task] };
  });
}

export function setPlannerTaskStatus(planner, date, taskId, status) {
  if (!taskStatuses.includes(status)) throw new Error("Choose a valid task status.");
  return savePlan(planner, date, (plan) => ({
    ...plan, tasks: plan.tasks.map((task) => task.id === taskId ? { ...task, status } : task),
  }));
}

export function deletePlannerTask(planner, date, taskId) {
  return savePlan(planner, date, (plan) => ({
    ...plan, tasks: plan.tasks.filter((task) => task.id !== taskId),
    topPriorities: plan.topPriorities.filter((value) => value !== taskId),
  }));
}

export function reorderPlannerTask(planner, date, taskId, direction) {
  return savePlan(planner, date, (plan) => {
    const index = plan.tasks.findIndex((task) => task.id === taskId);
    const next = index + direction;
    if (index < 0 || ![-1, 1].includes(direction) || next < 0 || next >= plan.tasks.length) return plan;
    const tasks = [...plan.tasks];
    [tasks[index], tasks[next]] = [tasks[next], tasks[index]];
    return { ...plan, tasks };
  });
}

export function toggleTopPriority(planner, date, taskId) {
  return savePlan(planner, date, (plan) => {
    if (plan.topPriorities.includes(taskId)) {
      return { ...plan, topPriorities: plan.topPriorities.filter((value) => value !== taskId) };
    }
    if (plan.topPriorities.length === 3) throw new Error("Remove a top priority before adding another.");
    return { ...plan, topPriorities: [...plan.topPriorities, taskId] };
  });
}

export function carryPlannerTask(planner, source, destination, taskId) {
  if (!isPlannerDate(destination) || destination <= source) throw new Error("Choose a date after the original plan.");
  const task = planner.plans.find((plan) => plan.date === source)?.tasks.find((item) => item.id === taskId);
  if (!task || !["pending", "postponed"].includes(task.status)) {
    throw new Error("Only unfinished tasks can be carried forward.");
  }

  const withoutTask = deletePlannerTask(planner, source, taskId);
  return savePlan(createPlan(withoutTask, destination), destination, (plan) => ({
    ...plan, tasks: [...plan.tasks, { ...task, status: "pending" }],
  }));
}

export function addPlannerHabit(planner, habitId, name, startDate) {
  const habit = { id: habitId, title: name.trim(), startDate, endDate: "" };
  if (!validHabit(habit)) throw new Error("Enter a habit name.");
  if (planner.habits.some((item) => item.id === habitId || (!item.endDate && item.title.toLowerCase() === habit.title.toLowerCase()))) {
    throw new Error("This habit already exists.");
  }
  return { ...planner, habits: [...planner.habits, habit] };
}

export function archivePlannerHabit(planner, habitId, today) {
  return {
    ...planner,
    habits: planner.habits.map((habit) => habit.id === habitId && !habit.endDate
      ? { ...habit, endDate: today < habit.startDate ? habit.startDate : today }
      : habit),
  };
}

export function habitScheduled(habit, date) {
  return date >= habit.startDate && (!habit.endDate || date <= habit.endDate);
}

export function checkPlannerHabit(planner, habitId, date, completed, today) {
  const habit = planner.habits.find((item) => item.id === habitId);
  if (!habit || !isPlannerDate(date) || date > today || !habitScheduled(habit, date) || typeof completed !== "boolean") {
    throw new Error("Choose a scheduled habit on today’s date or an earlier date.");
  }
  const check = { habitId, date, completed };
  return { ...planner, checks: [...planner.checks.filter((item) => checkKey(item) !== checkKey(check)), check] };
}

export function plannerProgress(planner, date, today) {
  const plan = planner.plans.find((item) => item.date === date);
  const tasks = (plan?.tasks ?? []).filter((task) => task.status !== "cancelled");
  const completed = tasks.filter((task) => task.status === "completed").length;
  const week = Array.from({ length: 7 }, (_, index) => shiftPlannerDate(mondayOf(date), index)).filter((day) => isPlannerDate(day) && day <= today);
  const planned = new Set(planner.plans.map((item) => item.date));
  const checked = new Set(planner.checks.filter((check) => check.completed).map(checkKey));
  const habitProgress = planner.habits.map((habit) => {
    const scheduled = week.filter((day) => habitScheduled(habit, day));
    return {
      habit,
      scheduledToday: habitScheduled(habit, date),
      completedToday: checked.has(checkKey({ habitId: habit.id, date })),
      weekTotal: scheduled.length,
      weekCompleted: scheduled.filter((day) => checked.has(checkKey({ habitId: habit.id, date: day }))).length,
    };
  });
  return {
    tasks: plan?.tasks.length ?? 0,
    completed,
    remaining: tasks.length - completed,
    percentage: tasks.length ? Math.round(100 * completed / tasks.length) : 0,
    habits: habitProgress,
    habitsScheduled: habitProgress.filter((item) => item.scheduledToday).length,
    habitsCompleted: habitProgress.filter((item) => item.scheduledToday && item.completedToday).length,
    plannedDays: week.filter((day) => planned.has(day)).length,
    elapsedDays: week.length,
  };
}

function mergeItems(current, incoming, key) {
  const result = new Map(incoming.map((item) => [key(item), item]));
  for (const item of current) result.set(key(item), item);
  return [...result.values()];
}

export function mergePlanner(current, incoming) {
  const local = readPlanner(current);
  const remote = readPlanner(incoming);
  const plans = new Map(local.plans.map((plan) => [plan.date, plan]));
  const knownTasks = new Set(local.plans.flatMap((plan) => plan.tasks.map((task) => task.id)));

  for (const plan of remote.plans) {
    const existing = plans.get(plan.date);
    const added = plan.tasks.filter((task) => !knownTasks.has(task.id));
    for (const task of added) knownTasks.add(task.id);
    const tasks = [...(existing?.tasks ?? []), ...added];
    const priorityIds = [...new Set([...(existing?.topPriorities ?? []), ...plan.topPriorities])];
    const reflection = Object.fromEntries(Object.keys(reflectionQuestions).map((key) => [
      key, existing?.reflection[key] || plan.reflection[key],
    ]));
    plans.set(plan.date, {
      ...plan, intention: existing?.intention || plan.intention, reflection, tasks,
      topPriorities: priorityIds.filter((taskId) => tasks.some((task) => task.id === taskId)).slice(0, 3),
    });
  }

  return {
    plans: [...plans.values()],
    habits: mergeItems(local.habits, remote.habits, (habit) => habit.id),
    checks: mergeItems(local.checks, remote.checks, checkKey),
  };
}
