import { createHmac } from "crypto";

export function normalizePhone(raw: string): string {
  let d = raw.replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  // Local Rwandan numbers (07…) → 2507…
  if (d.length === 10 && d.startsWith("07")) d = "250" + d.slice(1);
  return d;
}

export function parentEmail(phone: string) {
  return `parent-${phone}@parents.elshadai.local`;
}

/** The auth password is derived server-side, so a 6-digit PIN is never the raw credential. */
export function parentPassword(phone: string, pin: string) {
  const pepper = process.env["PARENT_PIN_PEPPER"];
  if (!pepper) throw new Error("Server not configured");
  return createHmac("sha256", pepper).update(`${phone}:${pin}`).digest("base64url");
}
