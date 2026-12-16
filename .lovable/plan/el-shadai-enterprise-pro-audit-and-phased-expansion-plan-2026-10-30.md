# EL SHADAI Enterprise PRO — audit and phased expansion plan

## 1. Scope and approval boundary
One platform, specialized organization experiences. Preserve existing records, URLs, permissions and valid workflows; do not duplicate the accounting engine. This is a planning-only review: no application code, database records, policies, credentials or hosting settings were changed. Only planning documents and requirement memory were saved.

Resolved priorities: first cooperative operates in **Rwanda**; agriculture/dairy, production/services and shares/contributions come first. Payments **above** an organization-configured threshold require a second authorized person. The amount remains unset; affected payment posting must remain disabled until it is configured. Loans/advances stay disabled pending compliance review.

Approval should authorize named phases, not an unrestricted rebuild. Infrastructure migration remains a separate, unexecuted plan.

## 2. Current architecture — verified findings
Evidence: source review and read-only live database catalog queries on 30 October 2026. No personal records or secret values were exported.

- TanStack Start/React with Lovable Cloud; organization enum contains business, school, construction and church, not cooperative.
- `src/lib/org-types.ts`: `ORG_CONFIG` defines homes, eligible route paths and navigation groups. `app-shell.tsx` also contains labels/icons and role/subtype filtering: configuration is centralized only partially, not a complete permission/dependency registry.
- `useBusiness.ts`: owners use their organization row; staff resolve type via `current_org_type()`. Authenticated layout checks sign-in; shell performs organization route redirects. These redirects are not backend authorization.
- Signup chooses type and home; business gets shop-oriented onboarding. Database triggers lock type and enforce type consistency. `current_business_id()` picks an owned organization first, otherwise an active staff organization with `LIMIT 1`; multi-organization switching is not established and is outside this expansion.
- Live **public-schema** inventory: **90 tables, all with RLS enabled; 294 policies; 140 functions; 140 non-internal triggers**. Private schema adds **22 functions**, giving 162 public/private functions. Earlier “91 tables” is not reproduced by this public-table query; do not treat older counts as an exact current baseline.
- Sampled live policies enforce tenant and organization-type checks on students, construction projects and church branding. Live journal-entry SELECT is owner-only. RLS being enabled does not prove every function/ID path safe.
- Roles: owner/admin in `user_roles`; operational staff roles in `staff_profiles`; church-specific multi-roles in `church_user_roles`. `church_set_role()` checks pastor permission, church type and target membership. Ordinary members may read branding, pastor writes it.
- Church theme: `.church` token scope, three presets/five accents, private logo path; personal light/dark, large text and reduced-motion preferences are separate. Projector appearance/state is separate and must stay separate.
- Four languages and organization terminology overrides exist in `i18n.ts` and locale files. No conventional automated test files were found by the source audit.
- Ledger reports and posting/reversal/correction routines already exist (`gl_post`, `gl_reverse`, `void_transaction`, payroll corrections). Hardening migration blocks direct edits/deletes of posted business money/stock records and direct audit writes. Expense/day-closing screens remain insert-only.
- Four storage buckets are private, with limits of 2 MB logos, 5 MB backgrounds/product photos, 10 MB construction evidence. Current MIME allow-lists are null. Church uploads use server content validation; general evidence/product uploads have direct organization-folder policies.

Limits: this pass did **not** run browser workflows, attack requests, restore drills, reconcile all migration files with live definitions, or review every privileged function. Selected live checks show school transfers validate both account IDs, and supplier/department scope triggers exist; this is not blanket approval of all recording functions. Broader finance roles will need coordinated report-access changes, not just menu entries.

## 3. Organization-to-module matrix
**E** existing source/schema; **P** proposed; **O** optional; **D** deferred/compliance dependency. Visibility never grants permission.

| Organization | Default specialized experience | Optional/new scope | Shared services |
|---|---|---|---|
| Business | E sales, inventory, customers, purchases | E/O bakery, recipes, production, buffet, beverages | E finance, money, assets, expenses, staff, audit, reports; P appearance |
| Church | E services/headcount, songs, setlists, projection, appearance | P member directory, ministries, offerings/tithes, events; O individual attendance after members | E shared services with existing permissions |
| School | E students, fees/payments, suppliers, budget, payroll, parent fee portal, bank reconciliation | P classes, grades, student attendance, teacher workflows; portal results depend on these | E shared services; P appearance |
| Construction | E projects/stages, progress, purchases, materials/use, workers/labor, suppliers, expenses, evidence | P contractors, advanced procurement, billing/project budgets; retain current simple workflow | E shared services; P appearance |
| Cooperative | P members, shares/contributions, deliveries, member payables, agriculture/dairy, production/services | O output sales, stock/assets, governance, member portal; D loans/advances | Reuse ledger, money, audit, reports; P appearance |

Shared route eligibility currently includes expenses/reports/finance/assets/staff/attendance/history/audit/settings. Screen wording and report suitability still require per-type review. Church member attendance must not reuse staff attendance accidentally. New church/school/construction features in the brief are separate later milestones, not already-built features or permission to activate advanced construction scope previously excluded.

## 4. Cooperative workflows and proposed data design
All proposed tables remain organization-owned (`business_id`), with immutable ownership, actor/time fields, scoped relationships, RLS and type-gate triggers. Names below are provisional.

| Data group | Proposed records and relationships |
|---|---|
| Members | `coop_members`, status/contact/member number; optional linked auth UUID for portal, not an auth-user FK |
| Shares/contributions | share classes, member subscriptions, contribution obligations, receipts and allocations; distinguish shares, fees, deposits and donations |
| Deliveries | delivery header/lines → member, commodity, unit, site, quality results, approved rate/version; acceptance, rejection and settlement allocation |
| Operations/stock | commodities, sites, immutable stock movements, production inputs/outputs/losses, service jobs; units, valuation and costing rules |
| Payments | member settlements and allocations, payment request, approval and posting records linked to existing money accounts/ledger source IDs |
| Sales/assets | output-sale records/lines, receivables, collections; reuse shared assets after eligibility review, not shop UI/table grants |
| Governance | meetings, resolutions, approval policy/version and decisions; attendance only as needed, no implied statutory compliance |
| Portal | separately linked member identities and narrow member-only functions for statements, shares, deliveries and payments |

Core journeys:
1. Register member → subscribe shares/create obligations → receive and allocate contribution → receipt/statement. Unpaid subscriptions do not create invented cash; their accounting treatment needs accountant approval.
2. Record delivery → verify quantity/quality → accept and value using a recorded rate → stock and member payable → request/approve settlement → account balance, payable, journal and receipt update atomically.
3. Consume stock → production output/loss → sell output or invoice a service → collect payment. No sale revenue on a member delivery; internal transfers are not income.
4. Record meeting/resolution → authorized decision → immutable decision history. Portal reads only that member’s linked records.

Accounting proposal, subject to Rwanda accountant review: paid capital Dr cash/Cr share capital; accepted member goods Dr inventory/Cr member payable; settlement Dr member payable/Cr cash; sale Dr cash/receivable, Cr revenue plus cost-of-sales/stock entry; collections clear receivables. Refundable deposits are liabilities, not share capital or revenue. Define taxes, levies, rounding, dairy quality pricing, units and costing before activating each workflow.

Use existing ledger/posting/correction primitives, distinct cooperative source records/accounts, idempotency keys and database transactions. Never widen shop-table type gates merely to enable cooperative output sales. Original posted records remain; authorized corrections record reason and linked reversals/replacements.

## 5. Role and permission model
Proposed cooperative roles: administrator, membership officer, operations officer, finance officer, approver, auditor and member. Store grants in a separate organization-scoped role table; never in member/profile editable fields. First-release administrator is the organization owner; changes use a permission-checked, same-organization function. Do not introduce generic self-granted “manager” privileges.

- Officers receive only relevant record/read capabilities; auditor read/export only; member self-only portal. Branding permission defaults to owner/cooperative administrator, existing pastor rules unchanged for churches.
- Payment rule: amount > threshold requires a different active authorized approver. Exactly equal is not above. Store currency, threshold and policy version; edited amount/payee/account invalidates approval. Prevent submitter self-approval, duplicate posting and races; audit threshold changes. Missing threshold blocks launch, not implicit unlimited approval.
- Finance officers/approvers receive specific cooperative report access without widening existing owner-only journal policies for other types.
- Every recording function validates authenticated identity, organization type, enabled module, capability and all referenced IDs. SECURITY DEFINER routines need explicit checks because they bypass RLS. Portal identities cannot inherit staff-table access.

## 6. Universal Appearance Studio
Propose `organization_appearance` (one row per organization): preset, primary/accent HEX, surface/background preset, typography/style preset, private logo path and version/actor/time. No arbitrary CSS/scripts or font URLs.

- Canonicalize bounded HEX inputs; derive semantic tokens and accessible foreground/focus/disabled/error/success states. Validate combinations on server/database, not merely preview. Require WCAG AA 4.5:1 normal text, 3:1 large text and meaningful controls in both modes.
- Preview is local until Apply; Cancel restores saved view; Reset affects organization branding only. Retain per-user mode, large text and reduced motion separately.
- Import church settings additively with exact preset/logo compatibility. First deploy preserves old readers; compare mapped appearance before switching church reads. Other types retain their current defaults unless explicitly customized.
- Use shared semantic tokens and existing controls. Bound typography, radius and spacing presets; preserve identity and mobile usability. Keep projector tokens isolated even though theme scope reaches pop-ups.
- General logo uploader: authenticated role and tenant check before privileged upload, server-chosen folder, actual PNG/JPG/WEBP/safe-SVG validation, 2 MB limit, private reads, no direct browser writes. Database/object changes need compensating cleanup and safe old-file removal. Record branding changes using trusted audit code only.

## 7. Technical registry and additive migration approach
Extend the current registry, do not create competing module lists. Each module defines stable ID, eligible types, capabilities, dependencies, locale label/icon, routes, optional/default state and workflow/model references. Navigation/home/onboarding use this registry; backend module configuration and authorization checks enforce equivalent eligibility. Test frontend/backend consistency; disabling a dependency must not strand posted records or hide required correction/history access.

Add cooperative enum values and consistency handling before signup/UI references. New public tables require CREATE → GRANT → ENABLE RLS → policies; no anonymous grants. Include restrictive organization gates and ownership/relationship validation triggers. Use only additive migrations; preserve IDs/history and mark retired fields deprecated. No direct changes to managed auth/storage internals. Authenticated server functions use existing bearer middleware; privileged clients load only after authorization. No new runtime architecture or infrastructure migration is required.

## 8. Phases and release gates
1. **Baseline/security mapping:** catalog all routes, tables, grants, functions and dependencies; compare migration history with live schema using normalized definitions in an approved isolated environment. Capture financial reconciliation baseline and verify backup/restore availability before data changes. No production data copying without permission.
2. **Registry/foundation:** complete registry, cooperative type/onboarding, optional configuration and permissions. Preserve all existing defaults and type locks. Gate: cross-type/tenant denial and unchanged navigation.
3. **Appearance:** universal studio, compatible church import, secure logos, four languages. Gate: persistence, contrast, projector independence and unchanged default styling.
4. **Cooperative core:** members, shares/contributions, deliveries, stock and member settlements with approval threshold. Gate: accountant-approved postings, authorization, atomicity and reconciled statements.
5. **Operations:** agriculture/dairy quality/rates, production/services, output sales, reports and shared assets. Gate: costing/units/rounding and full event reconciliation.
6. **Governance/portal:** meetings, resolutions, narrow member reads and export; loans only after separate compliance approval. Then separately approve remaining church/school/construction modules.

Each phase includes four-language/mobile/desktop testing and disposable test organizations. Release separately after evidence review; enabling a module is not equivalent to migrating infrastructure.

## 9. Required regression and acceptance tests — not run in this audit
- Each existing type: owner and ordinary staff signup/home/menu, direct forbidden URLs and manipulated IDs; cooperative cannot read other types; Church A cannot read/change Church B.
- Permissions: direct table/function/upload attempts without login or with wrong roles; role escalation, inactive members, cross-tenant related IDs, module-disabled calls denied; audited authorized actions work.
- Business: sale/cart/credit, purchase, stock/production, expense and correction reconcile once to ledger. School: fee/payment, supplier payment, payroll, reconciliation/import and parent isolation. Construction: project/material use, attendance, purchases/payments, evidence. Church: services, song edit, setlist and live second-screen Next/Back/Blank.
- Cooperative: 1,000 RWF above-threshold policy test fixtures at 999/1,000/1,001; only 1,001 requires second person. These are test values, not a selected production threshold. Changed request invalidates approval; concurrent retries never double-pay. Test partial settlements and reversal of paid records.
- Accounting after each event/correction: debits=credits, assets=liabilities+equity, cash opening+in−out=closing; member shares/payables, stock valuation, receivables and supplier balances reconcile with subledgers. Failure midway rolls back all postings.
- Appearance: all type/preset combinations, valid/invalid HEX and contrast, Apply/reload/Cancel/Reset, personal preference separation, cross-tenant branding/upload attempts, invalid/oversized/script SVG; projector remains unchanged.
- Four languages, keyboard/focus, light/dark, large text/reduced motion and 390px phone/desktop layouts: clipping, scrolling and legibility. PDF/export permissions and totals match screen records.
- Migration/recovery rehearsal: preserve existing counts/IDs, compare church mapping, repeat migration safely, test old/new readers and revert feature flags without deleting new financial history. If writes occur, recover via reconciled forward fix/correction, not blind backup restore.

## 10. Risks and remaining decisions
Highest risks: privileged function scope checks, cooperative accounting misclassification, threshold approval bypass, theme/tenant leakage and breaking legacy reports. Controls above are proposed, not yet verified implementations.

Before cooperative payment release: set the RWF threshold and authorized approvers; obtain Rwanda accounting/compliance sign-off on capital, pricing/tax and valuation. Before broader releases: agree privacy/retention and portal enrollment, decide which later modules to fund. Existing backup/restore guarantees and full migration/live-schema parity remain unverified; do not promise production readiness without those checks.