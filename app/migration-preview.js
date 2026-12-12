import { useEffect, useRef, useState } from "react";
import { buildMigrationPreview, captureMigrationSource } from "./migration-preview-model";
import { plannerPrimary, plannerSecondary } from "./planner-ui";
import { getSupabaseClient } from "./supabase-client";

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
  return <SignedInPreview key={account.id} email={account.email} />;
}

function SignedInPreview({ email }) {
  const dialog = useRef(null);
  const [preview, setPreview] = useState(null);
  const [acknowledged, setAcknowledged] = useState(false);
  const [status, setStatus] = useState("");

  function refreshPreview(source, message = "") {
    setPreview({ source, ...buildMigrationPreview(source) });
    setAcknowledged(false);
    setStatus(message);
  }

  function openPreview() {
    refreshPreview(captureMigrationSource(browserStorage));
    dialog.current.showModal();
  }

  function confirmReview(event) {
    event.preventDefault();
    if (!preview || !acknowledged) return;

    const current = captureMigrationSource(browserStorage);
    if (JSON.stringify(current) !== JSON.stringify(preview.source)) {
      refreshPreview(current, "Local data changed. Review the refreshed counts before confirming.");
      return;
    }
    setStatus("Preview reviewed. No upload was performed and no migration was scheduled.");
  }

  return (
    <>
      <button type="button" onClick={openPreview} className={plannerSecondary}>Preview Cloud Migration</button>
      <dialog
        ref={dialog}
        onClose={(event) => { if (!event.currentTarget.open) setPreview(null); }}
        aria-labelledby="migration-preview-title"
        className="dashboard-panel fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-3xl overflow-y-auto p-5 text-slate-100 sm:p-6 backdrop:bg-slate-950/80"
      >
        <h2 id="migration-preview-title" className="text-xl font-semibold">Local Data Migration Preview</h2>
        {preview && (
          <form onSubmit={confirmReview} className="mt-3 space-y-4">
            <p className="text-sm text-slate-300 wrap-anywhere">
              {email ? <>Signed in as <strong>{email}</strong>. </> : null}
              This preview checks records in this browser only. It compares local data with the schema requirements and does not check existing cloud records.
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
            <label className="flex items-start gap-2 text-sm text-slate-200">
              <input
                type="checkbox"
                checked={acknowledged}
                onChange={(event) => { setAcknowledged(event.target.checked); setStatus(""); }}
                className="mt-0.5 size-4 accent-teal-300"
              />
              I’ve reviewed the local data preview and understand that confirming won’t upload anything.
            </label>
            {status && <p role="status" className="text-sm text-teal-300">{status}</p>}
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" onClick={() => dialog.current.close()} className={plannerSecondary}>Close</button>
              <button type="submit" disabled={!acknowledged} className={plannerPrimary}>Confirm Preview Review</button>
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
