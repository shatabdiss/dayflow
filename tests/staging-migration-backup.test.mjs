import assert from "node:assert/strict";
import test from "node:test";
import { createBackup } from "../app/backup.js";
import { buildMigrationPayload } from "../app/cloud-migration-payload.js";
import { textDocument, journalRevision } from "../app/journal-model.js";
import { captureMigrationSource } from "../app/migration-preview-model.js";
import { isStagingBackupTarget, requireStagingBackupTarget, stagingSnapshotFromBackup } from "../app/staging-migration-backup.js";

const staging = "stagingabcdefghijklmn";
const project = "abcdefghijklmnopqrstuvwxyz".slice(0, 20);
const other = "otherabcdefghijklmnop";
const origin = "http://localhost:3001";
const url = `https://${project}.supabase.co`;

test("accepts only the exact configured Supabase project on a loopback app", () => {
  assert.equal(isStagingBackupTarget(project, url, origin), true);
  assert.equal(isStagingBackupTarget(project, url + "/", "http://127.0.0.1:3001"), true);
  assert.equal(isStagingBackupTarget(project, url, "http://[::1]:3001"), true);
  assert.equal(isStagingBackupTarget(other, url, origin), false);
  assert.equal(isStagingBackupTarget(staging, url, origin), false);
  assert.equal(isStagingBackupTarget(project, url, "https://get-dayflow.vercel.app"), false);
  assert.equal(isStagingBackupTarget(project, url, "http://localhost.fake.test"), false);
  assert.equal(isStagingBackupTarget(project, url + "/auth", origin), false);
  assert.equal(isStagingBackupTarget(project, url + "?next=1", origin), false);
  assert.equal(isStagingBackupTarget(project, url.replace("https:", "http:"), origin), false);
  assert.equal(isStagingBackupTarget(project, `https://${project}.supabase.co@evil.example/`, origin), false);

  const client = { supabaseUrl: url };
  assert.equal(requireStagingBackupTarget(client, project, origin), client);
  assert.throws(() => requireStagingBackupTarget({ supabaseUrl: `https://${other}.supabase.co` }, project, origin), /does not match/);
  assert.throws(() => requireStagingBackupTarget(null, project, origin), /does not match/);
});

test("uses the existing production backup untouched and maps it without restoring browser data", async () => {
  const time = "2026-12-12T00:00:00Z";
  const diary = { id: "a", type: "diary", date: "2026-12-12", mood: "", content: textDocument("Original note"),
    favourite: false, createdAt: time, updatedAt: time };
  const notes = { entries: [diary], drafts: [{ id: "draft", entryId: diary.id, baseRevision: journalRevision(diary),
    fields: { type: "diary", date: diary.date, mood: "", content: diary.content }, updatedAt: time }], notebookCategories: [] };
  const local = new Map([
    ["timeTrack", JSON.stringify({ history: [{ id: "session", activity: "Study", date: time, duration: 30 }],
      session: { activity: "Study", startTime: time, running: false, elapsedBefore: 5 }, customActivities: [] })],
    ["timeTrackThoughts", JSON.stringify(notes)],
    ["dayflow-auth", "private-auth-fixture"],
  ]);
  const entries = [...local];
  const storage = { getItem: (key) => local.get(key) ?? null };
  const backup = createBackup(storage, new Date(time));
  const originalFile = JSON.stringify(backup, null, 2);
  const fromFile = await buildMigrationPayload(stagingSnapshotFromBackup(originalFile));
  const fromBrowser = await buildMigrationPayload(captureMigrationSource(storage));
  assert.deepEqual(fromFile.rows, fromBrowser.rows);
  assert.equal(fromFile.deferred, 1);
  assert.equal(fromFile.canonical.includes("private-auth-fixture"), false);
  assert.equal(fromFile.rows.journal_drafts[0].base_revision, journalRevision(diary));
  assert.equal(JSON.stringify(backup, null, 2), originalFile);
  assert.deepEqual([...local], entries);
});

test("supports legacy version-1 journal entries and rejects invalid file formats without reading storage", async () => {
  const date = "2026-12-12T00:00:00Z";
  const file = {
    format: "dayflow-backup", version: 1, exportedAt: date,
    data: { tracker: { history: [], customActivities: [], session: null },
      notes: [{ id: "legacy", quote: "Remember", author: "", category: "Other", reflection: "", createdAt: date }] },
  };
  const payload = await buildMigrationPayload(stagingSnapshotFromBackup(JSON.stringify(file)), { timeZone: "Asia/Dhaka" });
  assert.equal(payload.rows.journal_entries[0].legacy_inspiration.id, "legacy");
  assert.throws(() => stagingSnapshotFromBackup(JSON.stringify({ ...file, version: 2 })), /version/);
  assert.throws(() => stagingSnapshotFromBackup("{invalid"), /JSON/);
});
