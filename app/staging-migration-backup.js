import { parseBackup } from "./backup.js";
import { notesStorageKey } from "./notes-storage.js";
import { trackerStorageKey } from "./tracker.js";

export const stagingProjectRef = process.env.NEXT_PUBLIC_DAYFLOW_STAGING_PROJECT_REF;
export const stagingSupabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;

export function isStagingBackupTarget(projectRef, supabaseUrl, pageOrigin) {
  if (!/^[a-z0-9]{20}$/.test(projectRef ?? "") || !supabaseUrl || !pageOrigin) return false;

  try {
    const page = new URL(pageOrigin);
    return ["http:", "https:"].includes(page.protocol) &&
      ["localhost", "127.0.0.1", "[::1]"].includes(page.hostname) &&
      page.href === page.origin + "/" &&
      new URL(supabaseUrl).href === `https://${projectRef}.supabase.co/`;
  } catch {
    return false;
  }
}

export function requireStagingBackupTarget(client, projectRef, pageOrigin) {
  if (!isStagingBackupTarget(projectRef, client?.supabaseUrl, pageOrigin)) {
    throw new Error("The active Supabase client does not match the configured localhost staging destination.");
  }
  return client;
}

export function stagingSnapshotFromBackup(text) {
  const { data } = parseBackup(text);
  const journal = data.journal ? {
    entries: data.notes,
    drafts: data.journal.drafts,
    notebookCategories: data.journal.notebookCategories,
  } : data.notes;

  return {
    [trackerStorageKey]: { raw: JSON.stringify(data.tracker) },
    [notesStorageKey]: { raw: JSON.stringify(journal) },
  };
}
