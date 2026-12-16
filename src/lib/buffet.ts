import { RECIPE_UNITS } from "@/lib/units";

/**
 * Units a buffet dish can be PRODUCED in. Countable dishes use pieces / slices / bowls.
 * "plate" is deliberately excluded: a plate is a customer sale, never a production unit.
 */
export const BUFFET_UNITS = [...RECIPE_UNITS, "bowl", "slice"] as const;
export type BuffetUnit = (typeof BUFFET_UNITS)[number];

/** Units that only make sense for a dish costed by hand (they cannot be converted to stock units). */
export const MANUAL_ONLY_UNITS = ["bowl", "slice"];

export const BUFFET_STATUSES = ["draft", "open", "closing", "closed"] as const;
export type BuffetStatus = (typeof BUFFET_STATUSES)[number];

export const BUFFET_SHIFTS = ["breakfast", "lunch", "dinner"] as const;

/** Waste reasons. `staff_meal` and `complimentary` are tracked separately from real waste. */
export const BUFFET_WASTE_REASONS = [
  "spoilage",
  "burnt",
  "spillage",
  "preparation_loss",
  "other_waste",
  "staff_meal",
  "complimentary",
] as const;
export type BuffetWasteReason = (typeof BUFFET_WASTE_REASONS)[number];

export const NON_WASTE_REASONS: string[] = ["staff_meal", "complimentary"];

export type BuffetItem = {
  id: string;
  session_id: string;
  item_name: string;
  unit: string;
  produced_quantity: number;
  leftover_quantity: number;
  wasted_quantity: number;
  staff_meal_quantity: number;
  complimentary_quantity: number;
  unit_cost: number;
  production_cost: number;
  countable: boolean;
  recipe_id: string | null;
  product_id: string | null;
};

/** Quantity of a dish that was actually eaten by paying customers. */
export function consumedQuantity(item: BuffetItem) {
  return Math.max(
    0,
    item.produced_quantity -
      item.leftover_quantity -
      item.wasted_quantity -
      item.staff_meal_quantity -
      item.complimentary_quantity,
  );
}

/** Live reconciliation preview — the server recomputes and freezes these on close. */
export function reconciliationTotals(items: BuffetItem[], revenue: number, expenses: number) {
  const production = items.reduce((s, i) => s + Number(i.production_cost), 0);
  const remaining = items.reduce((s, i) => s + i.leftover_quantity * i.unit_cost, 0);
  const waste = items.reduce((s, i) => s + i.wasted_quantity * i.unit_cost, 0);
  const staffMeals = items.reduce((s, i) => s + i.staff_meal_quantity * i.unit_cost, 0);
  const complimentary = items.reduce((s, i) => s + i.complimentary_quantity * i.unit_cost, 0);
  const consumed = Math.max(0, production - remaining);
  const gross = revenue - consumed;
  return {
    production,
    remaining,
    waste,
    staffMeals,
    complimentary,
    consumed,
    gross,
    net: gross - Math.max(0, expenses),
    wastePct: production > 0 ? (waste / production) * 100 : 0,
  };
}
