# Security assessment and remediation plan (read-only review)

This was a read-only review: database settings, access rules, functions, storage rules and server code were inspected, and nothing was changed. "Confirmed" means the rule or code allows the behaviour. Live attack tests were not run, because they would write data.

## 1. Verified controls
- Row-level security is on for all 89 tables. No access rule is "allow everyone" (`true`).
- Organisations are separated by `current_business_id()` on every module table. Restrictive org-type gates and write triggers sit on School, Construction and Church tables. Earlier disposable-account tests confirmed cross-church and cross-org isolation for church tables.
- Journal entries, journal lines and the chart of accounts can only be read, and only by the owner. Users cannot write them directly; only posting functions can.
- Payment accounts, staff records and Construction money tables (expenses, purchases, supplier payments) can only be changed by a manager.
- All 4 storage buckets are private and every file is kept inside a folder for its own organisation. Church logos and backgrounds are only uploaded through server functions that check permission and the real file type.
- The admin (service-role) key appears only in server functions. Each of those checks the caller first: the staff functions check for a manager, the church ones for the right church role. The parent-portal functions instead verify a one-time code or the phone and PIN before any admin action. The key is not in browser code or `.env`. The only secrets are `PARENT_PIN_PEPPER` and the managed AI key.
- Parent login locks after 5 failed tries. Parent PINs are never the raw password (they are combined with a server-side secret).
- The `admin_overview_stats` view runs with the reader's own permissions, so its counts follow normal access rules.

## 2. Confirmed vulnerabilities (by rule or code review)
**C1 - High: any staff member can directly edit or delete sales and other money records.** These tables only check that the record belongs to the user's organisation, not the user's role:
- `sales`, `sale_lines`, `sale_items`, `restaurant_sales`, `expenses`
- `customer_payments`, `customer_debts`, `customers`
- `inventory_purchases` (and items), `stock_adjustments`, `products`, `categories`
- `production_batches` / `production_records`, `day_closings`, `subscriptions` / `subscription_collections`
- `buffet_*`, `batch_adjustments`

A cashier with the public key and their own login can call the database directly and skip the app screens and correction workflow.

**C2 - High: deleting a sale or expense does not reverse its accounting entry.** The `gl_post` triggers only run on insert and update, so a direct delete (see C1) leaves the ledger out of step with the records. There is also no lock that stops editing or deleting posted or day-closed records.

**C3 - High: audit history can be faked.** `write_audit(p_business_id, …)` runs with full privileges and anyone can call it, even without signing in. It writes to whatever organisation is passed in, so audit rows can be planted in any organisation. Separately, the `audit_member_insert` rule lets any member insert made-up audit rows (their own name, but invented content) for their own organisation.

**C4 - Medium: 30 full-privilege functions can be called without signing in**, and 106 by any signed-in user (from the database linter). They include `record_sale`, `record_payment`, `edit_sale`, `record_internal_transfer`, `renew_subscription`, `financial_health`, `has_role`, trigger functions and others. Most stop when there is no organisation (they rely on `current_business_id()`), but each one is a public entry point. Several record and edit functions do not check the staff role.

**C5 - Medium: weak-password protection is off.** Leaked-password checking is disabled for sign-in.

**C6 - Low:**
- Anonymous visitors have table-level read and delete permissions on every table. Access rules block them today, but it is unneeded exposure if a rule is ever loosened.
- Older access rules apply to all roles (`public`) instead of only signed-in users.

## 3. Suspected risks (need a live test to confirm)
- **S1:** staff can read all colleagues' records, including phone numbers. Managers may be able to change another manager's role.
- **S2:** record and edit functions that run with full privileges may not check that every product, customer or account ID passed in belongs to the caller's organisation.
- **S3:** product photos and construction evidence accept any file type and are only checked in the app. Product photos have no size limit.
- **S4:** `activity_log` lets members write directly, so it can also be faked.
- **S5:** the admin role's view-all and update-all rules are broad. Who holds the admin role is not monitored.

## 4. Checks that could not be completed
- **Backups and recovery:** Lovable Cloud does not show the backup schedule, point-in-time recovery or how long backups are kept. No restore test exists.
- **Live API attacks** (changing IDs as a cashier, calling functions as an anonymous visitor): not run, because they would write data. They need approval and disposable accounts.
- **Published deployment:** headers, CORS and rate limiting on the live site were not checked.
- **Auth settings** beyond the linter (email confirmation, session length, multi-factor sign-in): not read.
- **Database-level audit extension:** not installed. Audit coverage is trigger-based and not complete for business tables.

## 5. AI-agent access
No AI agent currently reads business data. A safe design:
- The agent calls server functions under the signed-in user's own session, so access rules still apply.
- It uses read-only views or functions that return totals and summaries, never the admin key or raw tables.
- Each call is logged, and every request stays inside the user's organisation.
- Any write the AI proposes goes through the existing functions and needs human confirmation.

## 6. Remediation plan (prioritised)

| # | Fix | Test to verify |
|---|-----|----------------|
| 1 | C3: stop anonymous and signed-in users from calling `write_audit` (triggers only). Ignore `p_business_id` and use `current_business_id()`. Remove the member insert rule on `audit_log` and `activity_log`. | Anonymous and member calls fail. Normal actions still write audit rows. |
| 2 | C1: split read and write rules on money and stock tables. Direct updates and deletes go to managers only. Cashiers can only insert, through the record functions. | Cashier's direct update or delete of a sale or expense returns 0 rows. The sales screen still works for cashiers. |
| 3 | C2: block deleting posted or day-closed rows (corrections only, through `void_transaction`). Add a delete-reversal guard. | Delete is refused. Trial balance still equals; a void creates the reversal. |
| 4 | C4: stop anonymous visitors from calling every full-privilege function. Make the small pure helpers run with the caller's permissions. Add staff-role checks inside record and edit functions. | Anonymous RPC calls get "permission denied". Linter count for anonymous drops to 0. Role tests per function. |
| 5 | S2: check that every ID passed into the record functions belongs to the caller's organisation. | Passing another organisation's product or customer ID is refused. |
| 6 | C6: remove anonymous table permissions. Move `public`-role rules to signed-in users only. | Anonymous REST reads return permission denied. App regression passes. |
| 7 | C5: turn on leaked-password protection. | A weak known password is rejected. |
| 8 | S3: add allowed file types and size limits to the product-photos and construction-evidence buckets. | Fake or oversized files are refused. |
| 9 | S1 / S5: limit staff reads of colleagues' phone numbers to managers. Review who holds admin. | Cashier cannot read colleagues' phones. |
| 10 | Backups: confirm the backup and point-in-time recovery plan with Lovable support, do a documented restore drill, and add a periodic export of the ledger. | Restore drill record. |

Regression after each step: Business sale/expense/purchase flows, School fees and payroll, Construction purchases and payments, Church services and projection, and trial balance. Every test uses disposable test accounts that are deleted afterwards.

## Technical notes
- C1 affected rules are `ALL` rules with `business_id = current_business_id()` only. `current_business_id()` also returns the organisation for active staff, which is why cashiers pass.
- `gl_post_sales` / `gl_post_expenses` are `AFTER INSERT OR UPDATE` only.
- `write_audit` is `SECURITY DEFINER`, and `anon` has `EXECUTE` on it.
