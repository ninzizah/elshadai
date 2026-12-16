# Roadmap — Church Reports Centre

- [x] DB: church_activities table + RLS + audit (fellowships/meetings/events)
- [x] DB: church_report_snapshots + church_report RPC + catch-up generation
- [x] UI: Church Reports Centre at /reports (org-type branch)
- [x] UI: Activities screen + nav
- [x] UI: View Reports buttons on church module pages
- [x] Offline handling + local drafts
- [x] PDF/print export with church branding
- [x] Translations en/fr/rw/sw
- [x] Tests with disposable churches, cleanup

# Roadmap — Approved offline-first architecture

- [x] Read-only architecture audit and reviewed implementation proposal
- [x] Inactive scoped IndexedDB foundation with encrypted-envelope outbox and atomic pending overlays
- [x] Foundation acceptance tests: eight tests cover restart, isolation, atomic failure, matching acknowledgment and locked identity
- [x] Approved local policy: 24-hour access, personal devices only, separate device unlock; four focused policy tests
- [x] Create authorized isolated rehearsal draft ("Offline rehearsal")
- [ ] Activate repositories/query persistence/logout integration — blocked on device encryption/unlock and data-retention review in rehearsal
- [ ] Backend receipt/change protocol and fault tests — blocked on confirmed isolated rehearsal setup; production remains untouched
- [ ] Guarded offline PWA shell and installed-device tests — blocked on supported offline auth bootstrap and staging
- [ ] Low-risk module capture and upload queue — blocked on policy and backend protocol gates
- [ ] Financial capture and reconciliation — blocked on preceding gates and backup/restore evidence
- [ ] Controlled pilot/publication — blocked on release acceptance tests and explicit publication approval

# Roadmap — Professional Financial Centre (School)

- [ ] School Stage 1 financial integrity verified — blocked: evidence lives in the Stage 1 draft's own chat and is not visible from the main project
- [ ] Accounting foundation and General Ledger (chart of accounts, periods, multi-line journals, drill-down) — blocked on Stage 1 verification and owner approval
- [ ] Remaining Financial Centre sections in the specified order — blocked on the foundation step
