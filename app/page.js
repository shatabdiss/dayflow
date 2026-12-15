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
  subscribeToTracker,
  summarizeToday,
} from "./tracker";
import Account from "./account";
import ActivityHistory from "./activity-history";
import { filterActivityHistory } from "./activity-history-model";
import MyJournal from "./thoughts";
import DataManagement from "./data-management";
import DailyPlanner from "./daily-planner";
import Goals from "./goals";
import { localDate } from "./goal-model";
import { goalActivityOptions } from "./goal-progress";
import { plannerSecondary } from "./planner-ui";
import CloudDashboard from "./staging-cloud-dashboard";
import { cloudSyncEnabled } from "./cloud-sync";
import { stagingProjectRef } from "./staging-migration-backup";
import { applyTrackerChanges } from "./cloud-sync-model";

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
const ignoreStorage = () => () => {};
const dateFormat = { weekday: "short", month: "short", day: "numeric" };
const emptyHistoryRange = { startDate: "", endDate: "" };

function withOtherLast(names) {
  return [...new Set(names.filter((name) => name !== "Other")), "Other"];
}

export default function Home() {
  return cloudSyncEnabled || stagingProjectRef
    ? <CloudDashboard Dashboard={Dashboard} />
    : <Dashboard />;
}

function Dashboard({ cloud, cloudControls }) {
  const usingCloud = Boolean(cloud);
  const saveCloud = cloudControls?.save;
  const readOnly = usingCloud && !saveCloud;
  const updateCloudJournal = useCallback((change) =>
    saveCloud(({ journal }) => ({ journal: change(journal) })), [saveCloud]);
  const [selected, setSelected] = useState("Study");
  const [description, setDescription] = useState("");
  const [now, setNow] = useState(null);
  const [storageError, setStorageError] = useState("");
  const [historyExportError, setHistoryExportError] = useState("");
  const [customActivityName, setCustomActivityName] = useState("");
  const [historyRange, setHistoryRange] = useState(emptyHistoryRange);
  const [editingSession, setEditingSession] = useState(null);
  const [restoreCount, setRestoreCount] = useState(0);
  const snapshot = useSyncExternalStore(
    usingCloud ? ignoreStorage : subscribeToTracker, usingCloud ? serverSnapshot : readSnapshot, serverSnapshot
  );
  const tracker = useMemo(() => cloud?.tracker ?? readTracker(snapshot), [cloud, snapshot]);
  const { session, history, customActivities } = tracker;
  const filteredHistory = useMemo(() => filterActivityHistory(history, historyRange), [history, historyRange]);

  function changeHistoryRange(name, value) {
    setHistoryRange((range) => ({ ...range, [name]: value }));
    setHistoryExportError("");
  }

  function clearHistoryRange() {
    setHistoryRange(emptyHistoryRange);
    setHistoryExportError("");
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
  const cloudActivityDates = useMemo(() => usingCloud
    ? [...new Set(history.map((record) => localDate(record.date)))].sort() : [], [history, usingCloud]);
  const currentDay = localDate();
  const cloudActivityDate = cloudActivityDates.findLast((date) => date <= currentDay) ?? cloudActivityDates[0] ?? "";
  const cloudPlanDates = usingCloud ? tracker.planner.plans.map(({ date }) => date).sort() : [];
  const cloudPlanDate = cloudPlanDates.findLast((date) => date <= currentDay) ?? cloudPlanDates[0] ?? "";
  const activity = session?.activity ?? selected;
  const selectedActivity = activityNames.includes(activity) ? activity : categoryFor(activity);

  const persist = useCallback((changes, reportError = setStorageError) => {
    if (readOnly) return false;
    if (usingCloud) {
      try {
        cloudControls.save(({ tracker: latest }) => {
          if (Object.entries(changes).some(([key, change]) => typeof change !== "function" && JSON.stringify(latest[key]) !== JSON.stringify(tracker[key]))) {
            throw new Error("Cloud records changed. Reopen the item and try again.");
          }
          return { tracker: applyTrackerChanges(latest, changes) };
        });
        reportError("");
        return true;
      } catch (failure) {
        reportError(failure.message);
        return false;
      }
    }
    if (readSnapshot() !== snapshot) {
      reportError("The tracker changed in another tab. Try again.");
      return false;
    }

    try {
      saveTracker({ ...tracker, ...applyTrackerChanges(tracker, changes) });
      reportError("");
      return true;
    } catch {
      reportError("DayFlow couldn’t save to this browser. Check that local storage is available and try again.");
      return false;
    }
  }, [usingCloud, readOnly, cloudControls, snapshot, tracker]);

  function startTimer() {
    if (session || (!usingCloud && snapshot === null)) return;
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
    if (persist({ history: history.filter((record) => record !== item) }) && (editingSession?.sessionKey ?? editingSession?.id) === (item.sessionKey ?? item.id)) {
      setEditingSession(null);
    }
  }

  function saveSessionEdit(changes) {
    const current = history.find((record) => (record.sessionKey ?? record.id) === (editingSession.sessionKey ?? editingSession.id));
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
    if (!name || session || (!usingCloud && snapshot === null)) return;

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
    const completed = usingCloud ? history : readTracker(readSnapshot()).history;
    const { records, invalidRange } = filterActivityHistory(completed, historyRange);
    let error = "";
    if (invalidRange) error = "Choose valid dates before exporting.";
    else if (!records.length) error = historyRange.startDate || historyRange.endDate
      ? "No sessions match the date filter."
      : "There are no completed sessions to export as CSV yet.";
    setHistoryExportError(error);
    if (error) return error;

    const file = new Blob(["\uFEFF", historyToCsv(records)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(file);
    const link = document.createElement("a");
    link.href = url;
    link.download = "activity-history.csv";
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    return "";
  }

  function refreshRestoredData() {
    clearHistoryRange();
    setEditingSession(null);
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
          <Account stagingCloud={Boolean(cloudControls)} />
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

        {cloudControls && (
          <section aria-label="Data source" className="dashboard-panel mb-5 flex flex-wrap items-center justify-between gap-3 p-4">
            <div>
              <h2 className="font-semibold">{usingCloud ? cloudControls.label : "This Browser"}</h2>
              <p role="status" className="text-sm text-slate-300">{readOnly ? `${cloud.recordCount} staging records loaded. This view is read-only until cloud sync is enabled.` : usingCloud ? {
                synced: "Changes sync to your signed-in devices.",
                saving: "Syncing changes…",
                waiting: cloudControls.pending
                  ? "Changes are saved on this device and will retry when the connection returns."
                  : "Cloud connection interrupted. DayFlow will retry.",
                conflict: "A pending change conflicts with cloud data. Export a backup of your pending changes before choosing to keep the cloud version.",
              }[cloudControls.status] : "Changes here are saved on this device."}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              {usingCloud ? (
                <>
                  {cloudControls.status === "conflict" ? (
                    <button type="button" className={plannerSecondary} onClick={() => {
                      if (window.confirm("Discard pending changes on this device and load the cloud version?")) cloudControls.discardPending();
                    }}>Keep Cloud Version</button>
                  ) : <button type="button" className={plannerSecondary} onClick={cloudControls.refresh}>Refresh Cloud Data</button>}
                  <button type="button" className={plannerSecondary} onClick={cloudControls.openLocal}>Use This Browser</button>
                </>
              ) : <button type="button" className={plannerSecondary} onClick={cloudControls.openCloud}>{cloudControls.label ? "View " + cloudControls.label : "View Cloud Data"}</button>}
            </div>
          </section>
        )}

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

            {readOnly && <p className="text-sm text-slate-300">Use This Browser to track time locally.</p>}
            {!readOnly && !session && (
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
                  disabled={!usingCloud && snapshot === null}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-teal-300 py-3 font-semibold text-slate-950 hover:bg-teal-200"
                >
                  <Play size={18} /> Start Timer
                </button>
              </>
            )}

            {!readOnly && session && (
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
              {readOnly ? "Activities" : "Choose Activity"}
            </h2>

            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              {activityNames.map((name) => {
                const isCustom = !activityCategories.includes(name);
                const Icon = iconForActivity(name);
                return (
                  <div key={name} className="relative min-w-0">
                    <button
                      type="button"
                      disabled={readOnly || !!session || (!usingCloud && snapshot === null)}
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
                    {!readOnly && isCustom && (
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

            {!readOnly && <form onSubmit={addCustomActivity} className="flex gap-2 mt-5">
              <input
                value={customActivityName}
                onChange={(event) => setCustomActivityName(event.target.value)}
                placeholder="Add a custom activity…"
                aria-label="Add custom activity"
                maxLength={60}
                disabled={readOnly || !!session || (!usingCloud && snapshot === null)}
                className="dashboard-field min-w-0 flex-1 px-3 py-2.5"
              />
              <button
                type="submit"
                disabled={readOnly || !!session || (!usingCloud && snapshot === null) || !customActivityName.trim()}
                className="rounded-xl border border-teal-400/40 bg-teal-400/10 px-4 font-semibold text-teal-300 hover:bg-teal-400/20"
              >
                Add
              </button>
            </form>}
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

        <ActivityHistory
          key={`history-${restoreCount}`}
          initialDate={cloudActivityDate}
          savedDates={cloudActivityDates}
          cloudHistory={usingCloud}
          readOnly={readOnly}
          today={goalDate}
          ready={usingCloud || snapshot !== null}
          records={filteredHistory.records}
          totalCount={history.length}
          range={historyRange}
          invalidRange={filteredHistory.invalidRange}
          exportError={historyExportError}
          onRangeChange={changeHistoryRange}
          onClearFilter={clearHistoryRange}
          onExport={exportCsv}
          editingSession={editingSession}
          onEditingChange={setEditingSession}
          onSaveSession={saveSessionEdit}
          onDeleteSession={deleteSession}
        />

        <DailyPlanner
          key={`planner-${restoreCount}`}
          initialDate={cloudPlanDate}
          readOnly={readOnly}
          planner={tracker.planner}
          today={goalDate}
          ready={usingCloud || snapshot !== null}
          onSave={persist}
        />

        <Goals
          key={`goals-${restoreCount}`}
          readOnly={readOnly}
          goals={tracker.goals}
          customCategories={tracker.customGoalCategories}
          activities={goalActivities}
          completedSessions={history}
          today={goalDate}
          ready={usingCloud || snapshot !== null}
          onSave={persist}
        />

        <MyJournal key={`journal-${restoreCount}`} today={goalDate} cloudJournal={cloud?.journal} legacyJournalDates={cloud?.legacyJournalDates}
          onCloudChange={saveCloud ? updateCloudJournal : undefined} />

        <DataManagement onExportCsv={exportCsv} onRestored={refreshRestoredData}
          cloud={cloud} onCloudRestore={saveCloud} />

        <footer className="text-center text-slate-400 text-sm mt-8">
          DayFlow
        </footer>

      </div>
    </main>
  );
}
