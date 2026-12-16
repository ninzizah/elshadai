export type CurrencyCode = "RWF" | "BIF";

export function formatCurrency(value: number | null | undefined, currency: CurrencyCode | string = "RWF") {
  const n = Number(value ?? 0);
  try {
    return new Intl.NumberFormat("en", {
      style: "currency",
      currency,
      maximumFractionDigits: 0,
    }).format(n);
  } catch {
    return `${n.toLocaleString()} ${currency}`;
  }
}

export function formatNumber(value: number | null | undefined, digits = 0) {
  return Number(value ?? 0).toLocaleString(undefined, {
    maximumFractionDigits: digits,
  });
}

export function marginPct(profit: number, revenue: number) {
  if (!revenue) return 0;
  return (profit / revenue) * 100;
}