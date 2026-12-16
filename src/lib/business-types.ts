export const BUSINESS_TYPES = [
  "retail_shop",
  "restaurant",
  "bakery",
  "canteen",
  "pharmacy",
  "grocery",
  "hardware",
  "salon",
  "school",
  "construction",
  "other",
] as const;
export type BusinessType = (typeof BUSINESS_TYPES)[number];

export const STAFF_ROLES = [
  "owner",
  "manager",
  "cashier",
  "bakery_staff",
  "kitchen_staff",
  "canteen_staff",
  "general_staff",
] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

export const PAYMENT_METHODS = ["cash", "mtn_momo", "airtel_money", "bank", "credit"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

/** Non-credit payment methods usable on a cash-style sale. */
export const DIRECT_PAYMENT_METHODS = ["cash", "mtn_momo", "airtel_money", "bank"] as const;

export const MANAGER_ROLES: StaffRole[] = ["owner", "manager"];

export function isManagerRole(role: StaffRole | null | undefined) {
  return !!role && MANAGER_ROLES.includes(role);
}

/** Business types that actually make things (production, waste, internal transfers). */
export const PRODUCTION_TYPES: BusinessType[] = ["restaurant", "bakery", "canteen"];

export function hasProductionModule(types: readonly string[] | null | undefined) {
  if (!types || types.length === 0) return false;
  return types.some((tp) => PRODUCTION_TYPES.includes(tp as BusinessType));
}

/** Buffet and drink batches only make sense for restaurants and canteens, not a bakery-only shop. */
export const SERVICE_TYPES: BusinessType[] = ["restaurant", "canteen"];

export function hasServiceModule(types: readonly string[] | null | undefined) {
  if (!types || types.length === 0) return false;
  return types.some((tp) => SERVICE_TYPES.includes(tp as BusinessType));
}


/** Production wording differs per department kind. */
export function productionUnitKey(kind: BusinessType | null | undefined) {
  switch (kind) {
    case "restaurant":
      return "meals";
    case "bakery":
      return "bread";
    case "canteen":
      return "drinks";
    default:
      return "items";
  }
}

export function phoneToEmail(phone: string) {
  return `${phone.replace(/\D/g, "")}@elshadai.local`;
}
