# Phase 1 — Foundation

What the inspection found, and the foundation work to do before any redesign of screens.

## What already works and should be kept

- Login, business setup, staff accounts and roles, departments.
- Products with purchase/selling price, stock, low-stock levels, categories.
- Purchases (buying stock), operating expenses, recurring costs, customers and debts.
- Recipes with ingredients and live cost, buffet sessions, drink batches.
- Payment accounts (cash drawer, MoMo lines, bank), attendance, audit trail, saved daily reports.
- Four languages already wired through the whole app.

## The real problems found

1. **Three separate selling systems.** Ordinary sales, drink sales and buffet plates are stored in two different shapes with three copies of the same "customer owes money" logic. Drink sales cannot be corrected at all once recorded, while the other two can.
2. **A leftover, unused recipe table** sits in the database next to the real one. Nothing uses it, but it will cause wrong numbers the day someone builds on it.
3. **The old Production screen creates stock out of nothing.** Recording "I produced 30" there adds 30 to stock without using any ingredients and without any cost — so profit is overstated. The buffet and drinks screens do it correctly. This is the source of the "ingredients seem to renew themselves" complaint.
4. **Product type (for sale / ingredient / made here) is only a form setting.** Nothing stops an ingredient from being sold or a resale item being used in a recipe.
5. **The dashboard downloads everything and adds it up in the phone/browser.** It also leaves drink and buffet sales out of "top products".
6. **The phone menu does not scroll**, so the bottom items are unreachable on short screens.
7. **34 admin texts are English-only** in the other three languages.

## Phase 1 work (foundation only — no screen redesign yet)

### 1. One sale, one shape (database only)

- Add a `kind` marker (`retail`, `beverage`, `buffet`) and a single line-item table that can point at a product, a serving size, or a buffet dish.
- Build one `record_universal_sale` routine that handles items, payment, split across accounts, credit/debt, department, cost and profit — reusing the existing correct logic from the three current routines.
- Build matching `edit_universal_sale` so every kind of sale (including drinks, which today cannot be edited) can be corrected with a required reason and a full before/after audit entry, including moving money between payment accounts.
- **Nothing is deleted.** Existing rows in the old tables are backfilled into the unified shape so all history, reports and dashboards keep working. Old routines stay in place until Phase 2 switches the screens over.

### 2. Correct the stock/ingredient logic

- Rewrite the old production routine so producing a recipe item consumes its ingredients and records a real cost, exactly like the buffet and drinks paths already do. Producing a non-recipe item keeps working as before.
- Record the ingredient consumption so Phase 3's "where did my oil go?" view can be built on it.
- Enforce product type in the database: ingredients are not sellable, resale items are not producible.

### 3. Remove the dead recipe table

Drop the unused duplicate table (verified empty and unreferenced) so only one recipe model exists.

### 4. Two quick fixes that block everything else

- Make the phone menu scrollable and group it (Sell / Stock / Money / Business / More) so it fits on a phone.
- Fill in the 34 missing texts in Kinyarwanda, French and Kiswahili.

## Not in this phase

Sales screen redesign (Phase 2), Ingredients section and traceability (Phase 3), production screens (Phase 4), dashboard redesign (Phase 5), accounting centre (Phase 6), assets (Phase 7).

## Technical notes

- New: `sale_lines` table + `kind`/`sale_id` linkage on `restaurant_sales`; `record_universal_sale`, `edit_universal_sale`, `record_production_v2` security-definer functions with GRANTs to `authenticated`.
- Backfill migration maps `sale_items` and `buffet_plate_items` / beverage `restaurant_sales` rows into `sale_lines`; no destructive changes, old RPCs untouched.
- `record_production` gains recipe-aware ingredient deduction via the existing `recipe_production_scale` helper; shortfalls clamp at zero and are written to `audit_log` (matching the agreed non-blocking rule).
- Drop `public.product_recipe_items` after confirming zero rows.
- `app-shell.tsx`: wrap the sheet nav in an `overflow-y-auto` region and split `useNav` into groups.
