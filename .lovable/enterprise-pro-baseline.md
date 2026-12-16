# Enterprise PRO — Phase 1 baseline and hold points

## Work performed
Read-only source/catalog inspection after plan approval. No production code, data, policies, storage, credentials or deployment settings changed. No sensitive export performed.

## Verified evidence
- Live public schema: 90 tables, all RLS-enabled, 294 policies, 140 public functions and 140 non-internal triggers. Private schema has 22 additional functions.
- Catalog constraints: 225 foreign keys, 55 checks, 20 unique constraints. These counts do not prove relationship correctness or include primary-key constraints in the unique count.
- Catalog privilege checks returned no public function executable by anon and no public table with anon SELECT/INSERT/UPDATE/DELETE. No SECURITY DEFINER function in public/private lacked a configured search path. These structural checks do not prove runtime authorization.
- Source inventory: 52 content route files, excluding layouts; 69 older SQL migration files plus 8 Drizzle SQL files, 77 total. File counts are not URL counts or proof of applied migration parity.
- Health snapshot: database and connection pool up, memory 54%, data disk 16%, connections 5/60, no recent resource exhaustion alerts. Cumulative rollback count is not an error rate. Health is not backup evidence.
- Organization/module path registry exists, but no general enabled-module/capability control was found in the inspected source/migrations. UI eligibility must not be mistaken for backend permissions.

## Main dependency map
| Domain | Source boundary | Existing data and recording/report boundaries |
|---|---|---|
| Business | sales/inventory/purchases/production/buffet routes; org-types registry | products, sales/lines, purchases, production, buffet; existing recording/correction functions; comprehensive ID-path mapping still needed |
| School | students, school-purchases, payroll, school-parents, bank-reconciliation | student fees/payments; school supplier purchases/payments; payroll; parent-linked RPCs; bank reconciliation |
| Construction | construction detail and suppliers routes | projects/stages, materials/use, purchases/payments, attendance/expenses/evidence; record_construction_* and construction_project_report |
| Church | services, worship, appearance and projector routes | services, songs/setlists/live state, church roles/branding/presentation; church_set_role, readiness and validated server uploads |
| Finance | finance, expenses, assets and shared hooks | gl_* reports/posting, source-record corrections/reversals, money accounts, audit/activity |
| Appearance | useChurchTheme, church-appearance, styles.css | church_branding, user_preferences; projector settings kept separate |

Source evidence is described in the approved plan. Both migration histories require comparison against the live catalog/applied ledgers; neither may be replayed wholesale on production.

## Recovery gate — unresolved, not assumed passed
Platform documentation describes one daily database snapshot, approximately 14 days retention and same-project restoration; snapshots exclude storage files. This is documented capability, not evidence of this project's newest backup or successful recovery. No tool can read the actual backup inventory.

The user was asked for the newest UTC snapshot timestamp and selected environment from More → Database → Manage → Backups; the question was skipped. Do not assume a timestamp, retention coverage or that a restore has been tested. Do not click Restore: it reverts schema/data in place and loses later writes.

An isolated restore/live-schema parity rehearsal requires separately authorized export and a separate company-controlled destination. No destination was created and no data exported. The original instructions prohibit sensitive exports/production changes at this stage. Storage download/verification, auth settings and secret continuity also need separate authorized handling.

## Release status
- PASS: enumerated catalog/grant/search-path and source inventory checks above, within stated limits.
- NOT TESTED: authenticated attack paths, all financial reconciliation relationships, full migration drift comparison, browser regressions, backup inventory and isolated restore.
- BLOCKED: Phase 1 completion pending backup evidence and approved isolated comparison/recovery verification.
- NOT STARTED: database-dependent foundation/appearance changes, cooperative workflows and payment activation.

No new production functionality is claimed. Continue only after the Phase 1 recovery gate is satisfied; payment activation additionally requires the chosen RWF threshold and accounting/compliance review specified in the approved plan.