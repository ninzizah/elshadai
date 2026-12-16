/** Same normalisation as the server: digits only, Rwandan 07… → 2507… */
export function normalizePhone(raw: string): string {
  let d = raw.replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (d.length === 10 && d.startsWith("07")) d = "250" + d.slice(1);
  return d;
}
