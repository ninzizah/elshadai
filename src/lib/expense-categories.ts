import i18n from "@/lib/i18n";

/** Canonical operating-expense categories. Stored in expenses.category_name. */
export const DEFAULT_EXPENSE_CATEGORIES = [
  "rent",
  "salary",
  "electricity",
  "water",
  "internet",
  "fuel",
  "transport",
  "repairs",
  "cleaning",
  "marketing",
  "taxes",
  "officeSupplies",
  "security",
  "packaging",
  "maintenance",
  "other",
] as const;

/** Legacy enum values that used to be stored on expenses.category. */
const LEGACY_ALIASES: Record<string, string> = { salaries: "salary" };

export function expenseCategoryLabel(raw: string | null | undefined): string {
  if (!raw) return i18n.t("expenses.categories.other");
  const key = LEGACY_ALIASES[raw] ?? raw;
  const path = `expenses.categories.${key}`;
  return i18n.exists(path) ? i18n.t(path) : raw;
}

export const PAYMENT_METHODS = ["cash", "mobileMoney", "bank", "credit"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
