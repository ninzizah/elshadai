import { conversionFactor, ingredientCost } from "@/lib/units";

/** Units a beverage batch / serving can be measured in. */
export const VOLUME_UNITS = ["ml", "liter"] as const;
export type VolumeUnit = (typeof VOLUME_UNITS)[number];

const ML: Record<string, number> = {
  ml: 1,
  cl: 10,
  dl: 100,
  l: 1000,
  liter: 1000,
  litre: 1000,
  liters: 1000,
  litres: 1000,
};

export function toMl(qty: number, unit: string | null | undefined) {
  const f = ML[(unit ?? "ml").trim().toLowerCase()] ?? 1;
  return (Number(qty) || 0) * f;
}

export function fromMl(ml: number, unit: string | null | undefined) {
  const f = ML[(unit ?? "ml").trim().toLowerCase()] ?? 1;
  return (Number(ml) || 0) / f;
}

/** Human volume: under a litre in ml, otherwise in litres. */
export function formatVolume(ml: number) {
  const v = Number(ml) || 0;
  if (Math.abs(v) < 1000) return `${Math.round(v).toLocaleString()} ml`;
  return `${(v / 1000).toLocaleString(undefined, { maximumFractionDigits: 2 })} L`;
}

export type CostProduct = { id: string; unit: string; buying_price: number };
export type CostIngredient = { product_id: string; quantity: number; unit: string | null };

/**
 * What one recipe yield costs at today's buying prices.
 * `unknown` counts ingredients whose unit can't be converted to their stock unit.
 */
export function recipeBatchCost(
  ingredients: CostIngredient[],
  productById: Map<string, CostProduct>,
  scale = 1,
) {
  let total = 0;
  let unknown = 0;
  for (const row of ingredients) {
    const p = productById.get(row.product_id);
    if (!p) {
      unknown++;
      continue;
    }
    const c = ingredientCost(row.quantity * scale, row.unit || p.unit, p.unit, p.buying_price);
    if (c === null) unknown++;
    else total += c;
  }
  return { total, unknown };
}

/** Stock quantities (in each product's own unit) a batch consumes. */
export function batchDeductions(
  ingredients: CostIngredient[],
  productById: Map<string, CostProduct>,
  scale = 1,
) {
  const out: { product_id: string; quantity: number }[] = [];
  for (const row of ingredients) {
    const p = productById.get(row.product_id);
    if (!p) continue;
    const f = conversionFactor(row.unit || p.unit, p.unit);
    if (f === null) continue;
    out.push({ product_id: p.id, quantity: row.quantity * scale * f });
  }
  return out;
}

/** How many recipe yields a produced quantity represents. */
export function batchScale(
  produced: number,
  producedUnit: string,
  yieldQty: number,
  yieldUnit: string,
) {
  if (!yieldQty) return 0;
  const f = conversionFactor(producedUnit, yieldUnit);
  if (f === null) return 0;
  return (produced * f) / yieldQty;
}

export const ADJUSTMENT_REASONS = [
  "spillage",
  "spoilage",
  "staff_consumption",
  "incorrect_preparation",
  "other_waste",
  "manual",
] as const;
export type AdjustmentReason = (typeof ADJUSTMENT_REASONS)[number];