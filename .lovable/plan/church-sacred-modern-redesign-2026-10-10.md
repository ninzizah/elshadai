# Church "Sacred Modern" redesign

## How the design is set up today
- Business, School, Construction and Church all use one shared set of colours (terracotta and green, with a dark sidebar), one shared app frame (sidebar, top bar, bottom bar on phones), and the same buttons and cards.
- The app frame already knows each organisation's type, so it can switch the theme for Church only.
- Dark mode is defined, but nobody can choose it yet. There are no per-organisation theme settings.
- Church screens: Home, Services and Attendance, Worship, Projector control, and the congregation display (always white text on black).

## Smallest safe plan
1. **Church-only theme.** The app frame adds a `church` marker on its outer wrapper only when the organisation is a church. The new forest green, ivory, soft white and antique gold colours apply only under that marker, so Business, School and Construction keep their current look. Headings use an elegant serif (Cormorant) and body text a clean sans (Karla). There is a matching dark version.
2. **Theme presets.** Three presets set colours only: Forest (default), Olive Dawn and Deep Sea. Each one has a light and a dark set.
3. **Church navigation and layout.** A calmer sidebar, with the church logo shown when one is uploaded. Pages get more space, thin dividers and fewer heavy cards. Phone and tablet layouts stay as they are.
4. **Church home.** Large quick-access tiles for the next service, Worship, Projector and Attendance, followed by "My roles". Role management moves lower on the page and keeps exactly the same behaviour.
5. **Services and Worship.** Both get the same page header, section style and spacing. Their logic stays the same.
6. **Projector.** The control screen uses the church theme. The congregation display stays separate, with high contrast and large text. Only spacing and font change there.
7. **Design and Appearance page** (`/church-appearance`, pastor only):
   - Pick a preset, upload a logo and choose an accent colour from a curated swatch list of colours that pass contrast checks. No free CSS can be entered.
   - See a live preview before saving, then Save or Restore default.
8. **Personal preferences** (any user, in Settings): light, dark or system mode, larger text and reduced motion. These are stored per user and never change the church's shared branding.
9. All new wording in English, French, Kinyarwanda and Kiswahili.

## Technical details
- Table `church_branding` with one row per business: `business_id`, `preset`, `accent` (checked against an allow-list), `logo_path` and `updated_by`. Members can read their own church's row. Writes are pastor only, through `has_church_role` with the same-church check. The table is also covered by the org-type gate and audit trigger. Grants are set explicitly.
- Storage bucket `church-logos`. Files go under the church's own folder. Only the pastor of that church can write; members of that church can read. PNG, JPG, WEBP and SVG are accepted, but SVG is shown only through `<img>`, so no scripts can run.
- `user_preferences` gains `theme_mode`, `large_text` and `reduced_motion`, using the existing per-user table.
- In `styles.css`, scoped blocks `.church[data-preset=…]` and `.church.dark` override the semantic tokens. Components keep using the same token classes, so no page styles are duplicated.
- The church route set gains `/church-appearance`.

## Testing
- Use a disposable church to check presets, logo and accent: save, reload and confirm they persist.
- Check that a second church cannot read or change the first church's branding, and that a non-pastor is blocked.
- Screenshots at 390px and desktop for every church screen, in all four languages.
- Confirm Projector and display live sync still works.
- Before/after screenshots of Business, School and Construction to confirm they look the same.
- Report PASS, FAIL or NOT TESTED honestly.
