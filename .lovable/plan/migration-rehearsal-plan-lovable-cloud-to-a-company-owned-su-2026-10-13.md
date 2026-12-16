# Migration Rehearsal Plan: Lovable Cloud to a Company-Owned Supabase Project

This is a plan only. Nothing in production gets exported, changed or created by approving it. Each step is labelled **[Verified]** (checked in this project), **[Docs]** (from Lovable or Supabase documentation, not tested here) or **[Assumption]** (must be proven during the rehearsal).

## 0. Current baseline [Verified, read-only]

- 91 tables, 294 security rules, 162 functions (22 of them internal), 140 triggers.
- 54 user accounts, all email/password. No Google sign-in.
- 4 file folders: construction-evidence (6 files), product-photos (1 file), church-logos (0), church-backgrounds (0). There are 11 storage access rules.
- Live updates are switched on for 2 tables: church_projection_state and church_presentation_settings.
- Database add-ons: plpgsql, pg_stat_statements, uuid-ossp, pgcrypto, supabase_vault. The vault holds no secrets.
- No scheduled jobs and no separate cloud functions. All server logic runs inside the app.
- The app needs 5 settings: the database address, the public key, the admin key, the project reference and PARENT_PIN_PEPPER.
- 69 database change files are saved in the code.

## 1. Rehearsal principles

- Production is never touched. The rehearsal uses a **new, disposable** Supabase project owned by the company. It is deleted or wiped after each rehearsal.
- Real personal data enters that project only if the company accepts it. Otherwise rehearse first with structure only and invented test data, then do one full-data rehearsal under a written data-handling agreement.
- Every step gets a written PASS/FAIL result. A step does not pass without evidence.

## 2. Export and restore the database

### What it requires
1. A paid company Supabase project, in the same region or one close to Rwanda/Burundi, on the same major Postgres version as the source. **[Assumption]** The version must be confirmed at rehearsal time.
2. A Lovable Cloud database export: Cloud, Advanced settings, Export data. It includes structure, data, user accounts and scrambled passwords, but not files, secrets or sign-in settings. Limits: one export per day, 5 GB. **[Docs]**
3. Restore with the standard Postgres tools (`psql` / `pg_restore`), using the company project's own database password, which the company holds. **[Docs]**

### Restore order
1. Turn on the same add-ons in the new project.
2. Restore the structure: types, tables, functions, triggers, security rules and permissions. **The `private` schema must come across** because the activity triggers and security checks depend on it.
3. Restore the user accounts (`auth.users` and `auth.identities`) **before** the app data, because app tables refer to user IDs.
4. Restore the app data with triggers paused during the load, so posting and audit triggers don't create duplicate journal or audit rows. **[Assumption]** The exact method depends on the export format and must be proven.
5. Reset the ID counters, if the export doesn't carry them.
6. Re-apply the table permissions: anon locked out, authenticated limited.
7. Re-add the two tables to live updates.

### Count checks (all must match the baseline)
- The counts of tables, rules, functions (public and private), triggers, user accounts and identities.
- A row count for **every** table: export a per-table count list from both databases and compare them.
- Totals: the sum of journal_lines debits equals the sum of credits, in each database.

### Known risks
- The scrambled passwords are standard bcrypt, so they should work unchanged. **[Assumption]** Test sign-in with disposable accounts that exist in the export.
- The export might leave out permissions or security-definer ownership. If it does, functions would run with the wrong rights. Compare them with the checks in step 7.

## 3. Check the 69 change files against the live database

1. Restore the 69 files, in order, into a **blank** scratch project. This builds the database "according to the code".
2. Take a structure-only dump from both the file-built database and the live export (`pg_dump --schema-only` for `public` and `private`, plus the storage rules).
3. Normalise both dumps (sort, remove comments) and compare them.
4. Sort every difference into one of three groups:
   - **Missing from files**: changes applied directly to the database and never saved.
   - **Only in files**: changes that were later reversed.
   - **Cosmetic**: no real difference.
5. Record the result. Until the differences are cleared, **treat the export as the master copy**, not the files.

**[Assumption]** Some differences are expected, because some earlier changes were applied with tools instead of saved files.

## 4. Move the 7 files and their access rules

1. Create the 4 folders in the new project with the same names, all **private**, with the same size limits: logos 2 MB, backgrounds 5 MB, product photos 5 MB. Construction evidence currently has no limit.
2. Copy the 11 storage access rules from the structure dump. Confirm there is **no browser upload rule** for church logos or backgrounds, because those uploads go only through the app's server checks.
3. Copy the files with a one-off script that lists and downloads them from the source and uploads them to the target, **keeping the exact same paths** (`<business_id>/...`), since database rows store these paths.
4. Check: the file count per folder matches, and each file's size and checksum match.
5. Access tests: a member reads their own organisation's file; another organisation is refused; a signed-out visitor is refused.

The copy script needs admin access to the source folders. On Lovable Cloud that is only available through a server function or Lovable support. **[Assumption]** The method must be agreed before the rehearsal. With 7 files, downloading them by hand through the Cloud view is an acceptable fallback.

## 5. Keep the parent-portal PIN secret

- A parent's sign-in password is calculated from the phone number, the PIN and PARENT_PIN_PEPPER. **If the value changes, every parent's PIN stops working.** **[Verified in code]**
- Procedure:
  1. The owner gets the existing value through Lovable support or the Cloud secrets view. It is never pasted into chat, email or code.
  2. Store it in the company's password manager or secrets vault, with access limited to two named people.
  3. Enter it directly into the new hosting's secret settings.
  4. Test: a disposable parent account, created on the source with a known PIN, signs in on the target with the same PIN.
- If the value can't be recovered, the fallback is to reissue activation codes to every parent. That requires a planned announcement.

## 6. Functional tests on the rehearsal project

Use disposable test organisations created on the target only.

**Money and accounts**
- Trial balance debits equal credits for every business.
- The asset, liability and equity balance holds.
- Cash-flow opening plus inflows minus outflows equals the closing balance, and equals the money-account balances.
- Student, customer and supplier balances reconcile with receivables and payables.
- The same reports on the source export and the target show the **same figures** for the same dates.

**Permissions**
- A cashier is refused direct edits or deletes of sales, expenses and stock, but can sell through the normal sale steps.
- Managers only for product and customer edits.
- The audit-writing function cannot be called.
- A signed-out visitor is refused on all tables and functions.
- The church pastor can change roles; others cannot.

**Organisation separation**
- Two organisations of every type. Each is refused the other's records by ID and through direct requests.
- Each organisation type is refused other types' module tables.

**Church projector live updates**
- Two browser sessions: the operator presses Next, Blank and Welcome, and the display updates without reloading.
- Appearance changes push live.
- Another church does not receive the updates.

**Parent portal**
- Activation code, PIN creation, sign-in, lockout after 5 failures.
- A parent sees only their linked children.

**File uploads**
- Logo and background uploads work through the server checks.
- Bad or oversized files are refused.

## 7. Security checks after restore

- Run the Supabase database checker and security scan on the target. The results must match the source.
- Confirm that table permissions, function permissions and function owners match the source.
- Turn on leaked-password protection and set the sign-in options: email confirmation and password rules, matching what the business chooses.
- Re-create the email templates and site and redirect addresses for elshadai.life.

## 8. Independent backups

- On the company project: turn on daily backups, plus point-in-time recovery if the plan allows it. **[Docs]**
- In addition, a nightly `pg_dump` from a company-controlled machine or CI job, encrypted, stored in company cloud storage under a separate account. Keep 30 daily, 12 monthly and yearly copies.
- A weekly copy of the file folders to the same company storage.
- **Restore drill each month**: restore the latest backup into a scratch project, run the section 2 count checks and the section 6 balance checks, then record the time taken and the result.
- Until the move, take a manual Lovable Cloud export weekly and store it encrypted under company control.

## 9. Host the app independently and keep elshadai.life

1. Source code: sync the project to a company GitHub repository. **[Docs]**
2. Hosting: Cloudflare Workers/Pages fits the current build target. Netlify or Vercel would also work with a build adjustment. **[Assumption]** Requires replacing the Lovable build helper (`@lovable.dev/vite-tanstack-config`) with standard TanStack Start and Vite settings, and removing or replacing the preview sign-in storage helper and Lovable error reporting.
3. Settings: put the 5 values (section 0) into the host's secret settings. Browser-visible values use the VITE_ names; the admin key and pepper stay server-only.
4. Rehearse first on a temporary address such as staging.elshadai.life.
5. Domain cutover: lower the DNS cache time (TTL) to 5 minutes 48 hours before, then point elshadai.life and www to the new host on cutover day. Disconnect the domain from Lovable publishing only after the new site is confirmed working.
6. Add elshadai.life to the new Supabase project's allowed sign-in redirect addresses.

## 10. What changes for continued development through Lovable

- **[Docs]** A Lovable project with Lovable Cloud cannot be disconnected from Cloud. To develop against the company database, there are two options:
  - (a) Continue in Lovable by connecting the company Supabase project to a new or remixed Lovable project. Database editing tools then work through the company's own Supabase connection.
  - (b) Develop outside Lovable from GitHub.
- After the move, the Lovable preview's automatic sign-in helper, Cloud views and Cloud backups no longer apply to the company database.
- If production moves but Lovable Cloud stays active, the two databases **drift apart**. Any changes made to Cloud afterwards would not reach production.
- Removing Lovable Cloud permanently deletes that instance. Do it only after the rollback period ends and final exports are archived.

## 11. Cutover outline (for later; not part of this rehearsal)

1. Announce a maintenance window, e.g. a Sunday night.
2. Freeze entries by putting the app in read-only/maintenance mode.
3. Take the final export and download the files.
4. Restore, then run the section 2 count checks and the critical section 6 checks: trial balance, one sign-in per role, one parent sign-in, one projector test.
5. Switch the hosting settings and DNS.
6. Monitor for 72 hours.

Everyone signs in again once. Parents keep their PINs if the pepper is preserved.

## 12. Rollback and recovery

- **Before DNS switches:** stop and fix. Production is untouched.
- **After the DNS switch, within the rollback window (e.g. 14 days):**
  - Keep Lovable Cloud and Lovable publishing intact but idle.
  - Rollback means pointing DNS back to Lovable publishing.
  - **Risk:** records entered on the new system after cutover won't exist in Cloud. Mitigation: a short window, a daily list of new transactions on the new system, and a written decision deadline. Any rollback after day 1 needs those records re-entered through the normal app screens, never by direct database edits, so the accounts stay balanced.
- **Disaster after the rollback window:** restore from the company backups (section 8), using the tested restore procedure.
- Go/no-go criteria, written in advance: all counts match, the trial balance is equal, the permission and separation tests pass, live updates work and parent sign-in works.

## 13. Risk summary

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Change files differ from the live database | High | Medium | Use the export as the master copy; section 3 comparison |
| PIN pepper lost or changed | Low | High | Section 5 handling; activation-code reissue as fallback |
| Triggers fire twice during the data load | Medium | High | Pause triggers during the load; trial balance check |
| Permissions or function owners lost | Medium | High | Section 7 checks |
| File paths changed | Low | Medium | Keep exact paths; checksum check |
| Users confused by the one-time sign-in | High | Low | Announcement |
| Records entered during the rollback window | Medium | High | Short window; re-entry procedure |
| Lovable development continuity | Certain | Medium | Decide on section 10 option (a) or (b) before cutover |

## 14. Open decisions for the owner

- Whether real data may be used in a rehearsal, and under which data agreement.
- Target hosting provider and Supabase plan (the plan determines point-in-time recovery).
- Who holds the PIN pepper and the database passwords.
- Rollback window length and maintenance window.
- Development path after the move: section 10 option (a) or (b).
