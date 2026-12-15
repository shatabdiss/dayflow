import assert from "node:assert/strict";
import test from "node:test";
import { importCloudMigration, listCloudImportReceipts, verifyCloudImport } from "../app/cloud-migration-import.js";
import { createBackup } from "../app/backup.js";
import { captureMigrationSource } from "../app/migration-preview-model.js";
import { buildMigrationPayload } from "../app/cloud-migration-payload.js";

const account = "00000000-0000-4000-8000-000000000081";
const payload = { canonical: '{"version":1}', version: 1, fingerprint: "a".repeat(64) };
const receipt = { fingerprint: payload.fingerprint, payload_version: 1, summary: { inserted: 2, already_present: 0, deferred: 1 } };

function stub(responses) {
  const calls = [];
  return {
    calls,
    client: {
      rpc(name, args) {
        calls.push({ name, args });
        const reply = Promise.resolve(responses.shift());
        reply.single = () => reply;
        return reply;
      },
    },
  };
}

test("imports the reviewed payload once and requires the matching receipt", async () => {
  const fake = stub([{ data: receipt, error: null }]);
  assert.deepEqual(await importCloudMigration(fake.client, account, payload), receipt);
  assert.deepEqual(fake.calls, [{ name: "dayflow_import_cloud", args: {
    p_canonical_payload: payload.canonical, p_expected_account: account,
  } }]);

  const unexpected = stub([{ data: { ...receipt, fingerprint: "b".repeat(64) }, error: null }]);
  await assert.rejects(importCloudMigration(unexpected.client, account, payload), /could not be confirmed/);
  const conflict = stub([{ error: { code: "23505" } }]);
  await assert.rejects(importCloudMigration(conflict.client, account, payload), /No records were written/);
});

test("verification failure and network retry use a receipt only, never the import endpoint", async () => {
  const fake = stub([
    { data: [receipt], error: null },
    { data: { verified: false, checked: 2, missing: 1, changed: 1 }, error: null },
    { data: null, error: { code: "FETCH" } },
    { data: { verified: true, checked: 2, missing: 0, changed: 0 }, error: null },
  ]);
  const [saved] = await listCloudImportReceipts(fake.client);
  assert.equal((await verifyCloudImport(fake.client, saved)).verified, false);
  await assert.rejects(verifyCloudImport(fake.client, saved), /without uploading again/);
  assert.equal((await verifyCloudImport(fake.client, saved)).verified, true);
  assert.deepEqual(fake.calls.map(({ name }) => name), [
    "dayflow_cloud_import_receipts", "dayflow_verify_cloud_import", "dayflow_verify_cloud_import", "dayflow_verify_cloud_import",
  ]);
  for (const call of fake.calls.slice(1)) {
    assert.deepEqual(call.args, { p_payload_version: 1, p_fingerprint: receipt.fingerprint });
  }
});

test("payload generation and the import client do not mutate LocalStorage or version-1 backups", async () => {
  const timestamp = "2026-12-12T00:00:00Z";
  const entries = [
    ["timeTrack", JSON.stringify({
      history: [{ id: "saved", activity: "Study", date: timestamp, duration: 3 }],
      session: { activity: "Study", startTime: timestamp, running: false, elapsedBefore: 2 },
    })],
    ["timeTrackThoughts", "[]"],
    ["dayflow-auth", "private auth state"],
  ];
  const data = new Map(entries);
  const storage = { getItem: (key) => data.get(key) ?? null };
  const now = new Date(timestamp);
  const before = createBackup(storage, now);
  const mapped = await buildMigrationPayload(captureMigrationSource(storage));
  assert.equal(mapped.deferred, 1);
  assert.equal(Object.hasOwn(JSON.parse(mapped.source.tracker), "session"), false);
  assert.equal(mapped.canonical.includes("private auth state"), false);

  const fake = stub([{ data: { ...receipt, fingerprint: mapped.fingerprint }, error: null }]);
  await importCloudMigration(fake.client, account, mapped);
  assert.deepEqual(createBackup(storage, now), before);
  assert.deepEqual([...data], entries);
});
