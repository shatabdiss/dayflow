import { useEffect, useRef, useState } from "react";
import { Database, Download, Info, Upload } from "lucide-react";
import { backupFilename, createBackup, parseBackup, restoreBackup } from "./backup";
import MigrationPreview from "./migration-preview";
import { readJournal, notesStorageKey, notifyNotesChanged } from "./notes-storage";
import { readTracker, trackerStorageKey, notifyTrackerChanged } from "./tracker";

const warningKey = "dayFlowStorageWarningAcknowledged";
const dialogStyle = "dashboard-panel fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg overflow-y-auto p-5 text-slate-100 sm:p-6 backdrop:bg-slate-950/80";
const primaryButton = "inline-flex items-center justify-center gap-2 rounded-xl bg-teal-300 px-4 py-2 font-semibold text-slate-950 hover:bg-teal-200";
const secondaryButton = "dashboard-inset inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2 font-semibold text-teal-300 hover:border-teal-400";

function cloudBackupStorage({ tracker, journal }, includeKeys = false) {
  const history = includeKeys ? tracker.history : tracker.history.map(({ sessionKey: _key, ...record }) => record);
  const data = new Map([[trackerStorageKey, JSON.stringify({ ...tracker, history })], [notesStorageKey, JSON.stringify(journal)]]);
  return { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => data.set(key, value), removeItem: (key) => data.delete(key) };
}

function downloadBackup(storage) {
  const now = new Date();
  const backup = createBackup(storage, now);
  const file = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = backupFilename(now);
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function DataManagement({ onExportCsv, onRestored, cloud, onCloudRestore }) {
  const [pending, setPending] = useState(null);
  const [mode, setMode] = useState("");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [dialogStatus, setDialogStatus] = useState("");
  const [dialogError, setDialogError] = useState("");
  const fileInput = useRef(null);
  const warningDialog = useRef(null);
  const importDialog = useRef(null);

  useEffect(() => {
    if (cloud) return;
    try {
      if (localStorage.getItem(warningKey)) return;
    } catch {
      // The warning still applies when storage is unavailable.
    }
    warningDialog.current.showModal();
  }, [cloud]);

  useEffect(() => {
    if (pending) importDialog.current.showModal();
  }, [pending]);

  function acknowledgeWarning() {
    try {
      localStorage.setItem(warningKey, "true");
    } catch {
      setError("Browser storage is unavailable, so DayFlow couldn’t remember your acknowledgement.");
    }
    warningDialog.current.close();
  }

  function exportBackup(inDialog = false) {
    const showStatus = inDialog ? setDialogStatus : setStatus;
    const showError = inDialog ? setDialogError : setError;
    showStatus("");
    showError("");
    try {
      downloadBackup(cloud ? cloudBackupStorage(cloud) : localStorage);
      showStatus("Your backup download has started.");
    } catch (failure) {
      showError(failure.message || "DayFlow couldn’t export a backup.");
    }
  }

  async function selectBackup(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setStatus("");
    setError("");
    let contents;
    try {
      contents = await file.text();
    } catch {
      setError("DayFlow couldn’t open this file. Select the backup again and try importing it.");
      return;
    }

    try {
      setPending({ backup: parseBackup(contents), name: file.name });
    } catch (failure) {
      setError(failure.message);
    }
  }

  function finishImport(event) {
    event.preventDefault();
    if (!pending || !mode || (cloud && !onCloudRestore)) return;

    try {
      if (onCloudRestore) {
        onCloudRestore((current) => {
          const storage = cloudBackupStorage(current, true);
          restoreBackup(storage, pending.backup, mode);
          return { tracker: readTracker(storage.getItem(trackerStorageKey)), journal: readJournal(storage) };
        });
      } else {
        restoreBackup(localStorage, pending.backup, mode);
      }
    } catch (failure) {
      setDialogError(failure.message);
      return;
    }

    if (!cloud) {
      notifyTrackerChanged();
      notifyNotesChanged();
    }
    onRestored();
    setStatus(cloud ? "Backup changes queued for cloud sync." : mode === "merge" ? "Backup merged with your data." : "Data restored from backup.");
    importDialog.current.close();
  }

  function resetImport() {
    setPending(null);
    setMode("");
    setDialogStatus("");
    setDialogError("");
  }

  function exportCsv() {
    const message = onExportCsv();
    setStatus(message ? "" : "Your CSV download has started.");
    setError(message);
  }

  return (
    <section id="data-management" aria-labelledby="data-title" className="dashboard-panel mt-5 scroll-mt-5 p-4 sm:p-6">
      <h2 id="data-title" className="mb-4 flex items-center gap-3 text-lg font-semibold">
        <span className="dashboard-heading-icon"><Database size={18} aria-hidden="true" /></span>
        Data Management
      </h2>
      <p className="mb-4 max-w-3xl text-slate-300">
        {cloud
          ? onCloudRestore
            ? "Export a JSON backup of your cloud data, restore a backup to this account, or export completed sessions as CSV."
            : "Export a copy of your staging records as a JSON backup or completed sessions as CSV."
          : "DayFlow saves your activities, goals, planner, and journal in this browser. Use a JSON backup to keep or restore a full copy. Export a CSV of completed sessions for spreadsheets."}
      </p>
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        <button type="button" onClick={() => exportBackup()} className={primaryButton}>
          <Download size={17} aria-hidden="true" /> Export Backup
        </button>
        {(!cloud || onCloudRestore) && <button type="button" onClick={() => fileInput.current.click()} className={secondaryButton}>
          <Upload size={17} aria-hidden="true" /> Import Backup
        </button>}
        <input ref={fileInput} type="file" accept=".json,application/json" aria-label="Choose a DayFlow backup" onChange={selectBackup} hidden />
        <button type="button" onClick={exportCsv} className={secondaryButton}>
          <Download size={17} aria-hidden="true" /> Export CSV
        </button>
        {!cloud && <button type="button" onClick={() => warningDialog.current.showModal()} className={secondaryButton}>
          <Info size={17} aria-hidden="true" /> View Storage Warning
        </button>}
        {!cloud && <MigrationPreview />}
      </div>
      {status && <p role="status" className="mt-4 text-teal-300">{status}</p>}
      {error && <p role="alert" className="mt-4 text-rose-300">{error}</p>}

      <dialog ref={warningDialog} aria-labelledby="storage-warning-title" className={dialogStyle}>
        <div className="mb-4 flex items-start gap-3">
          <span className="dashboard-heading-icon"><Info size={19} aria-hidden="true" /></span>
          <h2 id="storage-warning-title" className="text-xl font-semibold">Important: Your Data Is Stored in This Browser</h2>
        </div>
        <div className="space-y-3 text-slate-300">
          <p>DayFlow stores your activities, productivity history, goals, planner, and journal in this browser. Your data is not automatically saved to an online account or synced across devices.</p>
          <p>Clearing browser data, uninstalling the browser, or losing access to this browser profile can permanently remove your records.</p>
          <p>Use <strong className="text-slate-100">Export Backup</strong> regularly and keep the file somewhere safe. Use <strong className="text-slate-100">Import Backup</strong> to restore it.</p>
        </div>
        <button type="button" onClick={acknowledgeWarning} className={`mt-5 w-full sm:w-auto ${primaryButton}`}>I Understand</button>
      </dialog>

      <dialog ref={importDialog} onClose={resetImport} aria-labelledby="import-title" className={dialogStyle}>
        <h2 id="import-title" className="text-xl font-semibold">Confirm Backup Import</h2>
        {pending && (
          <form onSubmit={finishImport} className="mt-3 space-y-4">
            <p className="wrap-anywhere text-slate-300">
              <strong className="text-slate-100">{pending.name}</strong> contains {pending.backup.data.tracker.history.length} completed sessions, {(pending.backup.data.tracker.goals ?? []).length} goals, {(pending.backup.data.tracker.planner?.plans ?? []).length} daily plans, {pending.backup.data.notes.length} journal entries, and {(pending.backup.data.journal?.drafts ?? []).length} journal drafts.
            </p>
            <fieldset className="space-y-2">
              <legend className="mb-2 font-semibold">{cloud ? "Choose how to restore to your cloud account" : "Choose how to import"}</legend>
              <label className="dashboard-inset flex cursor-pointer items-start gap-3 rounded-xl p-3">
                <input type="radio" name="import-mode" value="merge" checked={mode === "merge"} onChange={() => setMode("merge")} className="mt-1.5 accent-teal-300" />
                <span>
                  <strong className="block">Merge with Existing Data</strong>
                  <span className="text-sm text-slate-300">Add missing records. Keep your current records and add missing goal and planner data. Your active or paused timer is kept.</span>
                </span>
              </label>
              <label className="dashboard-inset flex cursor-pointer items-start gap-3 rounded-xl p-3">
                <input type="radio" name="import-mode" value="replace" checked={mode === "replace"} onChange={() => setMode("replace")} className="mt-1.5 accent-teal-300" />
                <span>
                  <strong className="block">Replace Existing Data</strong>
                  <span className="text-sm text-slate-300">Replace your sessions, custom activities, timer state, and journal entries. Goals, planner data, and journal drafts are replaced when included. Older journal backups replace Inspiration entries and retain Diary and Notebook.</span>
                </span>
              </label>
            </fieldset>
            {mode === "replace" && (
              <div className="rounded-xl border border-amber-500/35 bg-amber-400/10 p-3">
                <p className="mb-3 text-sm text-amber-100">Export your current data first so you can recover it if you need to.</p>
                <button type="button" onClick={() => exportBackup(true)} className={secondaryButton}>Export Current Backup</button>
              </div>
            )}
            {dialogStatus && <p role="status" className="text-teal-300">{dialogStatus}</p>}
            {dialogError && <p role="alert" className="text-rose-300">{dialogError}</p>}
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" onClick={() => importDialog.current.close()} className={secondaryButton}>Cancel</button>
              <button type="submit" disabled={!mode} className={primaryButton}>Confirm Import</button>
            </div>
          </form>
        )}
      </dialog>
    </section>
  );
}
