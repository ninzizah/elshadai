# Phase 2 — Sales screen redesign

Switch the main `/sales` page from the old split cash/credit carts (calling `record_sale` / `record_credit_sale` / `edit_sale`) to the unified Phase 1 routines `record_universal_sale` and `edit_universal_sale`. One basket can now mix retail products, drink servings and buffet plates in a single sale.

## What changes

### 1. One basket, three line kinds
The page drops the Cash / Credit tabs. A single basket holds any mix of:
- **Product** — pick from sellable products (resale + produced, not ingredients), qty, optional price override. Stock is checked client-side; server enforces too.
- **Drink** — serving-size buttons (reuses the `serving_sizes` + `production_batches` data already queried by `/beverage-sales`), tap to add a count. Shows remaining volume per recipe.
- **Buffet** — pick an open buffet session, tick the foods taken, enter the amount paid; added as one basket line carrying `session_id`, `amount` and `selections`.

Each basket line carries enough to build its `p_lines` entry for `record_universal_sale`:
- `{ kind: "product", product_id, quantity, unit_price? }`
- `{ kind: "serving_size", serving_size_id, quantity }`
- `{ kind: "buffet", session_id, amount, selections: [{ session_item_id, quantity }] }`

### 2. Single payment section (replaces the two tabs)
One row of controls applies to the whole basket:
- Payment method (cash / mtn_momo / airtel_money / bank / credit)
- Exact account (filtered to the method; disabled on credit)
- Customer + due date (required when method = credit)
- Department (only when the signed-in user has no fixed department)
- Note
- Manager override toggle + reason (sells beyond remaining stock/ volume; server checks `is_manager()`)

### 3. Record → `record_universal_sale`
One RPC call with the full `p_lines` array. Atomic — every line is saved or none. On success, basket clears and queries invalidate. Errors surface the server message (e.g. "Not enough X in stock", "X is a raw ingredient").

### 4. Today's sales list → unified, with payment correction
The right-hand list reads from `sales` joined to `sale_lines` (the unified line table from Phase 1) so it shows product, drink and buffet lines together, with the basket total, profit and payment method. The old "Edit items" dialog (which changed quantities/prices via `edit_sale`) is replaced by a **Correct payment** dialog that calls `edit_universal_sale` — it changes payment method, account, customer and note, with a mandatory reason and a before/after audit entry. Line items are not editable here (the unified routine only corrects payment). Credit sales cannot be switched to non-credit and vice-versa.

### 5. Translations
Add the new keys (basket line kinds, "correct payment", unified labels) to all four locale files. Reuse existing `beverageSales.*`, `buffetSales.*` and `sales.*` keys where they already fit.

## What stays
- `/beverage-sales` and `/buffet-sales` specialist tills are untouched — they remain fast single-purpose cashier screens using their own RPCs.
- Old RPCs (`record_sale`, `record_credit_sale`, `edit_sale`) stay in the database; nothing calls them from the UI after this phase.
- No database migration — all schema and functions already exist from Phase 1.

## Files
- `src/routes/_authenticated/sales.tsx` — full rewrite of the page (single basket + unified record + correct-payment dialog).
- `src/locales/{en,fr,rw,sw}.json` — new keys for the unified sale UI.

## Out of scope
Ingredients traceability (Phase 3), production screens (Phase 4), dashboard redesign (Phase 5), financial centre (Phase 6), assets (Phase 7). Folding the specialist tills into the unified page is a later decision.
