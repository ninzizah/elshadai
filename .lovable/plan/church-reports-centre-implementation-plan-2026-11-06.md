# Church Reports Centre — Implementation Plan

## Existing architecture (verified)

- Church modules exist: People & Records (`church_people`, `church_members`, `church_baptisms`, `church_visitors`), Services & Attendance (`church_services`), Worship, Appearance/branding. All writes go through audited `church_*` RPCs; roles live in `church_user_roles` (pastor, secretary, choir leader, preacher, projection operator).
- `/reports` is currently the shop report page (sales, inventory, expenses) and is shared with churches via `SHARED` modules — it has no org-type gating. This is why churches see shop metrics today.
- **No Fellowship/Meeting or Events module exists.** The brief permits a minimal record structure where the data source is missing.
- **No scheduled-job capability exists**: `pg_cron` and `pg_net` are not installed on this backend, and server functions only run when a user calls them. A fully automatic daily scheduler is not possible on this platform. Honest alternative below.
- No per-church timezone setting exists; default will be Africa/Kigali.

## What will be built

### 1. Church Reports Centre at `/reports` (church orgs only)
- `reports.tsx` branches on org type: churches get the new Reports Centre; business/school/construction keep the existing page byte-for-byte.
- Overview dashboard, category tabs (Membership, Newcomers & Visitors, Baptisms, Services & Attendance, Fellowships & Meetings, Events & Activities), daily/monthly/yearly/custom date filters, archive list with search, last-generated timestamp, and saved/pending/failed status labels.
- No shop metrics anywhere in the church view.

### 2. Report data (read-only, from existing records)
- One SECURITY DEFINER RPC `church_report(period_from, period_to)` returning per-category totals and trends computed from `church_members`, `church_visitors`, `church_baptisms`, `church_services`, and the new activities table. Pastor and secretary only; no private notes in any report or export.
- Membership trends grouped by month; visitor-to-member conversion counts; baptism links to members; attendance totals/averages per service type.

### 3. New minimal module: Fellowships, Meetings & Events
- One additive table `church_activities` (kind: fellowship | meeting | event; date, title, attendance, notes) with the same org-type gate, RLS (pastor/secretary read/write, audited), and RPC writes as other church tables. No invented history — empty until users record activities.
- A simple screen under People & Records navigation to record these, since reports need the data source.

### 4. Report archiving with honest generation
- `church_report_snapshots` table: one row per church per calendar date (unique constraint), storing category totals as JSON, generation timestamp, status (saved / no_activity / failed), and error text.
- **Generation mechanism (no scheduler available):** an idempotent server-side "catch-up" function that runs whenever a pastor/secretary opens the Reports Centre or presses Generate — it fills in any missing daily snapshots up to yesterday in Africa/Kigali time, safely retries failures, and never duplicates (enforced by the unique constraint). The UI will label this truthfully ("generated when the Reports Centre is opened") rather than claiming a background scheduler.
- Monthly/yearly views aggregate from daily snapshots and live records, marking incomplete periods.

### 5. Offline handling
- Browser online/offline detection with a clear warning banner; unsynced states are never labelled as saved. Local pending drafts in localStorage with sync-on-reconnect and duplicate prevention. If local save is unavailable, a clear error is shown.

### 6. Exports
- In-app view, PDF download, and print, reusing the existing jsPDF setup; church name and logo (from `church_branding`) on the header; title, date range, generation timestamp, and summaries. No pastor-only notes in exports.

### 7. Permissions (server + database enforced)
- Pastor: full access including archive management. Secretary: operational reports and exports, no private notes. Choir leader / preacher / projection operator / ordinary members: no access — the RPC checks `has_church_role` and the route is hidden but also server-denied.

### 8. Module "View Reports" buttons
- Added to People & Records, Baptisms, Visitors, and Services & Attendance screens; each opens `/reports` with its category pre-selected via search param.

### 9. Design, languages, safety
- Sacred Modern church styling only; Business/School/Construction/Cooperative untouched. Full en/fr/rw/sw translations. Additive migrations only; no changes to existing tables or workflows.

## Testing (disposable churches, then cleanup)
- Report numbers cross-checked against direct record counts for each category and period.
- Snapshot idempotency (no duplicates on repeated opens), empty-day "No activity" archive, retry after forced failure.
- Role matrix: pastor/secretary allowed; choir leader, preacher, projection operator, member denied (UI + direct RPC call).
- Cross-church isolation and business-org denial.
- Offline banner and local-draft sync; PDF/print output; four languages; mobile layout; other org types' reports unchanged.

## Honest limitations to confirm
1. **No true scheduled job**: daily snapshots are generated by server-side catch-up when the Reports Centre is opened, not by a background timer. If a church never opens Reports, snapshots are still created retroactively for all missing days on first open — no data is lost, since snapshots are computed from the underlying records.
2. Fellowships/Meetings/Events start empty — there is no historical data to report.
