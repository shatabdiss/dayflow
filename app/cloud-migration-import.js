export const cloudImportEnabled = process.env.NEXT_PUBLIC_DAYFLOW_CLOUD_IMPORT_ENABLED === "true";

export async function importCloudMigration(client, accountId, payload) {
  const { data, error } = await client.rpc("dayflow_import_cloud", {
    p_canonical_payload: payload.canonical,
    p_expected_account: accountId,
  }).single();

  if (error?.code === "23505") throw new Error("Cloud records conflict with this import. No records were written.");
  if (error?.code === "42501") throw new Error("The account changed or the import is unavailable.");
  if (error?.code === "22023") throw new Error("This payload has unsupported records or fields. No records were written.");
  if (error || data?.fingerprint !== payload.fingerprint || data?.payload_version !== payload.version) {
    throw new Error("The import result could not be confirmed. Check saved receipts or retry the same import.");
  }
  return data;
}

export async function listCloudImportReceipts(client) {
  const { data, error } = await client.rpc("dayflow_cloud_import_receipts");
  if (error || !Array.isArray(data)) throw new Error("Couldn’t read saved import receipts. Try again.");
  return data;
}

export async function verifyCloudImport(client, receipt) {
  const { data, error } = await client.rpc("dayflow_verify_cloud_import", {
    p_payload_version: receipt.payload_version,
    p_fingerprint: receipt.fingerprint,
  }).single();
  if (error || typeof data?.verified !== "boolean") {
    throw new Error("Couldn’t verify this receipt. Retry verification without uploading again.");
  }
  return data;
}
