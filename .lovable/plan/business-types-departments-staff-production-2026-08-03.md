# Business Types, Departments, Staff & Production

Turn Elshadai Manager into a multi-department business system: one business, one login tree, one shared inventory, one combined dashboard — with each department (Restaurant, Bakery, Canteen, ...) able to operate and be measured separately.

Delivered in 4 phases so nothing existing breaks.

## Phase 1 — Business types & departments (foundation)

- Business setup gains a multi-select "What type of business do you operate?" (Retail Shop, Restaurant, Bakery, Canteen, Pharmacy, Grocery, Hardware, Salon, Other). Existing businesses keep working and can set this later in Settings.
- Each selected type auto-creates a matching department. Owner can add, rename or deactivate departments in Settings.
- Products stay in ONE shared inventory. A product may optionally be tagged with a "home" department, but stock is global — bakery production and canteen sales move the same number.
- Every sale, expense, purchase and production record gains an optional department so reports can be sliced per department while old records still show under "Unassigned".

## Phase 2 — Staff accounts, roles & permissions

- Owner creates staff: full name, phone, password, department, role (Owner, Manager, Cashier, Bakery Staff, Kitchen Staff, Canteen Staff).
- Staff sign in with their own phone + password from any device; every action they take is stamped with their account.
- Role permissions decide what shows: staff see their department's sales/production; managers see all departments; only the owner sees financial settings, staff management and full reports.
- Staff can create and edit sales but never delete them.

## Phase 3 — Sales upgrade, editing & audit trail

- Sale form adds Department, Staff (auto from login) and Payment method: Cash, MTN MoMo, Airtel Money, Bank, Credit. Choosing Credit keeps today's customer + amount + optional due date flow.
- Editing a sale opens a required dialog: "Why are you editing this sale?" — saving is blocked without a reason.
- A permanent audit log records who / when / what changed (before and after values) / why, for sale edits, price changes, stock updates, expense changes and customer balance changes. Owner sees it in a searchable Audit page and as "Recent changes" on the dashboard.

## Phase 4 — Production, internal transfers & day close

- Production module per department: record items produced, then track sold, remaining, wasted and given away. Wording adapts per department (meals / bread / drinks & snacks).
- Production adds straight into the shared inventory. An internal transfer (e.g. Bakery -> Canteen) moves responsibility without creating a customer sale, and keeps its own history.
- End-of-day reconciliation per department: produced vs sold vs waste vs free vs remaining stock, with differences highlighted for review.
- Dashboard becomes one owner view: business summary plus a card per department, today's sales & profit, inventory purchased, operating expenses, cash vs mobile money received, outstanding debt, inventory value, staff activity, production & waste summary, recent changes, low stock alerts and quick actions.

## Technical notes

- New tables: `business_types` (on businesses as an array), `departments`, `staff_profiles`, `production_records`, `internal_transfers`, `day_closings`, `audit_log`; `payment_method` enum; nullable `department_id` + `staff_id` columns added to `sales`, `expenses`, `inventory_purchases`, `stock_adjustments`. All existing columns, RPCs and reports stay intact.
- Staff auth reuses the existing phone -> synthetic-email Supabase login; staff rows link to the business via `business_id`, and RLS moves from "owner only" to "any member of this business", with role checks through a security-definer helper (no recursive policies).
- Departments are data, not code: adding Pharmacy or Butchery later is a row, not a release.
- All new strings shipped in English, Français, Kinyarwanda and Kiswahili.
