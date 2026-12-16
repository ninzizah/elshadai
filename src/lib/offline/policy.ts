/** A local usability boundary, never a substitute for backend authorization. */
export const OFFLINE_ACCESS_MS = 24 * 60 * 60 * 1000;

export interface OfflineAccessContext {
  onlineValidatedAt: number;
  now: number;
  personalDevice: boolean;
  deviceUnlocked: boolean;
}

export function permitsOfflineAccess(context: OfflineAccessContext): boolean {
  if (!context.personalDevice || !context.deviceUnlocked) return false;
  if (!Number.isFinite(context.now) || !Number.isFinite(context.onlineValidatedAt)) return false;
  const elapsed = context.now - context.onlineValidatedAt;
  return elapsed >= 0 && elapsed < OFFLINE_ACCESS_MS;
}