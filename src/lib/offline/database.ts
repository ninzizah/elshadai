import Dexie, { type Table } from "dexie";
import {
  scopeKey, validateSealedPayload,
  type OfflineScope, type OfflineCommand, type PendingOverlay,
  type StoredEntity, type ScopedValue, type QueuedBlob,
} from "./types";

class OfflineDatabase extends Dexie {
  declare entities: Table<StoredEntity, [string, string]>;
  declare outbox: Table<OfflineCommand, [string, string]>;
  declare pendingOverlay: Table<PendingOverlay, [string, string]>;
  declare querySnapshots: Table<ScopedValue, [string, string]>;
  declare blobQueue: Table<QueuedBlob, [string, string]>;
  declare syncCursors: Table<ScopedValue, [string, string]>;
  declare idMappings: Table<ScopedValue, [string, string]>;
  declare conflicts: Table<ScopedValue, [string, string]>;

  constructor(name: string) {
    super(name);
    this.version(1).stores({
      entities: "[scope+entityKey], scope",
      outbox: "[scope+operationId], scope, [scope+state]",
      pendingOverlay: "[scope+operationId], scope, [scope+entityKey]",
      querySnapshots: "[scope+key], scope",
      blobQueue: "[scope+key], scope, [scope+operationId]",
      syncCursors: "[scope+key], scope",
      idMappings: "[scope+key], scope",
      conflicts: "[scope+key], scope",
    });
  }
}

/** A scoped, lockable device store. No auth tokens, plaintext PII or network adapter. */
export class OfflineRepository {
  private readonly db: OfflineDatabase;
  private active = true;
  private readonly scope: string;

  constructor(identity: OfflineScope, databaseName = "elshadai-offline-v1") {
    this.scope = scopeKey(identity);
    this.db = new OfflineDatabase(databaseName);
  }

  private assertActive() {
    if (!this.active) throw new Error("Offline identity is locked");
  }

  async enqueue(command: Omit<OfflineCommand, "scope" | "state" | "attempts">): Promise<void> {
    this.assertActive();
    validateSealedPayload(command.payload);
    if (!command.operationId || !command.commandType || !command.payloadHash || !command.entityKey || !Number.isInteger(command.payloadVersion) || command.payloadVersion < 1) {
      throw new Error("Command envelope is incomplete");
    }
    if (command.dependencies.includes(command.operationId)) throw new Error("Command cannot depend on itself");
    await this.db.transaction("rw", this.db.outbox, this.db.pendingOverlay, async () => {
      this.assertActive();
      const existing = await this.db.outbox.get([this.scope, command.operationId]);
      if (existing) {
        if (existing.payloadHash !== command.payloadHash || existing.commandType !== command.commandType || existing.payloadVersion !== command.payloadVersion) {
          throw new Error("Operation ID already has a different payload");
        }
        return;
      }
      for (const dependency of command.dependencies) {
        if (!(await this.db.outbox.get([this.scope, dependency]))) throw new Error("Unknown command dependency");
      }
      await this.db.outbox.add({ ...command, scope: this.scope, state: "queued", attempts: 0 });
      await this.db.pendingOverlay.add({ scope: this.scope, operationId: command.operationId, entityKey: command.entityKey, revision: command.expectedRevision, payload: command.payload });
      this.assertActive();
    });
  }

  async listPending(): Promise<OfflineCommand[]> {
    this.assertActive();
    const commands = await this.db.outbox.where("scope").equals(this.scope).toArray();
    this.assertActive();
    return commands.filter((command) => command.state !== "accepted" && command.state !== "cancelled");
  }

  async listOverlays(): Promise<PendingOverlay[]> {
    this.assertActive();
    const result = await this.db.pendingOverlay.where("scope").equals(this.scope).toArray();
    this.assertActive();
    return result;
  }

  async getConfirmed(entityKey: string): Promise<StoredEntity | undefined> {
    this.assertActive();
    const result = await this.db.entities.get([this.scope, entityKey]);
    this.assertActive();
    return result;
  }

  /** Called only by a future authenticated coordinator after a durable server receipt. */
  async acceptReceipt(operationId: string, payloadHash: string, confirmed: Omit<StoredEntity, "scope">): Promise<void> {
    this.assertActive();
    validateSealedPayload(confirmed.payload);
    await this.db.transaction("rw", this.db.outbox, this.db.pendingOverlay, this.db.entities, async () => {
      this.assertActive();
      const command = await this.db.outbox.get([this.scope, operationId]);
      if (!command || command.payloadHash !== payloadHash) throw new Error("Receipt does not match the pending operation");
      if (command.state === "accepted") return;
      if (command.state === "cancelled" || command.state === "rejected") throw new Error("Operation cannot be accepted");
      await this.db.entities.put({ ...confirmed, scope: this.scope });
      await this.db.outbox.update([this.scope, operationId], { state: "accepted" });
      await this.db.pendingOverlay.delete([this.scope, operationId]);
      this.assertActive();
    });
  }

  /** Stop this handle immediately; pending ciphertext survives sign-out/restart. */
  lock(): void {
    this.active = false;
    this.db.close();
  }

  /** Downloadable confirmed content may be purged without deleting pending captures. */
  async purgeConfirmed(): Promise<void> {
    this.assertActive();
    const tables = [this.db.entities, this.db.querySnapshots, this.db.syncCursors];
    await this.db.transaction("rw", tables, async () => {
      this.assertActive();
      for (const table of tables) await table.where("scope").equals(this.scope).delete();
      this.assertActive();
    });
  }
}