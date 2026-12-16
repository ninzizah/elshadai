/** Infrastructure only: no existing module is opted into persistence or replay. */
export interface OfflineScope {
  environment: string;
  backendIdentity: string;
  userId: string;
  organizationId: string;
}

export function scopeKey(scope: OfflineScope): string {
  const values = [scope.environment, scope.backendIdentity, scope.userId, scope.organizationId];
  if (values.some((value) => !value.trim())) throw new Error("Offline identity is incomplete");
  return JSON.stringify(values);
}

/** Only already encrypted payloads enter the durable foundation. Keys are never stored here. */
export interface SealedPayload {
  algorithm: "AES-GCM";
  keyId: string;
  iv: Uint8Array;
  ciphertext: Uint8Array;
}

export type CommandState = "queued" | "sending" | "accepted" | "retry_wait" | "needs_auth" | "conflict" | "rejected" | "blocked_dependency" | "cancelled";

export interface OfflineCommand {
  scope: string;
  operationId: string;
  commandType: string;
  payloadVersion: number;
  payloadHash: string;
  entityKey: string;
  dependencies: string[];
  expectedRevision: string | null;
  capturedAt: number;
  effectiveDate: string;
  payload: SealedPayload;
  state: CommandState;
  attempts: number;
}

export interface StoredEntity {
  scope: string;
  entityKey: string;
  revision: string | null;
  payload: SealedPayload;
}

export interface PendingOverlay extends StoredEntity {
  operationId: string;
}

export interface ScopedValue {
  scope: string;
  key: string;
  payload: SealedPayload;
}

export interface QueuedBlob extends ScopedValue {
  operationId: string;
}

export function validateSealedPayload(payload: SealedPayload): void {
  if (payload.algorithm !== "AES-GCM" || !payload.keyId.trim() || payload.iv.length !== 12 || payload.ciphertext.length < 16) {
    throw new Error("An encrypted payload is required");
  }
}