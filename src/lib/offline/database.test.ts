import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import Dexie from "dexie";
import { OfflineRepository } from "./database";
import { scopeKey, type OfflineScope, type OfflineCommand } from "./types";

const identity: OfflineScope = { environment: "test", backendIdentity: "isolated", userId: "alice", organizationId: "church-a" };
const encrypted = { algorithm: "AES-GCM" as const, keyId: "test-key", iv: new Uint8Array(12), ciphertext: new Uint8Array(20) };
const command = (id: string): Omit<OfflineCommand, "scope" | "state" | "attempts"> => ({ operationId: id, commandType: "test.capture", payloadVersion: 1, payloadHash: `hash-${id}`, entityKey: "record-1", dependencies: [], expectedRevision: null, capturedAt: 1, effectiveDate: "2026-11-18", payload: encrypted });
let sequence = 0;
const databases: string[] = [];
const handles: OfflineRepository[] = [];
function open(scope = identity, name?: string) {
  const databaseName = name ?? `offline-test-${++sequence}`;
  databases.push(databaseName);
  const handle = new OfflineRepository(scope, databaseName);
  handles.push(handle);
  return { handle, name: databaseName };
}
afterEach(async () => {
  for (const handle of handles.splice(0)) handle.lock();
  for (const name of new Set(databases.splice(0))) await Dexie.delete(name);
});

describe("isolated durable offline foundation", () => {
  it("retains a locally accepted command and overlay after reopening", async () => {
    const { handle, name } = open();
    await handle.enqueue(command("op-1"));
    handle.lock();
    const reopened = open(identity, name).handle;
    expect((await reopened.listPending()).map((item) => item.operationId)).toEqual(["op-1"]);
    expect((await reopened.listOverlays()).map((item) => item.operationId)).toEqual(["op-1"]);
    expect(await reopened.getConfirmed("record-1")).toBeUndefined();
  });
  it("isolates user, organization, backend and environment", async () => {
    const { handle, name } = open();
    await handle.enqueue(command("op-1"));
    for (const other of [{ userId: "bob" }, { organizationId: "church-b" }, { backendIdentity: "other" }, { environment: "published" }]) {
      const view = open({ ...identity, ...other }, name).handle;
      expect(await view.listPending()).toEqual([]);
      expect(await view.listOverlays()).toEqual([]);
    }
  });
  it("deduplicates the same operation and rejects payload reuse", async () => {
    const { handle } = open();
    await handle.enqueue(command("op-1"));
    await handle.enqueue(command("op-1"));
    await expect(handle.enqueue({ ...command("op-1"), payloadHash: "changed" })).rejects.toThrow("different payload");
    expect(await handle.listPending()).toHaveLength(1);
    expect(await handle.listOverlays()).toHaveLength(1);
  });
  it("rolls back the command when the overlay write fails", async () => {
    const { handle, name } = open();
    await handle.enqueue(command("prepare"));
    const raw = new Dexie(name);
    await raw.open();
    await raw.table("pendingOverlay").add({ scope: scopeKey(identity), operationId: "op-1", entityKey: "record-1" });
    await expect(handle.enqueue(command("op-1"))).rejects.toThrow();
    expect((await handle.listPending()).map((item) => item.operationId)).toEqual(["prepare"]);
    raw.close();
  });
  it("requires matching receipt before promoting pending data", async () => {
    const { handle } = open();
    await handle.enqueue(command("op-1"));
    const confirmed = { entityKey: "record-1", revision: "server-1", payload: encrypted };
    await expect(handle.acceptReceipt("op-1", "wrong-hash", confirmed)).rejects.toThrow("does not match");
    expect(await handle.getConfirmed("record-1")).toBeUndefined();
    await handle.acceptReceipt("op-1", "hash-op-1", confirmed);
    expect(await handle.listPending()).toEqual([]);
    expect(await handle.listOverlays()).toEqual([]);
    expect((await handle.getConfirmed("record-1"))?.revision).toBe("server-1");
  });
  it("locks reads and writes without losing pending captures", async () => {
    const { handle, name } = open();
    await handle.enqueue(command("op-1"));
    handle.lock();
    await expect(handle.listPending()).rejects.toThrow("locked");
    await expect(handle.enqueue(command("op-2"))).rejects.toThrow("locked");
    expect(await open(identity, name).handle.listPending()).toHaveLength(1);
  });
  it("preserves pending captures when confirmed downloads are cleared", async () => {
    const { handle } = open();
    await handle.enqueue(command("op-1"));
    await handle.acceptReceipt("op-1", "hash-op-1", { entityKey: "record-1", revision: "1", payload: encrypted });
    await handle.enqueue(command("op-2"));
    await handle.purgeConfirmed();
    expect(await handle.getConfirmed("record-1")).toBeUndefined();
    expect((await handle.listPending()).map((item) => item.operationId)).toEqual(["op-2"]);
    expect(await handle.listOverlays()).toHaveLength(1);
  });
  it("rejects unknown dependencies and unencrypted payloads", async () => {
    const { handle } = open();
    await expect(handle.enqueue({ ...command("op-1"), dependencies: ["missing"] })).rejects.toThrow("Unknown");
    await expect(handle.enqueue({ ...command("op-1"), payload: { ...encrypted, ciphertext: new Uint8Array(0) } })).rejects.toThrow("encrypted");
    expect(await handle.listPending()).toEqual([]);
  });
});