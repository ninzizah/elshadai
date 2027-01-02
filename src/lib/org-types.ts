/**
 * Organisation types and the modules each one gets.
 * The type is chosen at signup and drives navigation, home screen, guards and wording.
 * To add a new type (e.g. church): add it to the database enum, then add one entry here.
 */
export const ORG_TYPES = ["business", "school", "construction", "church", "cooperative"] as const;
export type OrgType = (typeof ORG_TYPES)[number];

/** Screens shared by every organisation (money, people, records). */
const SHARED = [
  "/expenses",
  "/reports",
  "/finance",
  "/assets",
  "/staff",
  "/attendance",
  "/history",
  "/audit",
  "/settings",
];

export type OrgConfig = {
  home: string;
  /** Every screen this organisation may open. Anything else is redirected home. */
  modules: string[];
  /** Order of sidebar groups. */
  navGroups: string[];
};

export const ORG_CONFIG: Record<OrgType, OrgConfig> = {
  business: {
    home: "/dashboard",
    modules: [
      "/dashboard",
      "/sales",
      "/inventory",
      "/purchases",
      "/production",
      "/ingredients",
      "/recipes",
      "/beverages",
      "/buffet",
      "/beverage-sales",
      "/buffet-sales",
      "/customers",
      "/bakery",
      ...SHARED,
    ],
    navGroups: ["bakery", "sell", "stock", "money", "business", "more"],
  },
  school: {
    home: "/school",
    modules: [
      "/school",
      "/students",
      "/school-purchases",
      "/school-budget",
      "/payroll",
      "/school-parents",
      "/bank-reconciliation",
      ...SHARED,
    ],
    navGroups: ["school", "money", "business", "more"],
  },
  construction: {
    home: "/construction",
    modules: ["/construction", "/construction-suppliers", ...SHARED],
    navGroups: ["construction", "money", "business", "more"],
  },
  church: {
    home: "/church",
    modules: [
      "/church",
      "/church-services",
      "/church-worship",
      "/church-appearance",
      "/church-people",
      "/church-activities",
      ...SHARED,
    ],
    navGroups: ["church", "money", "business", "more"],
  },
  cooperative: {
    home: "/cooperative",
    // No /staff or /attendance: cooperatives manage members, not employees.
    modules: [
      "/cooperative",
      "/cooperative/members",
      "/cooperative/shares",
      "/cooperative/agri",
      "/cooperative/production",
      "/cooperative/governance",
      "/cooperative/payments",
      "/expenses",
      "/reports",
      "/finance",
      "/assets",
      "/history",
      "/audit",
      "/settings",
    ],
    navGroups: ["cooperative", "money", "business", "more"],
  },
};

export function orgTypeOf(business: { org_type?: string | null } | null | undefined): OrgType {
  const v = business?.org_type;
  return (ORG_TYPES as readonly string[]).includes(v ?? "") ? (v as OrgType) : "business";
}

export function orgAllows(org: OrgType, path: string) {
  return ORG_CONFIG[org].modules.some((m) => path === m || path.startsWith(m + "/"));
}
