"use client";

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";

import {
  Clock,
  BookOpen,
  Briefcase,
  CookingPot,
  Sparkles,
  Plus,
  Tag,
  Play,
  Pause,
  Square,
  Trash2,
  CalendarDays,
  ChartNoAxesColumnIncreasing,
  Download,
  History,
  Timer,
  Bike,
  Dumbbell,
  Footprints,
  Gamepad2,
  Globe,
  Headphones,
  Moon,
  NotebookPen,
  ShoppingCart,
} from "lucide-react";

import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import {
  activityCategories,
  categoryFor,
  elapsedMilliseconds,
  formatTime,
  historyToCsv,
  readSnapshot,
  readTracker,
  saveTracker,
  sessionCategory,
  sessionName,
  subscribeToTracker,
  summarizeToday,
} from "./tracker";
import SessionEditor from "./session-editor";
import MyJournal from "./thoughts";
import DataManagement from "./data-management";
import DailyPlanner from "./daily-planner";
import Goals from "./goals";
import { localDate } from "./goal-model";
import { goalActivityOptions } from "./goal-progress";

const icons = {
  Study: BookOpen,
  Work: Briefcase,
  Cooking: CookingPot,
  Cleaning: Sparkles,
  Organizing: CalendarDays,
  Other: Plus,
};

const customActivityIcons = [
  [/\b(cycling|bik(?:e|ing)|bicycle)\b/i, Bike],
  [/\b(walk(?:ing)?|run(?:ning)?|jog(?:ging)?|hik(?:e|ing))\b/i, Footprints],
  [/\b(exercis(?:e|es|ing)|workouts?|gym|fitness|training|weights?|strength)\b/i, Dumbbell],
  [/\b(brows(?:e|ing)|web|internet|surfing)\b/i, Globe],
  [/\b(read(?:ing)?|books?)\b/i, BookOpen],
  [/\b(writ(?:e|ing)|journal(?:ing)?|notes)\b/i, NotebookPen],
  [/\b(music|podcasts?|listening)\b/i, Headphones],
  [/\b(shopping|groceries|grocery)\b/i, ShoppingCart],
  [/\b(sleep(?:ing)?|naps?|napping)\b/i, Moon],
  [/\b(games?|gaming)\b/i, Gamepad2],
];

function iconForActivity(name) {
  if (Object.hasOwn(icons, name)) return icons[name];
  return customActivityIcons.find(([pattern]) => pattern.test(name))?.[1] ?? Tag;
}

const serverSnapshot = () => null;
const dateFormat = { weekday: "short", month: "short", day: "numeric" };
const emptyHistoryRange = { startDate: "", endDate: "" };

function withOtherLast(names) {
  return [...new Set(names.filter((name) => name !== "Other")), "Other"];
}

export default function Home() {
  const [selected, setSelected] = useState("Study");
  const [description, setDescription] = useState("");
  const [now, setNow] = useState(null);
  const [storageError, setStorageError] = useState("");
  const [showEmptyExportMessage, setShowEmptyExportMessage] = useState(false);
  const [customActivityName, setCustomActivityName] = useState("");
  const [historyRange, setHistoryRange] = useState(emptyHistoryRange);
  const [editingSession, setEditingSession] = useState(null);
  const [restoreCount, setRestoreCount] = useState(0);
  const snapshot = useSyncExternalStore(subscribeToTracker, readSnapshot, serverSnapshot);
  const tracker = useMemo(() => readTracker(snapshot), [snapshot]);
  const { session, history, customActivities } = tracker;
  const { startDate, endDate } = historyRange;
  const hasHistoryFilter = Boolean(startDate || endDate);
  const { visibleHistory, invalidRange } = useMemo(() => {
    if (!hasHistoryFilter) return { visibleHistory: history, invalidRange: false };

    const start = startDate ? Date.parse(`${startDate}T00:00:00`) : -Infinity;
    const end = endDate ? new Date(`${endDate}T00:00:00`) : null;
    // Use the next local midnight so the end date includes the full day.
    if (end) end.setDate(end.getDate() + 1);
    const endExclusive = end ? end.setHours(0, 0, 0, 0) : Infinity;
    if (!(start < endExclusive)) return { visibleHistory: [], invalidRange: true };

    return {
      visibleHistory: history.filter(({ date }) => {
        const sessionStart = Date.parse(date);
        return sessionStart >= start && sessionStart < endExclusive;
      }),
      invalidRange: false,
    };
  }, [history, hasHistoryFilter, startDate, endDate]);

  let emptyHistoryMessage = "Completed sessions will appear here.";
  if (showEmptyExportMessage && history.length === 0) {
    emptyHistoryMessage = "There are no sessions to export yet. Complete a timer session and try again.";
  } else if (invalidRange) {
    emptyHistoryMessage = "Choose an end date on or after the start date.";
  } else if (hasHistoryFilter) {
    emptyHistoryMessage = "No sessions match these dates. Try a different range or clear the filter.";
  }

  useEffect(() => {
    const updateClock = () => setNow(Date.now());
    const frame = window.requestAnimationFrame(updateClock);
    const interval = window.setInterval(updateClock, session?.running ? 250 : 1000);
    window.addEventListener("focus", updateClock);
    return () => {
      window.cancelAnimationFrame(frame);
      window.clearInterval(interval);
      window.removeEventListener("focus", updateClock);
    };
  }, [session?.running]);

  const elapsed = session
    ? Math.floor(elapsedMilliseconds(session, now ?? session.startedAt) / 1000)
    : 0;
  const today = now === null ? null : new Date(now).setHours(0, 0, 0, 0);
  const summary = useMemo(
    () => today === null ? null : summarizeToday(history, session, elapsed, today),
    [history, session, elapsed, today]
  );
  const activityNames = withOtherLast([...activityCategories, ...customActivities]);
  const summaryNames = withOtherLast([...activityNames, ...(summary?.totals.keys() ?? [])]);
  const goalActivities = useMemo(
    () => goalActivityOptions(customActivities, history),
    [customActivities, history]
  );
  const goalDate = today === null ? "" : localDate(today);
  const activity = session?.activity ?? selected;
  const selectedActivity = activityNames.includes(activity) ? activity : categoryFor(activity);

  const persist = useCallback((changes, reportError = setStorageError) => {
    if (readSnapshot() !== snapshot) {
      reportError("The tracker changed in another tab. Try again.");
      return false;
    }

    try {
      saveTracker({ ...tracker, ...changes });
      reportError("");
      return true;
    } catch {
      reportError("DayFlow couldn’t save to this browser. Check that local storage is available and try again.");
      return false;
    }
  }, [snapshot, tracker]);

  function startTimer() {
    if (session || snapshot === null) return;
    const time = Date.now();
    setNow(time);
    persist({
      session: {
        activity: selectedActivity,
        description: description.trim(),
        startedAt: time,
        elapsedMilliseconds: 0,
        running: true,
        startTime: new Date(time).toISOString(),
      },
    });
  }

  function pauseTimer() {
    if (!session?.running) return;
    const time = Date.now();
    setNow(time);
    persist({
      session: {
        ...session,
        elapsedMilliseconds: elapsedMilliseconds(session, time),
        running: false,
      },
    });
  }

  function resumeTimer() {
    if (!session || session.running) return;
    const time = Date.now();
    setNow(time);
    persist({ session: { ...session, startedAt: time, running: true } });
  }

  function stopTimer() {
    if (!session) return;
    const time = Date.now();
    const record = {
      id: session.startTime,
      activity: session.activity,
      description: session.description,
      duration: Math.floor(elapsedMilliseconds(session, time) / 1000),
      date: session.startTime,
      endTime: new Date(time).toISOString(),
    };

    if (persist({ history: [record, ...history], session: null })) {
      setNow(time);
      setSelected(selectedActivity);
      setDescription("");
    }
  }

  function deleteSession(item) {
    if (persist({ history: history.filter((record) => record !== item) }) && editingSession?.id === item.id) {
      setEditingSession(null);
    }
  }

  function saveSessionEdit(changes) {
    const current = history.find(({ id }) => id === editingSession.id);
    if (JSON.stringify(current) !== JSON.stringify(editingSession)) {
      return "This session changed in another tab. Cancel and reopen it to edit the latest version.";
    }
    if (!persist({ history: history.map((record) => record === current ? { ...record, ...changes } : record) })) {
      return "Your changes couldn’t be saved. Try again.";
    }
    setEditingSession(null);
  }

  function addCustomActivity(event) {
    event.preventDefault();
    const name = customActivityName.trim();
    if (!name || session || snapshot === null) return;

    const existing = activityNames.find((item) => item.toLowerCase() === name.toLowerCase());
    if (existing || persist({ customActivities: [...customActivities, name] })) {
      setSelected(existing ?? name);
      setCustomActivityName("");
    }
  }

  function deleteCustomActivity(name) {
    const updated = customActivities.filter((item) => item !== name);
    if (persist({ customActivities: updated }) && selected === name) {
      setSelected("Other");
    }
  }

  function exportCsv() {
    const { history: completed } = readTracker(readSnapshot());
    if (completed.length === 0) {
      setShowEmptyExportMessage(true);
      return false;
    }

    setShowEmptyExportMessage(false);
    const file = new Blob(["\uFEFF", historyToCsv(completed)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(file);
    const link = document.createElement("a");
    link.href = url;
    link.download = "activity-history.csv";
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  }

  function refreshRestoredData() {
    setHistoryRange(emptyHistoryRange);
    setEditingSession(null);
    setShowEmptyExportMessage(false);
    setStorageError("");
    setRestoreCount((count) => count + 1);
    setNow(Date.now());
  }

  const weeklyData = Array.from({ length: 7 }, (_, index) => {
    const date = new Date();
    date.setDate(date.getDate() - (6 - index));

    const dailySeconds = history
      .filter(
        (item) =>
          new Date(item.date).toDateString() === date.toDateString()
      )
      .reduce((sum, item) => sum + item.duration, 0);

    return {
      day: date.toLocaleDateString("en-US", { weekday: "short" }),
      hours: dailySeconds / 3600,
    };
  });

  return (
    <main id="dashboard" className="min-h-screen">
      <header className="border-b border-slate-800 bg-[#101822]">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-6 gap-y-3 px-4 py-4 sm:px-6 lg:px-8">
          <a href="#dashboard" className="inline-flex items-center gap-3 rounded-lg text-xl font-bold tracking-tight">
            <span className="grid size-9 place-items-center rounded-xl bg-teal-300 text-slate-950">
              <Timer size={21} aria-hidden="true" />
            </span>
            DayFlow
          </a>
          <nav aria-label="Dashboard" className="flex flex-wrap gap-1 text-sm font-medium text-slate-300 sm:gap-3">
            <a href="#timer" className="rounded-lg px-2 py-2 hover:bg-teal-400/10 hover:text-teal-300">Timer</a>
            <a href="#summary" className="rounded-lg px-2 py-2 hover:bg-teal-400/10 hover:text-teal-300">Summary</a>
            <a href="#history" className="rounded-lg px-2 py-2 hover:bg-teal-400/10 hover:text-teal-300">History</a>
            <a href="#daily-planner" className="rounded-lg px-2 py-2 hover:bg-teal-400/10 hover:text-teal-300">Daily Planner</a>
            <a href="#goals" className="rounded-lg px-2 py-2 hover:bg-teal-400/10 hover:text-teal-300">Goals &amp; Targets</a>
            <a href="#thoughts" className="rounded-lg px-2 py-2 hover:bg-teal-400/10 hover:text-teal-300">My Journal</a>
            <a href="#data-management" className="rounded-lg px-2 py-2 hover:bg-teal-400/10 hover:text-teal-300">Data</a>
          </nav>
        </div>
      </header>

      <div className="mx-auto max-w-7xl px-4 pb-10 pt-7 sm:px-6 sm:pt-9 lg:px-8">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Activity &amp; Reflection Tracker</h1>
            <p className="mt-2 text-slate-400">A personal space to track your time, organize daily activities, and save meaningful thoughts.</p>
          </div>
          {now !== null && (
            <div className="dashboard-inset flex items-center gap-2 rounded-xl px-3 py-2 text-sm text-slate-300">
              <CalendarDays size={16} className="text-teal-300" aria-hidden="true" />
              {new Date(now).toLocaleDateString("en-US", dateFormat)}
            </div>
          )}
        </div>

        {storageError && (
          <p role="alert" className="mb-5 rounded-xl border border-rose-900 bg-rose-950/50 p-4 text-rose-200">
            {storageError}
          </p>
        )}

        <div className="mb-5 grid gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
          {/* Timer */}
          <section id="timer" className="dashboard-panel dashboard-timer scroll-mt-5 p-4 sm:p-6 lg:col-start-1 lg:row-start-1">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-3 text-lg font-semibold">
                <span className="dashboard-heading-icon"><Timer size={19} aria-hidden="true" /></span>
                Current Session
              </h2>
              {session && (
                <span role="status" className="text-sm bg-teal-500/10 text-teal-300 px-3 py-1 rounded-full">
                  {session.running ? "● Running" : "Paused"}
                </span>
              )}
            </div>

            <div className="dashboard-inset dashboard-timer-face mb-4 rounded-2xl px-2 py-6 text-center sm:py-7">
              <p role="timer" className="font-mono text-[clamp(2.3rem,8vw,4.5rem)] font-semibold leading-none tracking-tight tabular-nums">
                {formatTime(elapsed)}
              </p>
              <p className="text-slate-400 mt-3 wrap-anywhere">
                {session
                  ? `${session.activity}${session.description ? " · " + session.description : ""}`
                  : `Selected activity: ${selectedActivity}`}
              </p>
            </div>

            {!session && (
              <>
                <input
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder={selectedActivity === "Other" ? "Enter a custom activity name (optional)" : "What are you working on? (Optional)"}
                  aria-label={selectedActivity === "Other" ? "Custom activity name (optional)" : "Session description (optional)"}
                  maxLength={60}
                  className="dashboard-field mb-3 w-full px-3 py-2.5"
                />
                <button
                  onClick={startTimer}
                  disabled={snapshot === null}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-teal-300 py-3 font-semibold text-slate-950 hover:bg-teal-200"
                >
                  <Play size={18} /> Start Timer
                </button>
              </>
            )}

            {session && (
              <div className="flex gap-3">
                {session.running ? (
                  <button
                    onClick={pauseTimer}
                    className="flex-1 bg-amber-500 hover:bg-amber-400 text-slate-950 px-2 py-3 rounded-xl flex items-center justify-center gap-2 font-semibold"
                  >
                    <Pause size={18} /> Pause
                  </button>
                ) : (
                  <button
                    onClick={resumeTimer}
                    className="flex-1 bg-teal-500 hover:bg-teal-400 text-slate-950 px-2 py-3 rounded-xl flex items-center justify-center gap-2 font-semibold"
                  >
                    <Play size={18} /> Resume
                  </button>
                )}

                <button
                  onClick={stopTimer}
                  className="flex-1 bg-rose-500 hover:bg-rose-400 text-slate-950 px-2 py-3 rounded-xl flex items-center justify-center gap-2 font-semibold"
                >
                  <Square size={16} /> Stop & Save
                </button>
              </div>
            )}
          </section>

          {/* Activities */}
          <section className="dashboard-panel p-4 sm:p-6 lg:col-start-1 lg:row-start-2">
            <h2 className="mb-4 flex items-center gap-3 text-lg font-semibold">
              <span className="dashboard-heading-icon"><Tag size={18} aria-hidden="true" /></span>
              Choose Activity
            </h2>

            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              {activityNames.map((name) => {
                const isCustom = !activityCategories.includes(name);
                const Icon = iconForActivity(name);
                return (
                  <div key={name} className="relative min-w-0">
                    <button
                      type="button"
                      disabled={!!session || snapshot === null}
                      aria-pressed={selectedActivity === name}
                      onClick={() => setSelected(name)}
                      className={`flex h-full w-full flex-col items-center gap-2 rounded-xl border px-3 py-3.5 transition-colors ${
                        selectedActivity === name
                          ? "border-teal-400/70 bg-teal-300/10 text-teal-300"
                          : "dashboard-inset text-slate-200 hover:border-teal-400/70"
                      }`}
                    >
                      <Icon size={23} aria-hidden="true" />
                      <span className="text-sm wrap-anywhere max-w-full">{name}</span>
                    </button>
                    {isCustom && (
                      <button
                        type="button"
                        onClick={() => deleteCustomActivity(name)}
                        aria-label={`Delete custom activity ${name}`}
                        title="Delete custom activity"
                        className="absolute top-1 right-1 rounded-lg p-2 text-slate-400 hover:bg-rose-400/10 hover:text-rose-400"
                      >
                        <Trash2 size={16} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            <form onSubmit={addCustomActivity} className="flex gap-2 mt-5">
              <input
                value={customActivityName}
                onChange={(event) => setCustomActivityName(event.target.value)}
                placeholder="Add a custom activity…"
                aria-label="Add custom activity"
                maxLength={60}
                disabled={!!session || snapshot === null}
                className="dashboard-field min-w-0 flex-1 px-3 py-2.5"
              />
              <button
                type="submit"
                disabled={!!session || snapshot === null || !customActivityName.trim()}
                className="rounded-xl border border-teal-400/40 bg-teal-400/10 px-4 font-semibold text-teal-300 hover:bg-teal-400/20"
              >
                Add
              </button>
            </form>
          </section>

          {/* Today's Summary */}
          <section id="summary" aria-labelledby="today-title" className="dashboard-panel scroll-mt-5 p-4 sm:p-6 lg:col-start-2 lg:row-start-1">
            <h2 id="today-title" className="flex items-center gap-3 text-lg font-semibold">
              <span className="dashboard-heading-icon"><Clock size={18} aria-hidden="true" /></span>
              Today’s Summary
            </h2>
            <div className="mb-3 mt-4 flex flex-wrap items-baseline justify-between gap-2 rounded-xl bg-teal-300/8 px-3 py-3">
              <p className="text-sm font-medium text-slate-300">Total tracked today</p>
              <p className="font-mono text-2xl font-semibold tabular-nums text-teal-300">
                {formatTime(summary?.seconds ?? 0)}
              </p>
            </div>
            <dl className="divide-y divide-slate-700/60">
              {summaryNames.map((name) => {
                const Icon = iconForActivity(name);
                const otherActivities = name === "Other" && summary?.otherActivities;
                return (
                  <div key={name} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 px-1 py-1.5 text-sm">
                    <dt className="flex items-center gap-2.5 text-slate-300">
                      <Icon size={15} className="text-teal-400/80" aria-hidden="true" />
                      {name}
                    </dt>
                    <dd className="font-mono tabular-nums">{formatTime(summary?.totals.get(name) ?? 0)}</dd>
                    {otherActivities?.size > 0 && (
                      <dd className="col-span-2 mt-1.5 border-l border-slate-700 pl-3 ml-1.5">
                        <dl className="space-y-1 text-slate-400">
                          {[...otherActivities].map(([activity, duration]) => (
                            <div key={activity} className="flex items-center justify-between gap-3">
                              <dt className="min-w-0 wrap-anywhere">{activity}</dt>
                              <dd className="shrink-0 font-mono tabular-nums">{formatTime(duration)}</dd>
                            </div>
                          ))}
                        </dl>
                      </dd>
                    )}
                  </div>
                );
              })}
            </dl>
          </section>

          {/* Weekly Summary */}
          <section className="dashboard-panel p-4 sm:p-6 lg:col-start-2 lg:row-start-2">
            <h2 className="flex items-center gap-3 text-lg font-semibold">
              <span className="dashboard-heading-icon"><ChartNoAxesColumnIncreasing size={18} aria-hidden="true" /></span>
              Weekly Activity Summary
            </h2>
            <p className="mb-4 mt-2 text-sm text-slate-400">Tracked hours over the last 7 days</p>

            <div className="h-48 w-full sm:h-52">
              <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                <BarChart data={weeklyData}>

                  <CartesianGrid vertical={false} strokeDasharray="3 5" stroke="#34465a" />

                  <XAxis
                    dataKey="day"
                    stroke="#a3b6c8"
                    tickLine={false}
                    tick={{ fontSize: 12 }}
                  />

                  <YAxis
                    stroke="#a3b6c8"
                    tickLine={false}
                    tick={{ fontSize: 12 }}
                    label={{
                      value: "Hours",
                      angle: -90,
                      position: "insideLeft",
                      fill: "#94a3b8",
                    }}
                  />

                  <Tooltip
                    contentStyle={{
                      backgroundColor: "#131c27",
                      border: "1px solid #334155",
                      borderRadius: "10px",
                    }}
                    formatter={(value) => [`${Number(value.toFixed(2))} hours`, "Tracked"]}
                  />

                  <Bar
                    dataKey="hours"
                    fill="#62e6ce"
                    radius={[6, 6, 0, 0]}
                  />

                </BarChart>
              </ResponsiveContainer>
            </div>

          </section>
        </div>

        {/* History */}
        <section id="history" className="dashboard-panel scroll-mt-5 p-4 sm:p-6">
          <div className="flex flex-wrap justify-between items-center gap-2 mb-5">
            <h2 className="flex items-center gap-3 text-lg font-semibold">
              <span className="dashboard-heading-icon"><History size={18} aria-hidden="true" /></span>
              Activity History
            </h2>
            <div className="flex items-center gap-3">
              <span className="text-sm text-slate-400">
                {hasHistoryFilter
                  ? `${visibleHistory.length} of ${history.length} sessions`
                  : `${history.length} ${history.length === 1 ? "session" : "sessions"}`}
              </span>
              <button
                type="button"
                onClick={exportCsv}
                disabled={snapshot === null}
                className="dashboard-inset inline-flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold text-teal-300 hover:border-teal-400"
              >
                <Download size={16} aria-hidden="true" /> Export CSV
              </button>
            </div>
          </div>

          <div className="dashboard-inset mb-4 grid grid-cols-1 items-end gap-3 rounded-xl p-3 sm:grid-cols-[auto_auto_1fr]">
            <label className="flex flex-col gap-2 text-sm text-slate-300">
              Start Date
              <input
                type="date"
                value={startDate}
                onChange={(event) => {
                  const startDate = event.target.value;
                  setHistoryRange((range) => ({ ...range, startDate }));
                }}
                className="dashboard-field min-w-0 px-3 py-2"
              />
            </label>
            <label className="flex flex-col gap-2 text-sm text-slate-300">
              End Date
              <input
                type="date"
                value={endDate}
                onChange={(event) => {
                  const endDate = event.target.value;
                  setHistoryRange((range) => ({ ...range, endDate }));
                }}
                aria-invalid={invalidRange}
                className="dashboard-field min-w-0 px-3 py-2"
              />
            </label>
            <button
              type="button"
              onClick={() => setHistoryRange(emptyHistoryRange)}
              disabled={!hasHistoryFilter}
              className="justify-self-start rounded-lg px-3 py-2 text-sm font-semibold text-teal-300 hover:bg-teal-400/10"
            >
              Clear Filter
            </button>
          </div>

          {visibleHistory.length === 0 ? (
            <p role="status" className="rounded-xl border border-dashed border-slate-700 px-4 py-8 text-center text-slate-400">
              {emptyHistoryMessage}
            </p>
          ) : (
            <ul className="space-y-3">
              {visibleHistory.map((item) => {
                const name = sessionName(item);
                const category = sessionCategory(item);
                const details = [
                  name !== category ? name : "",
                  item.description !== name ? item.description : "",
                ].filter(Boolean).join(" · ");
                const isEditing = editingSession?.id === item.id;
                return (
                  <li key={item.id} className="dashboard-inset rounded-xl p-4">
                    <div className="flex justify-between items-center gap-3">
                      <div className="min-w-0">
                        <h3 className="font-medium wrap-anywhere">{category}</h3>
                        {details && (
                          <p className="text-sm text-slate-300 wrap-anywhere">{details}</p>
                        )}
                        <time dateTime={item.date} className="block text-sm text-slate-400 mt-1">
                          {new Date(item.date).toLocaleString("en-US", {
                            year: "numeric",
                            month: "short",
                            day: "numeric",
                            hour: "numeric",
                            minute: "2-digit",
                          })}
                        </time>
                      </div>

                      <div className="flex shrink-0 items-center gap-2 sm:gap-3">
                        <span className="text-sm font-semibold text-teal-400 tabular-nums">
                          {formatTime(item.duration)}
                        </span>
                        <button
                          type="button"
                          onClick={() => setEditingSession(isEditing ? null : item)}
                          aria-label={`Edit ${name} session`}
                          aria-expanded={isEditing}
                          className="rounded-lg px-2 py-2 text-sm text-teal-400 hover:bg-teal-400/10"
                        >
                          Edit
                        </button>
                        {categoryFor(item.activity) === "Other" && (
                          <button
                            type="button"
                            onClick={() => deleteSession(item)}
                            aria-label={`Delete ${name} session`}
                            title="Delete session"
                            className="rounded-lg p-2 text-slate-400 hover:bg-rose-400/10 hover:text-rose-400"
                          >
                            <Trash2 size={17} aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </div>
                    {isEditing && (
                      <SessionEditor
                        record={editingSession}
                        onSave={saveSessionEdit}
                        onCancel={() => setEditingSession(null)}
                      />
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <DailyPlanner
          key={`planner-${restoreCount}`}
          planner={tracker.planner}
          today={goalDate}
          ready={snapshot !== null}
          onSave={persist}
        />

        <Goals
          key={`goals-${restoreCount}`}
          goals={tracker.goals}
          customCategories={tracker.customGoalCategories}
          activities={goalActivities}
          completedSessions={history}
          today={goalDate}
          ready={snapshot !== null}
          onSave={persist}
        />

        <MyJournal key={`journal-${restoreCount}`} today={goalDate} />

        <DataManagement onExportCsv={exportCsv} onRestored={refreshRestoredData} />

        <footer className="text-center text-slate-400 text-sm mt-8">
          DayFlow
        </footer>

      </div>
    </main>
  );
}
