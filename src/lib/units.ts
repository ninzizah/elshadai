/** Units a recipe ingredient can be entered in. */
export const RECIPE_UNITS = [
  "kg",
  "g",
  "liter",
  "ml",
  "piece",
  "bottle",
  "carton",
  "pack",
  "bag",
] as const;
export type RecipeUnit = (typeof RECIPE_UNITS)[number];

type Family = "mass" | "volume" | "count";

/** unit -> [family, size in the family's base unit (g / ml / 1 item)] */
const UNITS: Record<string, [Family, number]> = {
  kg: ["mass", 1000],
  g: ["mass", 1],
  liter: ["volume", 1000],
  l: ["volume", 1000],
  litre: ["volume", 1000],
  ml: ["volume", 1],
  piece: ["count", 1],
  pcs: ["count", 1],
  bottle: ["count", 1],
  carton: ["count", 1],
  pack: ["count", 1],
  bag: ["count", 1],
};

function normalize(unit: string | null | undefined) {
  return (unit ?? "").trim().toLowerCase();
}

/**
 * How many `to` units one `from` unit is worth.
 * Returns null when the two units can't be compared (e.g. kg -> ml, or bag -> piece).
 */
export function conversionFactor(from: string | null | undefined, to: string | null | undefined): number | null {
  const a = normalize(from);
  const b = normalize(to);
  if (!a || !b) return null;
  if (a === b) return 1;
  const ua = UNITS[a];
  const ub = UNITS[b];
  if (!ua || !ub) return null;
  if (ua[0] !== ub[0]) return null;
  // Different "count" units (bag vs piece) are not interchangeable.
  if (ua[0] === "count") return null;
  return ua[1] / ub[1];
}

/** Units that can be entered for an ingredient stocked in `stockUnit`. */
export function compatibleUnits(stockUnit: string | null | undefined): string[] {
  const base = normalize(stockUnit);
  const list = RECIPE_UNITS.filter((u) => conversionFactor(u, base) !== null) as string[];
  if (base && !list.includes(base)) list.unshift(base);
  return list;
}

/**
 * Cost of `quantity` of `unit` for an item stocked in `stockUnit` at `unitCost` per stock unit.
 * Returns null when the units can't be converted.
 */
export function ingredientCost(
  quantity: number,
  unit: string,
  stockUnit: string,
  unitCost: number,
): number | null {
  const factor = conversionFactor(unit, stockUnit);
  if (factor === null) return null;
  return quantity * factor * unitCost;
}