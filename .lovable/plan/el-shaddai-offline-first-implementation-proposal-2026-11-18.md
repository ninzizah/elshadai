# El Shaddai — Offline-first implementation proposal

## Audit outcome

The application is online-dependent today. Fresh signed-out preview and live-site browser checks found no manifest, service worker, Cache Storage or IndexedDB databases; both failed to reload disconnected. Authenticated offline journeys were not tested.

The read-only live catalog contains **98 RLS-enabled application tables, 235 foreign keys, 307 policies, 156 public functions and 154 triggers**. No anonymous application-table grants or public-function execution grants were found. These are configured controls, not new penetration-test results.

Installed technology: React 19, TanStack Start/Router/Query, **Vite 8**, TypeScript, Tailwind 4 and Lovable Cloud. All existing Business/Enterprise PRO, Church, Cooperative, School and Construction modules remain intact.

The detailed audit includes every table's columns and tenant scope, all relationships and configured policies, function/trigger catalogs, database-access callsites, uploads/authentication dependencies, per-module offline requirements and security risks. It is supplied separately as a downloadable report.

**Nothing has been implemented or deployed. Approval permits staged implementation; publication and production-data migration require separate explicit authorization.**

## Scope and safeguards

- Preserve existing modules, names, navigation, organization isolation, permissions, accounting, audit and records. Add only synchronization-related states where necessary; no unrelated redesign.
- Offline access is limited to previously authorized downloaded data after initial online preparation. It cannot create a new Cloud login, refresh a session or guarantee immediate role revocation.
- Locally captured financial actions remain **pending**, not centrally posted. Official balances and receipts include only accepted backend events.
- Keep account/role provisioning, parent activation/PIN operations, opening balances, financial corrections, payroll finalization, bank reconciliation posting/completion and cross-device projection online-only initially.
- Preview and live app currently share a backend. Establish isolated staging with permission before mutation/fault-injection testing. Never use real institutional records as fixtures.

## Build sequence and gates

### 0. Policy and isolated rehearsal
Confirm authorized offline data categories, retention, offline access duration, encryption/shared-device rules and initial pilot users/modules. Verify actual backup timestamp evidence and an isolated restoration path before financial rollout. Establish supported offline bootstrapping without silently rewriting the integration-managed authentication gate.

### 1. Shared local foundation
Introduce a typed IndexedDB repository using Dexie, scoped by environment/backend/user/organization. Keep TanStack Query as the in-memory view cache, not the durable queue.

Add confirmed data, pending overlays, outbox, blob queue, revisions/cursors, ID mappings and conflict stores. Write a pending record and its command in one local transaction. Namespace persisted query keys; quarantine existing unscoped Church report drafts rather than assigning them to another account. Add quota/storage failure handling and safe logout/account-switch recovery without silently discarding pending financial captures.

**Gate:** restart/crash recovery, cross-account cache isolation and failed-storage save behavior pass.

### 2. Duplicate-safe backend protocol
Add narrowly scoped operation receipts, optimistic revisions and an eligible-data change feed/tombstones through additive migrations. Introduce explicit authenticated command adapters that reuse existing checked RPCs, ledger and audit triggers.

Deduplication, current permission checks, recording and receipt must execute in **one database transaction**. Same operation ID and payload hash return the existing committed result; different payload under the same ID is rejected. Server derives tenant and actor. Do not expose a generic table writer or weaken RLS.

**Gate:** lost-response retries and two-tab attempts create one event with exactly one set of accounting/stock effects; forged-tenant, revoked-role and payload-conflict requests are rejected.

### 3. Offline shell and read pilot
Use the **PWA skill**: manifest/icons and `vite-plugin-pwa` generated worker, wrapper-only registration, no worker in development/preview/iframes, NetworkFirst navigation and same-origin hashed asset caching. Obtain current preview URLs when implementing.

Provide a data-free offline bootstrap; never cache private server-rendered HTML, auth/API/server-function responses or automatic signed-storage responses. Prepare chosen route chunks, four languages and authorized reference snapshots. Verify update/local-schema compatibility and preserve queued commands across releases.

Pilot downloaded Church songs/services and selected Construction projects first. Validate an isolated published staging installation on desktop, iOS and Android; editor preview cannot validate offline worker behavior.

**Gate:** prepared installed app cold-starts disconnected, shows the correct user's selected data, and never registers a worker in preview.

### 4. Low-risk operational capture
Progressively attach existing screens to repositories: Construction activities/attendance/evidence, Church services/events and People & Records drafts, Cooperative member drafts, then School student drafts. Final official numbers and duplicate decisions remain server-assigned.

Queue authorized files as bounded blobs; validate again online. Separate upload acceptance from metadata attachment and recover interrupted uploads/orphans. Cooperative document links are metadata today, not an existing uploaded-file system.

**Gate:** dependencies, concurrent edits, duplicate records, attendance uniqueness, deletion/cascades and upload recovery pass with disposable organizations.

### 5. Financial capture
Enable individually reviewed commands for Business sales/expenses/purchases/credit, School fee/payment capture and Construction purchase/expense capture. Restaurant/bakery/buffet commands require explicit stock/batch/session conflict handling before activation.

Never last-write-wins balances, stock or journal entries. Server recomputes costs and postings. Pending receipts carry a durable local ID, not a fake official receipt number. Historical accepted events invalidate affected summaries using approved report-version semantics.

**Gate:** accounting equation, debit/credit equality, account/cash-flow totals, student/supplier balances and stock relationships reconcile after every accepted event; retries remain duplicate-safe.

### 6. Regression and controlled release
Test all current online workflows, four languages, module/role/tenant boundaries, queue recovery, storage quotas, shell updates and published installed-device behavior. Roll out only to opted-in users after evidence review; publish only with approval.

## Module boundaries

| Module | Offline data and capture | Initially online-only | Major conflicts |
|---|---|---|---|
| Enterprise PRO/shared | Organization/role snapshot, selected reports, expense/asset drafts | Admin, roles, opening entries, correction/finalization | Revocation, account changes, historical totals |
| Business | Catalog/customer snapshots, baskets, sales/payments/purchases/expense drafts | Overrides, current-credit decisions, digital settlement confirmation | Oversell, prices, duplicate debt payment |
| Restaurant/bakery | Recipes/batches/session snapshots; production/waste/plate drafts | Authoritative allocation and buffet close/reconciliation | Depleted batch, closed session, cost/unit changes |
| Church | Safe people fields, services, activities, songs/setlists and selected reports | Roles, private pastor notes by default, cross-device projection, official report refresh | Duplicate people/conversion, lyrics/order, late attendance |
| Cooperative | Members/status/document metadata; record drafts | Final numbering, role changes, future approval-sensitive finance | Duplicates, status changes, number allocation |
| School | Authorized student/fee/supplier snapshots; attendance/payment drafts; local statement parsing | Parent PIN/account/link changes, payroll and bank finalization | Fee/payment duplication, matching, payroll changes |
| Construction | Assigned projects/stages/materials/workers; activity/attendance/usage/evidence drafts | Supplier payment finalization, corrections, permission changes | Progress edits, stock contention, duplicate attendance/uploads |

Cloud realtime currently publishes projector state and presentation settings only. Disconnected devices cannot synchronize projection through that service. A cached same-device display is a separately approved option; stale projection commands never enter the durable outbox.

## Technical architecture

```text
Existing screens/hooks
  -> typed repositories and command registry
  -> IndexedDB confirmed baseline + pending overlays + durable outbox/blobs
  -> bounded sync coordinator using current authenticated identity
  -> authenticated TanStack server functions
  -> atomic database command receipts + existing RPCs/triggers
  -> Lovable Cloud authoritative records, accounting and audit
```

Commands contain UUID, payload version/hash, scoped identity, dependencies, temporary IDs, expected revision, capture/effective dates and retry state—**no tokens, passwords, PINs or secrets**. Current bearer is attached only at replay. Use dependency ordering, Web Locks/lease fallback, bounded concurrency, retry/backoff and authoritative acknowledgments. Background Sync is optional; foreground reconnect is required.

61 tables have updated_at and 37 do not; no universal revision or deletion marker exists. Timestamp-only polling is insufficient for reliable conflict/deletion handling. Start bounded full refreshes where appropriate, then versioned tenant change feeds with cursor-expiry resnapshot behavior. Preserve column-level privacy and parent RPC-only access.

Encrypt approved sensitive local data using a reviewed device-unlock/key policy. Encryption cannot defeat active same-origin malicious code or instantly enforce remote revocation. Exclude global admin records, pastor notes and broad payroll secrets by default; minimize minors' and construction data. Request persistent storage where available, but do not promise recovery after browser clearing/device loss.

## Required verification

- Crash/restart immediately after local acceptance and during acknowledgment.
- Lost response after financial commit, retry/two tabs, stale dependency and schema update.
- Two-device oversell/payment/master-edit conflicts; tenant/role revocation and account switching.
- Parent linked-child scope, Church private-note exclusion and all organization boundaries.
- Accounting/stock/student/supplier fixture reconciliations after every accepted operation.
- Late historical records, report refresh/versioning, tombstones and cursor expiration.
- Interrupted/invalid/oversized/unauthorized uploads and metadata recovery.
- Installed iOS/Android cold offline launch, quotas/private mode, auth expiry, flaky connectivity.
- Existing online projector sync and all four-language/module regressions.

## Rollback

Pause new offline capture/sending while retaining existing online workflows and recoverable queues. Offline devices receive disable signals only after reconnect. Retain receipt/command compatibility until pending operations drain; never replay through old non-idempotent calls. Preserve local schema compatibility during shell rollback. If worker cleanup is needed, use the PWA skill's same-path kill switch without blanket cache/IndexedDB deletion.

Backend backups do not include unsynced device queues or storage files. Restoration and device recovery require separate evidence and procedures.

## Approval conditions

Approval starts the staged implementation and policy/staging preparation, not publication. Before sensitive or financial rollout, resolve offline authorization duration, data retention/encryption/shared-device policy, allowed capture types/conflict handling, isolated test environment and backup evidence. No module redesign or removal is proposed.