import { describe, expect, it } from "vitest";
import { permitsOfflineAccess } from "./policy";

const context = { onlineValidatedAt: 1000, now: 1000, personalDevice: true, deviceUnlocked: true };

describe("approved offline pilot policy", () => {
  it("expires at exactly 24 hours after online validation", () => {
    expect(permitsOfflineAccess({ ...context, now: 1000 + 24 * 60 * 60 * 1000 - 1 })).toBe(true);
    expect(permitsOfflineAccess({ ...context, now: 1000 + 24 * 60 * 60 * 1000 })).toBe(false);
  });
  it("restricts the pilot to personal devices", () => {
    expect(permitsOfflineAccess({ ...context, personalDevice: false })).toBe(false);
    expect(permitsOfflineAccess(context)).toBe(true);
  });
  it("requires separate device unlock", () => {
    expect(permitsOfflineAccess({ ...context, deviceUnlocked: false })).toBe(false);
  });
  it("refuses invalid or backward local time", () => {
    expect(permitsOfflineAccess({ ...context, now: 999 })).toBe(false);
    expect(permitsOfflineAccess({ ...context, onlineValidatedAt: NaN })).toBe(false);
  });
});