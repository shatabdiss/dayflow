import { applyOptimistic, buildSyncChange, canRebase, cloudView, wireChanges } from "./cloud-sync-model.js";

export const cloudSyncEnabled = process.env.NEXT_PUBLIC_DAYFLOW_CLOUD_SYNC_ENABLED === "true";

export function makeCloudSync(client, accountId, { storage, onState }) {
  const prefix = "dayflow-cloud-pending:" + new URL(client.supabaseUrl).host + ":" + accountId + ":";
  let snapshot = null;
  let working = false;
  let closed = false;
  let conflict = false;
  let queue = [];

  function optimistic() {
    return queue.reduce(applyOptimistic, snapshot);
  }

  function publish(status) {
    if (!closed) onState({ cloud: snapshot ? cloudView(optimistic()) : null, status, pending: queue.length });
  }

  function store(operation) {
    storage.setItem(prefix + operation.id, JSON.stringify(operation));
  }

  function readQueue() {
    return Object.keys(storage).filter((key) => key.startsWith(prefix)).map((key) => {
      const operation = JSON.parse(storage.getItem(key));
      if (!operation || prefix + operation.id !== key) throw new Error("Invalid saved sync operation.");
      return operation;
    }).sort((a, b) => a.createdAt - b.createdAt || a.sequence - b.sequence || a.id.localeCompare(b.id));
  }

  async function read(revision) {
    const { data, error } = await client.rpc("dayflow_sync_read", {
      p_expected_account: accountId,
      p_revision: revision ?? null,
    });
    if (error || !/^[a-f0-9]{64}$/.test(data?.revision ?? "") || (!data.rows && data.revision !== revision)) {
      throw new Error("Cloud data could not be read.");
    }
    return data.rows ? data : snapshot;
  }

  async function send(operation) {
    const { data, error } = await client.rpc("dayflow_sync_apply", {
      p_expected_account: accountId,
      p_operation_id: operation.id,
      p_revision: operation.revision,
      p_changes: wireChanges(operation),
    });
    if (error) {
      if (["22023", "23502", "23503", "23505", "23514"].includes(error.code)) {
        conflict = true;
        return false;
      }
      throw new Error("Cloud changes could not be saved.");
    }
    if (typeof data?.applied !== "boolean") throw new Error("Cloud changes could not be confirmed.");
    return data.applied;
  }

  async function sync() {
    if (working || closed || conflict) return;
    working = true;
    try {
      if (!snapshot) {
        queue = readQueue();
        snapshot = await read();
        if (closed) return;
        // A saved change may already have landed. Keep it queued until its receipt is confirmed.
        if (!queue.length) publish("synced");
      }
      if (queue.length) {
        while (queue.length && !closed) {
          const operation = queue[0];
          let applied = await send(operation);
          if (closed) return;
          if (!applied && !conflict) {
            const latest = await read();
            if (closed) return;
            if (canRebase(operation, latest)) {
              operation.revision = latest.revision;
              store(operation);
              applied = await send(operation);
              if (closed) return;
              if (!applied && !conflict) {
                publish("waiting");
                return;
              }
            } else {
              conflict = true;
            }
          }
          if (!applied) {
            publish("conflict");
            return;
          }
          // Keep the durable operation until a fresh authoritative snapshot is available.
          const latest = await read();
          if (closed) return;
          storage.removeItem(prefix + operation.id);
          queue.shift();
          snapshot = latest;
          publish(queue.length ? "saving" : "synced");
        }
      } else {
        const latest = await read(snapshot.revision);
        if (closed) return;
        // An edit may have been queued while the read was in flight.
        if (!queue.length && latest !== snapshot) snapshot = latest;
        publish(queue.length ? "saving" : "synced");
      }
    } catch {
      if (!closed) {
        try { publish(snapshot ? "waiting" : "unavailable"); }
        catch { onState({ cloud: null, status: "unavailable", pending: queue.length }); }
      }
    } finally {
      working = false;
    }
  }

  let sequence = 0;
  function save(update) {
    if (closed || !snapshot) throw new Error("Wait for your cloud data to load.");
    if (conflict) throw new Error("Resolve the pending cloud change first.");
    // Refresh outstanding operations from other tabs only on initial load. Each tab
    // may process its own operations, and the database deduplicates retries by ID.
    const current = optimistic();
    const operation = buildSyncChange(current, update(cloudView(current)));
    if (!operation) return;
    Object.assign(operation, { revision: snapshot.revision, createdAt: Date.now(), sequence: sequence++ });
    cloudView(applyOptimistic(current, operation));
    try {
      store(operation);
    } catch {
      throw new Error("DayFlow couldn’t keep this change for retry. Check browser storage and try again.");
    }
    queue.push(operation);
    publish("saving");
    void sync();
  }

  async function discardPending() {
    if (closed || working || !conflict) return;
    working = true;
    try {
      const latest = await read();
      if (closed) return;
      for (const operation of queue) storage.removeItem(prefix + operation.id);
      queue = [];
      snapshot = latest;
      conflict = false;
      publish("synced");
    } catch {
      publish("conflict");
    } finally {
      working = false;
    }
  }

  return { sync, save, discardPending, close() { closed = true; } };
}
