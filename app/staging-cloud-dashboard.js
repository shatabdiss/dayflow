"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Account from "./account";
import { loadStagingDashboard } from "./cloud-dashboard-data";
import { cloudSyncEnabled, makeCloudSync } from "./cloud-sync";
import { plannerSecondary } from "./planner-ui";
import { isStagingBackupTarget, stagingProjectRef } from "./staging-migration-backup";
import { getSupabaseClient } from "./supabase-client";

export default function CloudDashboard({ Dashboard }) {
  const [access, setAccess] = useState(undefined);

  useEffect(() => {
    const client = getSupabaseClient();
    if (!client || (stagingProjectRef && !isStagingBackupTarget(stagingProjectRef, client.supabaseUrl, window.location.origin))) {
      const frame = window.requestAnimationFrame(() => setAccess(null));
      return () => window.cancelAnimationFrame(frame);
    }

    const { data: { subscription } } = client.auth.onAuthStateChange((_event, session) => {
      const accountId = session?.user?.id;
      setAccess((current) => current?.accountId === accountId && current !== undefined
        ? current : accountId ? { client, accountId } : null);
    });
    return () => subscription.unsubscribe();
  }, []);

  if (access === undefined) return <CloudStatus message="Checking your DayFlow account…" />;
  if (!access) return <Dashboard />;
  return cloudSyncEnabled
    ? <CloudView key={access.accountId} {...access} Dashboard={Dashboard} />
    : <StagingReader key={access.accountId} {...access} Dashboard={Dashboard} />;
}

function StagingReader({ client, accountId, Dashboard }) {
  const [local, setLocal] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState(null);

  useEffect(() => {
    if (local) return;
    const controller = new AbortController();
    loadStagingDashboard(client, accountId, {
      projectRef: stagingProjectRef, origin: window.location.origin, signal: controller.signal,
    }).then(
      (cloud) => { if (!controller.signal.aborted) setResult({ attempt, cloud }); },
      () => { if (!controller.signal.aborted) setResult({ attempt }); }
    );
    return () => controller.abort();
  }, [accountId, attempt, client, local]);

  const refresh = () => setAttempt((value) => value + 1);
  const openLocal = () => { setLocal(true); setResult(null); };
  if (local) return <Dashboard cloudControls={{ openCloud: () => setLocal(false), label: "Staging Cloud" }} />;
  if (result?.attempt !== attempt || !result.cloud) {
    const failed = result?.attempt === attempt;
    return (
      <CloudStatus
        message={failed ? "DayFlow couldn’t load your staging records." : "Loading your staging cloud records…"}
        openLocal={openLocal}
        retry={failed ? refresh : undefined}
      />
    );
  }
  return <Dashboard cloud={result.cloud} cloudControls={{ openLocal, refresh, label: "Staging Cloud" }} />;
}

function CloudView({ client, accountId, Dashboard }) {
  const [local, setLocal] = useState(false);
  const [result, setResult] = useState(null);
  const controller = useRef(null);

  useEffect(() => {
    const sync = makeCloudSync(client, accountId, {
      storage: window.localStorage,
      onState: setResult,
    });
    controller.current = sync;
    const refresh = () => { void sync.sync(); };
    const interval = window.setInterval(refresh, 5000);
    window.addEventListener("focus", refresh);
    window.addEventListener("online", refresh);
    refresh();
    return () => {
      sync.close();
      controller.current = null;
      window.clearInterval(interval);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("online", refresh);
    };
  }, [accountId, client]);

  const save = useCallback((update) => controller.current.save(update), []);
  const openLocal = () => setLocal(true);
  const refresh = useCallback(() => { void controller.current?.sync(); }, []);
  const openCloud = () => { setLocal(false); refresh(); };
  const discardPending = useCallback(() => controller.current?.discardPending(), []);
  if (local) return <Dashboard cloudControls={{ openCloud }} />;
  if (!result?.cloud) return (
    <CloudStatus
      message={result?.status === "unavailable" ? "DayFlow couldn’t load your cloud records." : "Loading your cloud records…"}
      openLocal={openLocal}
      retry={result?.status === "unavailable" ? refresh : undefined}
    />
  );
  return <Dashboard cloud={result.cloud} cloudControls={{
    openLocal, refresh, status: result.status, pending: result.pending,
    save, discardPending, label: stagingProjectRef ? "Staging Cloud" : "DayFlow Cloud",
  }} />;
}

function CloudStatus({ message, openLocal, retry }) {
  return (
    <main className="mx-auto max-w-7xl space-y-4 px-4 py-7 sm:px-6 lg:px-8">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-bold">DayFlow</h1>
        <Account stagingCloud />
      </header>
      <section className="dashboard-panel space-y-3 p-4">
        <p role={retry ? "alert" : "status"}>{message}</p>
        <div className="flex flex-wrap gap-2">
          {retry && <button type="button" className={plannerSecondary} onClick={retry}>Retry Cloud Loading</button>}
          {openLocal && <button type="button" className={plannerSecondary} onClick={openLocal}>Use This Browser</button>}
        </div>
      </section>
    </main>
  );
}
