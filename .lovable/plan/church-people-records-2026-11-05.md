# Church — People & Records

A new Church module: one central person identity shared by Members, Baptism Records and Newcomers & Visitors. Built on the existing church roles, org isolation, audit log and Sacred Modern design. No changes to Business, School, Construction or Cooperative.

## 1. Database (one additive migration)

**New tables** (all with `business_id`, org-type gate trigger, RLS, audit trigger into `audit_log`):

- `church_people` — central identity: `person_number` (P-0001), full name (required), phone, address, notes (restricted), created_by, timestamps.
- `church_members` — links to a person: `member_number` (M-0001), membership_date, year_joined (historical years allowed), status: Active / Inactive / Transferred / Deceased.
- `church_baptisms` — links to a person: `baptism_number` (B-0001), baptism_date (required), location, minister, notes.
- `church_visitors` — links to a person: `visitor_number` (V-0001), year_first_visited and first_visit_date as **independent optional fields** (year-only entry like 2006 works), invited_by, follow-up status: Not contacted / Contacted / Interested / Joined church / No further follow-up.

**Rules:**
- RLS: only pastor and secretary of the same church can read these tables; no direct insert/update/delete — all writes go through checked functions. Choir leader, preacher, projection operator and ordinary members get nothing.
- Notes on people are pastor-only (secretary cannot read or write them).
- Numbering per church (M-0001, B-0001, V-0001, P-0001) via advisory lock, never reused.
- Audit trigger records create/edit/status-change/conversion into the existing church change history.

**New checked functions** (server-enforced pastor/secretary check, same-church only):
- `church_register_member` — creates person + member in one step, or attaches to an existing person (no duplicate identity).
- `church_update_member`, `church_set_member_status`.
- `church_register_baptism` — for an existing member, or creates the person profile first if new.
- `church_update_baptism`.
- `church_register_visitor`, `church_update_visitor`.
- `church_convert_visitor` — turns a newcomer into a member reusing the same person record.
- `church_find_duplicates` — name/phone match candidates shown to the user for confirmation; **never auto-merges**.

## 2. Screens (Sacred Modern design, 4 languages)

- `/church-people` — dashboard: total members, baptism records, newcomers, recently registered people; entry cards to the three sections.
- `/church-people/members` — directory: search by name/phone/member ID, filters by status and registration period, register form (only name required).
- `/church-people/members/$id` — person profile: details, edit, status change, and their baptism + visitor history in one place.
- `/church-people/baptisms` — list, search by name/phone/record ID, register baptism (pick existing member or create new person).
- `/church-people/visitors` — list, quick register (only name required), follow-up status updates, "Convert to member" action.
- Duplicate warning dialog: when a matching name/phone exists, the user chooses "use existing person" or "create new".

New "People & Records" menu item in the Church group; routes added to the church module list so guards allow them. Business/School/Construction/Cooperative untouched.

## 3. Privacy & security

- Church isolation enforced by RLS + org-type gate (same mechanism as existing church tables).
- No public page exposes any of this data; signed-out users get nothing.
- All direct requests validated; writes only via the checked functions.
- Phone numbers visible only to pastor/secretary inside the signed-in app.

## 4. Testing (disposable churches and accounts, deleted after)

- Create/search/edit members, baptisms, visitors; year-only visitor entry; convert newcomer → member; attach baptism to existing member; duplicate warning flow.
- Role checks: secretary can register/update but not see notes; choir leader/preacher/projection operator/member denied; cross-church and cross-org access denied; direct database writes refused.
- Desktop and mobile layouts; four languages; existing Services, Worship and Projector Studio regression check.
- Report PASS / FAIL / NOT TESTED with evidence; fix confirmed defects and retest.

## 5. Out of scope (per brief)

Certificates, family management, financial contributions, pastoral counselling, data export UI beyond the existing platform export.
