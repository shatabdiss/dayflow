import { useEffect, useRef, useState } from "react";
import { cloudImportEnabled, importCloudMigration, listCloudImportReceipts, verifyCloudImport } from "./cloud-migration-import";
import { buildMigrationPayload } from "./cloud-migration-payload";
import { checkCloudMigration } from "./cloud-migration-preflight";
import { buildMigrationPreview, captureMigrationSource } from "./migration-preview-model";
import { plannerPrimary, plannerSecondary } from "./planner-ui";
import { getSupabaseClient } from "./supabase-client";
import { isStagingBackupTarget, requireStagingBackupTarget, stagingProjectRef, stagingSnapshotFromBackup, stagingSupabaseUrl } from "./staging-migration-backup";

const browserStorage = { getItem: (key) => window.localStorage.getItem(key) };

export default function MigrationPreview() {
  const [account, setAccount] = useState(null);

  useEffect(() => {
    const client = getSupabaseClient();
    if (!client) return;
    const { data: { subscription } } = client.auth.onAuthStateChange((_event, session) => {
      setAccount(session?.user ?? null);
    });
    return () => subscription.unsubscribe();
  }, []);

  if (!account?.id) return null;
  return <SignedInPreview key={account.id} account={account} />;
}

function SignedInPreview({ account }) {
  const dialog = useRef(null);
  const pendingCheck = useRef(null);
  const fileSelection = useRef(0);
  const [preview, setPreview] = useState(null);
  const [acknowledged, setAcknowledged] = useState(false);
  const [status, setStatus] = useState("");
  const [cloudCheck, setCloudCheck] = useState(null);
  const [fileError, setFileError] = useState("");
  const [importState, setImportState] = useState({});
  const importBusy = Boolean(importState.pending);
  const stagingMode = cloudImportEnabled &&
    isStagingBackupTarget(stagingProjectRef, stagingSupabaseUrl, window.location.origin);
  // An explicitly configured staging destination must match. Never fall back to a direct import.
  const importEnabled = cloudImportEnabled && (!stagingProjectRef || stagingMode);
  const canImport = importEnabled && acknowledged && cloudCheck?.rows?.some(({ new: count, identical }) => count || identical)
    && !cloudCheck.rows.some(({ conflicting }) => conflicting);

  useEffect(() => () => pendingCheck.current?.abort(), []);

  function previewClient() {
    const client = getSupabaseClient();
    return stagingProjectRef ? requireStagingBackupTarget(client, stagingProjectRef, window.location.origin) : client;
  }

  function currentSource() {
    return preview?.filename ? preview.source : captureMigrationSource(browserStorage);
  }

  function refreshPreview(source, message = "", filename = "") {
    pendingCheck.current?.abort();
    pendingCheck.current = null;
    setCloudCheck(null);
    setPreview({ source, filename, ...buildMigrationPreview(source) });
    setAcknowledged(false);
    setStatus(message);
  }

  function openPreview() {
    setFileError("");
    setImportState({});
    if (stagingMode) {
      setPreview(null);
    } else {
      refreshPreview(captureMigrationSource(browserStorage));
    }
    dialog.current.showModal();
  }

  async function selectBackup(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!importEnabled || !file) return;

    const selection = ++fileSelection.current;
    pendingCheck.current?.abort();
    pendingCheck.current = null;
    setPreview(null);
    setCloudCheck(null);
    setAcknowledged(false);
    setFileError("");
    setImportState({});

    try {
      if (file.size > 12582912) throw new Error("This backup exceeds the cloud import size limit.");
      const source = stagingSnapshotFromBackup(await file.text());
      if (selection === fileSelection.current) refreshPreview(source, "", file.name);
    } catch (error) {
      if (selection === fileSelection.current) setFileError(error.message);
    }
  }

  async function runCloudCheck() {
    if (!preview || pendingCheck.current) return;
    const source = currentSource();
    if (JSON.stringify(source) !== JSON.stringify(preview.source)) {
      refreshPreview(source, "Local data changed. Review the refreshed counts before checking again.");
      return;
    }

    const controller = new AbortController();
    pendingCheck.current = controller;
    setCloudCheck({ checking: true });
    try {
      const payload = await buildMigrationPayload(source, {
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      });
      if (controller.signal.aborted) return;
      const rows = await checkCloudMigration(previewClient(), account.id, payload, { signal: controller.signal });
      const current = currentSource();
      if (JSON.stringify(current) !== JSON.stringify(source)) {
        refreshPreview(current, "Local data changed during the cloud check. Review the new preview and check again.");
      } else {
        setCloudCheck({ rows, fingerprint: payload.fingerprint });
      }
    } catch (error) {
      if (!controller.signal.aborted) setCloudCheck({ error: error.message });
    } finally {
      if (pendingCheck.current === controller) pendingCheck.current = null;
    }
  }

  async function verifyReceipt(receipt) {
    setImportState({ pending: "Verifying stored records…", receipt });
    try {
      const verification = await verifyCloudImport(previewClient(), receipt);
      setImportState({ receipt, verification });
    } catch (error) {
      setImportState({ receipt, error: error.message });
    }
  }

  async function loadReceipts() {
    setImportState({ pending: "Loading receipts…" });
    try {
      setImportState({ receipts: await listCloudImportReceipts(previewClient()) });
    } catch (error) {
      setImportState({ error: error.message });
    }
  }

  async function confirmImport(event) {
    event.preventDefault();
    if (!canImport || importBusy || pendingCheck.current) return;
    const source = currentSource();
    if (JSON.stringify(source) !== JSON.stringify(preview.source)) {
      refreshPreview(source, "Local data changed. Review it and check cloud conflicts again.");
      return;
    }

    setImportState({ pending: "Preparing cloud import…" });
    try {
      const payload = await buildMigrationPayload(source, { timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone });
      if (payload.fingerprint !== cloudCheck.fingerprint || JSON.stringify(source) !== JSON.stringify(currentSource())) {
        refreshPreview(currentSource(), stagingMode
          ? "The backup mapping changed. Review it and check cloud conflicts again."
          : "Local data changed. Review it and check cloud conflicts again.", preview.filename);
        setImportState({});
        return;
      }
      setImportState({ pending: "Importing records into your cloud account…" });
      const receipt = await importCloudMigration(previewClient(), account.id, payload);
      await verifyReceipt(receipt);
    } catch (error) {
      setImportState({ error: error.message });
    }
  }

  function closePreview(event) {
    if (event.currentTarget.open) return;
    fileSelection.current++;
    pendingCheck.current?.abort();
    pendingCheck.current = null;
    setPreview(null);
  }

  function confirmReview(event) {
    event.preventDefault();
    if (!preview || !acknowledged) return;

    const current = currentSource();
    if (JSON.stringify(current) !== JSON.stringify(preview.source)) {
      refreshPreview(current, "Local data changed. Review the refreshed counts before confirming.");
      return;
    }
    setStatus("Preview reviewed. No upload was performed and no migration was scheduled.");
  }

  return (
    <>
      <button type="button" onClick={openPreview} className={plannerSecondary}>
        {stagingMode ? "Preview Staging Backup" : "Preview Cloud Migration"}
      </button>
      <dialog
        ref={dialog}
        onClose={closePreview}
        onCancel={(event) => { if (importBusy) event.preventDefault(); }}
        aria-labelledby="migration-preview-title"
        className="dashboard-panel fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-3xl overflow-y-auto p-5 text-slate-100 sm:p-6 backdrop:bg-slate-950/80"
      >
        <h2 id="migration-preview-title" className="text-xl font-semibold">{stagingMode ? "Staging Backup Preview" : "Local Data Migration Preview"}</h2>
        {stagingProjectRef && !stagingMode && (
          <p className="mt-2 text-sm text-amber-200">Staging backup import is unavailable. Check the staging project settings and open DayFlow on localhost.</p>
        )}
        {importEnabled && (
          <div className="mt-3 space-y-2">
            <p className="text-sm text-slate-300 wrap-anywhere">{stagingMode ? <>Staging project <strong>{stagingProjectRef}</strong></> : "Cloud destination"}{account.email ? <> · <strong>{account.email}</strong></> : null}</p>
            <p className="text-sm text-slate-300 wrap-anywhere">Supabase URL <strong>{stagingSupabaseUrl}</strong></p>
            <label className="block space-y-1 text-sm">
              <span>{stagingMode ? "Choose a DayFlow JSON backup" : "Choose a backup file (optional)"}</span>
              <input type="file" accept=".json,application/json" onChange={selectBackup} disabled={importBusy || cloudCheck?.checking}
                className="block w-full text-sm text-slate-300 file:mr-2 file:rounded-lg file:border-0 file:bg-slate-700 file:px-3 file:py-2 file:text-slate-100" />
            </label>
            {fileError && <p role="alert" className="text-sm text-rose-300">{fileError}</p>}
            {!stagingMode && (preview?.filename || fileError) && <button type="button" onClick={() => {
              setFileError("");
              refreshPreview(captureMigrationSource(browserStorage));
            }} disabled={importBusy || cloudCheck?.checking} className={plannerSecondary}>Use This Browser’s Records</button>}
            {!preview && <button type="button" onClick={() => dialog.current.close()} className={plannerSecondary}>Close</button>}
          </div>
        )}
        {preview && (
          <form onSubmit={importEnabled ? confirmImport : confirmReview} className="mt-3 space-y-4">
            <p className="text-sm text-slate-300 wrap-anywhere">
              {account.email ? <>Signed in as <strong>{account.email}</strong>. </> : null}
              {preview.filename
                ? <>Review <strong>{preview.filename}</strong>. The conflict check compares records in this browser before upload.</>
                : "Start with your local record counts. The optional cloud check reads your account’s records and compares them in this browser."}
            </p>
            <PreviewCounts rows={preview.rows} />
            {preview.issues.length > 0 && (
              <details open className="dashboard-inset rounded-xl p-3">
                <summary className="cursor-pointer font-semibold text-teal-300">Local validation findings ({preview.issues.length})</summary>
                <ul className="mt-2 max-h-52 space-y-2 overflow-y-auto text-sm text-slate-300">
                  {preview.issues.map(({ label, status, message }, index) => (
                    <li key={index} className="wrap-anywhere">
                      <strong className={status === "invalid" ? "text-rose-300" : "text-amber-200"}>{label}</strong>
                      <span> — {message}</span>
                    </li>
                  ))}
                </ul>
              </details>
            )}
            <p className="text-sm text-slate-300">
              Ready records are candidates for a future migration. Review and invalid records need attention. Active timers are deferred. Reflections are part of their planner day.
            </p>
            <div className="space-y-2">
              <button type="button" onClick={runCloudCheck} disabled={cloudCheck?.checking || importBusy || Boolean(stagingProjectRef && !stagingMode)} className={plannerSecondary}>
                {cloudCheck?.checking ? "Checking cloud records…" : "Check Cloud Conflicts"}
              </button>
              {cloudCheck?.error && <p role="alert" className="text-sm text-rose-300 wrap-anywhere">{cloudCheck.error}</p>}
              {cloudCheck?.rows && <CloudCounts rows={cloudCheck.rows} />}
            </div>
            <label className="flex items-start gap-2 text-sm text-slate-200">
              <input
                type="checkbox"
                checked={acknowledged}
                disabled={importBusy}
                onChange={(event) => { setAcknowledged(event.target.checked); setStatus(""); }}
                className="mt-0.5 size-4 accent-teal-300"
              />
              {importEnabled
                ? preview.filename
                  ? "I own the records in this backup and want to copy them to the account shown above."
                  : "I own these local records and want to copy them to the signed-in account shown above."
                : "I’ve reviewed the local data preview and understand that confirming won’t upload anything."}
            </label>
            {status && <p role="status" className="text-sm text-teal-300">{status}</p>}
            {importEnabled && <ImportResult state={importState} onVerify={verifyReceipt} />}
            <div className="flex flex-wrap justify-end gap-2">
              {importEnabled && (
                <button type="button" disabled={importBusy} onClick={loadReceipts} className={plannerSecondary}>View Import Receipts</button>
              )}
              <button type="button" disabled={importBusy} onClick={() => dialog.current.close()} className={plannerSecondary}>Close</button>
              <button type="submit" disabled={importEnabled ? !canImport || importBusy || cloudCheck?.checking : !acknowledged} className={plannerPrimary}>
                {importEnabled ? (stagingMode ? "Import Backup to Staging" : "Import to Cloud") : "Confirm Preview Review"}
              </button>
            </div>
          </form>
        )}
      </dialog>
    </>
  );
}

function PreviewCounts({ rows }) {
  const visible = rows.filter(({ label, found }) => label !== "Unclassified journal entries" || found);
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-100 text-left text-sm">
        <caption className="sr-only">Local record counts by category and validation status</caption>
        <thead className="text-slate-300">
          <tr>
            {["Category", "Found", "Ready", "Review", "Invalid", "Deferred"].map((heading) => (
              <th key={heading} scope="col" className="px-2 py-1">{heading}</th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-700">
          {visible.map(({ label, found, ready, review, invalid, deferred }) => (
            <tr key={label}>
              <th scope="row" className="px-2 py-1 font-medium">{label}</th>
              {[found, ready, review, invalid, deferred].map((value, index) => (
                <td key={index} className="px-2 py-1 tabular-nums">{value}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function CloudCounts({ rows }) {
  const totals = rows.reduce((summary, row) => ({
    new: summary.new + row.new,
    identical: summary.identical + row.identical,
    conflicting: summary.conflicting + row.conflicting,
  }), { new: 0, identical: 0, conflicting: 0 });

  return (
    <div role="status" className="dashboard-inset rounded-xl p-3 text-sm text-slate-300">
      <p>{totals.new} new, {totals.identical} identical, {totals.conflicting} conflicting.</p>
      {totals.conflicting > 0 && (
        <ul className="mt-2">
          {rows.filter((row) => row.conflicting).map((row) => (
            <li key={row.table} className="capitalize">{row.table.replaceAll("_", " ")} — {row.conflicting}</li>
          ))}
        </ul>
      )}
      <p className="mt-2">Counts are a point-in-time comparison. No local data was uploaded.</p>
    </div>
  );
}

function ImportResult({ state, onVerify }) {
  const { pending, error, receipt, verification, receipts } = state;
  return (
    <div className="space-y-2 text-sm">
      {pending && <p role="status" className="text-teal-300">{pending}</p>}
      {error && <p role="alert" className="text-rose-300">{error}</p>}
      {receipt && (
        <div className="dashboard-inset space-y-2 rounded-xl p-3">
          <p>{receipt.summary.inserted} inserted, {receipt.summary.already_present} already present, {receipt.summary.deferred} deferred.</p>
          <p className="wrap-anywhere text-slate-300">Receipt {receipt.fingerprint}</p>
          {verification?.verified && <p role="status" className="text-teal-300">Verified {verification.checked} stored records.</p>}
          {verification && !verification.verified && (
            <p role="alert" className="text-rose-300">
              Verification found {verification.missing} missing and {verification.changed} changed records. Your local data has been kept.
            </p>
          )}
          {!pending && !verification?.verified && (
            <button type="button" className={plannerSecondary} onClick={() => onVerify(receipt)}>Retry Verification</button>
          )}
        </div>
      )}
      {receipts && (receipts.length ? (
        <ul className="space-y-2">
          {receipts.map((item) => (
            <li key={item.payload_version + ":" + item.fingerprint} className="dashboard-inset rounded-xl p-3">
              <p>{new Date(item.completed_at).toLocaleString()} · {item.fingerprint.slice(0, 12)}</p>
              <button type="button" className={plannerSecondary + " mt-2"} onClick={() => onVerify(item)}>Verify Receipt</button>
            </li>
          ))}
        </ul>
      ) : <p role="status">No completed imports for this account.</p>)}
    </div>
  );
}
