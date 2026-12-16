# Enterprise PRO — Real Cooperative Management System

## 1. Audit findings (verified this session)

**Existing cooperative implementation**
- Signup picker, navigation, route guard and `/cooperative` dashboard exist and work (verified earlier with a live signup test).
- The dashboard shows **fabricated figures** (48 members, 2 400 000 RWF share capital, etc.) behind a "demo" banner. The brief forbids this — they will be removed.
- Cooperative navigation currently inherits the shared menu, which includes **Staff** and **Attendance**. The brief says remove Staff from Cooperative only.

**Database**
- Zero cooperative tables exist. No member, share, delivery, governance or meeting data structures.
- Both enums (`org_type`, `business_type`) already include `cooperative`.
- The organisation-isolation mechanism is confirmed in place: `private.tg_require_org_type` write triggers + `private.org_type_of` gate every existing module table. Every new cooperative table will get the same gate so a cooperative's records can never be written under another org type, and one cooperative can never read another's rows (business-scoped RLS via `current_business_id()`).

**Reusable infrastructure (no duplication will be built)**
- `audit_log` (actor, entity, before/after snapshots) and `activity_log` (trigger-written only) — the Phase 1 activity trail builds on these.
- `payment_accounts` (cash / MTN MoMo / Airtel / bank with bank metadata) — reused for cooperative money accounts.
- `assets` (full asset register with depreciation) — reused for Stock & Assets later.
- `gl_*` accounting functions (balanced journal postings, trial balance, cash flow) — reused for cooperative finance; share capital, member payables and revenue will get distinct ledger accounts so money received is never blindly treated as income.
- Role helpers: `has_role`, `is_manager`, `current_org_type`.

**Backup and recovery gate — still open**
- Database is healthy (28.4 MB, no exhaustion alerts), but I still have **no evidence of a verified backup or restore**. I cannot see Lovable's backup schedule from inside the project.
- **Gate resolution required before any migration:** open Cloud → Advanced settings → Export data → Start export, and confirm the export completes. That export is the rollback point for everything below. Alternatively you may explicitly waive the gate and accept the risk.

## 2. Phase 1 — Real member management (this plan's build scope)

**New tables** (all business-scoped, RLS + grants + org-type gate, audited):
- `coop_members` — member number (unique per cooperative, auto-assigned), full name, phone, national ID (optional), address, membership date, status (active / inactive / suspended), cooperative role label, notes. Inactivation preserves all history; members are never hard-deleted once they have activity.
- `coop_member_documents` — notes/attachments metadata linked to a member (file storage comes with a later phase).
- Member activity is written to the existing audit/activity trail **from day one**, so 2026 events are retrievable in 2029.

**Rules**
- Registration, search, filter, profile view, edit (manager/owner only), deactivate/reactivate with reason.
- Member numbers are never reused.
- All writes through SECURITY DEFINER functions with role checks; direct table writes blocked, matching the platform's posted-record pattern.

**UI**
- `/cooperative/members` — list with search/filter/status badges; `/cooperative/members/$id` — profile with activity history; registration and edit forms; four languages; mobile-first.
- Dashboard: demo figures removed; real counts (total members, active, new this month) from the database; tiles labelled "Available now" only when the screen works.

**Navigation cleanup (same phase)**
- Staff and Attendance removed from the Cooperative menu only; other org types unchanged.

## 3. Proposed accounting rules (for approval before Phase 2)

- Membership fees → revenue account. Share capital purchases → equity/liability account ("Share capital"), never revenue. Regular/special contributions → member savings liability (clearly separated from income). Member payables (e.g. produce delivered, not yet paid) → liability until settled.
- Every money movement posts a balanced journal entry via the existing `gl_*` engine and appears in audit.
- Corrections reverse the original entry and post a new one; originals are never overwritten.
- Approval threshold (RWF, configurable per cooperative): payments above it need a second authorized person; self-approval blocked. Threshold stored per organization, enforced server-side.
- No savings/deposit-taking/lending features beyond member contribution records — flagged for compliance review before any such work.

## 4. Security and permission design

- Roles reuse the existing owner/manager/staff model; cooperative-specific labels (accountant, field officer, committee member, auditor) map onto permission checks without a parallel role system.
- Every new table: `GRANT` + RLS enabled + business-scoped policies + org-type gate trigger, in one migration.
- Cross-cooperative isolation and cross-org-type isolation tested with disposable accounts each phase.

## 5. Automatic historical reports architecture (built in Phase 5, trail from Phase 1)

- Permanent activity records: existing `activity_log`/`audit_log` pattern extended with cooperative event kinds (member, contribution, delivery, payment, governance).
- Daily reports: a dated snapshot row per cooperative per day, generated by an idempotent SECURITY DEFINER function (safe to re-run, no duplicates), with report version + source references. Scheduling uses the platform's available cron mechanism; backfill supported. Corrections create a new report version, never overwrite.
- Calendar-based viewer with daily/weekly/monthly/annual retrieval and authorized PDF/Excel export.

## 6. Phase sequence and gates

1. **Phase 1 (this plan):** backup gate resolved → members + audit trail + nav cleanup + real dashboard counts. Verified: persistence, permissions, isolation, four languages, regression on other org types.
2. **Phase 2:** shares & contributions with the accounting rules above.
3. **Phase 3:** agriculture/dairy deliveries + production/services.
4. **Phase 4:** cooperative finance, member payments (with RWF approval threshold), stock & assets.
5. **Phase 5:** governance & meetings, automatic daily reports, historical viewer, analytics.

Each phase ends with live verification (real records written and read back, unauthorized access attempts refused) — not just a passing build.

## 7. What I need from you

1. Resolve the backup gate: run the data export in Cloud settings (or tell me to proceed without it).
2. Approve the accounting rules in section 3 (especially: share capital and contributions are **not** income).
3. Confirm the default approval threshold for Phase 4 (e.g. 500 000 RWF) — can be changed later.
