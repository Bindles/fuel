# Changelog

Fuel uses a user-visible version in `package.json` and `src/lib/version.ts`. The service-worker
cache name is derived from the build, so every deploy gets its own cache without a manual bump.

This changelog starts at 2.1.1; earlier tags are available in git history.

## 2.5.0 — 2026-12-19

The three cards in the [v2.5.0 product spec](docs/spec-v2.5.0.md) close the remaining
in-boundary roadmap, all local-first: no account, server or background network call. The
stored state and backup `version` stays **3**; every change is additive and older saves load.

### Added — product spec cards

- **Full-label micronutrients.** The extra set grows from 20 to **25**: pantothenic acid (B5),
  biotin (B7), choline, iodine and chloride join the list. Daily references are 5 mg, 30 µg,
  425 women / 550 men mg, 150 µg and 2,300 mg (chloride is an essential nutrient, so it uses
  the goal tone). The generator reads SR Legacy nutrient ids 1170, 1176, 1180 and 1100; the
  2018-04 release has rows for pantothenic acid and choline only, so biotin, iodine and
  chloride stay label-only and are never filled with invented values.
- **Wider USDA coverage.** Three reviewed manual rows join the generator: canned sweetcorn
  (vacuum-pack yellow corn, macro 0.55), white bread roll (French roll, 0.24) and baguette
  (French/Vienna bread, 0.79, the same row already used for sourdough). Coverage rises from
  311 to **314 of 448** starter foods: 274 carry pantothenic acid and 266 carry choline. The
  five blocked foods stay blocked and `avocado-oil` stays absent because its source row has
  no extra values.
- **Recipe import and export.** **Settings → Data** gains **Import recipes** and **Export
  recipes**. A local CSV (`recipe, servings, ingredient or food_id, grams`, one row per
  ingredient) or JSON (array or `{ "recipes": [...] }`) file is matched against starter and
  custom foods by id then exact name. CSV rows group by recipe; duplicate ingredient lines
  merge; names already saved, unknown foods, bad grams and bad or conflicting servings are
  listed and skipped, while repeated names inside one file import as separate recipes;
  limits are 2,000 recipes, 200 ingredients each, 5,000 CSV rows and 2 MB. A preview comes
  before one-commit save, and imported recipes start with unknown coach trust.
  Export writes `fuel-recipes-<date>.json` with each ingredient's food id and name and no
  coach trust; another device matches starter foods by id or name and lists a missing custom
  food as a skipped ingredient instead of failing the recipe.

### Changed — 2.5.0

- The 25 keys flow through the nutrient report, density score (total 25), trend, custom
  targets, custom-food form, product CSV/JSON import, tracker CSV import and the CSV journal
  (now 39 columns: `pantothenic_acid_mg`, `biotin_ug`, `choline_mg`, `iodine_ug`,
  `chloride_mg`).
- Product-import and tracker-import aliases cover `pantothenic acid` / `vitamin b5`, `biotin`
  / `vitamin b7`, `choline`, `iodine` and `chloride`.
- `src/lib/recipe-export.ts` holds the export writer so the main bundle does not pull in the
  recipe import parser; the Settings Data card gains the two recipe buttons and updated
  copy. The recipe preview counts skipped recipes separately from skipped rows, so every row
  of a dropped recipe is counted, and the format note reads "2,000 recipes" like the other
  limits.

### Verification — 2.5.0

- `bun test`: 663 pass, 0 fail, 15,969 `expect()` calls across 54 files.
- `npx tsc --noEmit`: clean.
- `npm run build`: clean; 339 modules transformed. Startup JS is 262.00 kB (75.81 kB gzip);
  CSS is 76.79 kB (14.27 kB gzip); settings is 101.08 kB (27.62 kB gzip), progress is 74.19 kB
  (22.32 kB gzip), train is 49.90 kB (14.24 kB gzip), plan is 17.75 kB (5.57 kB gzip), foods
  is 20.07 kB (6.68 kB gzip), micro-targets is 9.05 kB (3.59 kB gzip) and scan is 6.88 kB
  (2.93 kB gzip). Whole `dist` is 1,245,930 bytes (1,245.9 KB): installed core 791,580 bytes
  (791.6 KB) plus optional scanner 454,350 bytes (454.4 KB).
- `bun run bench`: all checks pass.
- Deployed on 19 December 2026 to Sites project Fuel (`39485eff-2d47-4eb3-a772-9d763ce50af5`).
  The final polish build used preview operation `7d5dc045-2d82-461f-b7cc-c31fc910d6fb`
  (07:19:40–07:19:42 UTC) and production operation
  `5a62cdc5-4b71-4568-815f-f951726eae42` (07:20:10–07:20:13 UTC), replacing the first deploy
  pair (`5c3c4783-c32a-4da1-b94b-2f7eb21a2e0c`, `d2d42fbd-0f30-43e6-b413-f9859deca049`).
  https://fuel.freebuff.site and https://fuel-n81xlm-preview.freebuff.site serve
  `index-BQYJ0_C_.js` (262,004 bytes) and `settings-Cx7KHvoW.js` (101,076 bytes) with the
  recipe buttons, security headers, `index.html` 200, a 404 for a missing asset, SPA fallback
  and service-worker cache `fuel-b4d781f5e8`; the older https://fuel-n81xlm.freebuff.site URL
  redirects with 307 to https://fuel.freebuff.site. The `v2.5.0` tag stays at release commit
  `ef537b0`; the polish copy fix and receipts are post-tag commits on `main`.
- Live browser check in desktop Chromium (fresh incognito profile, final build): https://fuel.freebuff.site loaded
  `index-BQYJ0_C_.js` and cache `fuel-b4d781f5e8`; all five routes rendered, Settings showed
  v2.5.0 and the 25-nutrient card, the targets sheet had 25 fields with the new references,
  the nutrient report showed 22 of 25 with values and hid the score at 1 day, a recipe CSV
  previewed 1 ready / 2 rows skipped / 5 rows in file and imported with toast
  `1 recipe imported · 2 skipped`, Export recipes wrote `fuel-recipes-2026-12-19.json` without
  coach trust, re-importing it showed 1 duplicate with Import disabled, and 390 px Settings
  had no horizontal overflow. The only console error was the host's Cloudflare beacon blocked
  by CSP.
- Real-device checks, including the new recipe file import/export check, remain
  **UNVERIFIED**; steps are in [docs/guides/development.md](docs/guides/development.md#real-device-checks).

## 2.4.0 — 2026-12-19

The four cards in the [v2.4.0 product spec](docs/spec.md) and the completed
[three-month roadmap wave](docs/roadmap.md), all local-first: no account, server or
background network call. The stored state and backup `version` stays **3**; every new field
is optional and older saves load.

### Added — product spec cards

- **Fuller micronutrient coverage.** The extra micronutrient set grows from 10 to **20**:
  phosphorus, copper, manganese, selenium, vitamins E and K, thiamin, riboflavin, niacin and
  vitamin B6 join the original ten. The generated USDA SR Legacy map grows from 295 to
  **311 of 448** starter foods after 16 reviewed manual rows (oils, apple juice, canned tuna
  in oil, burgers, burritos, nachos, quesadilla, rotisserie chicken, gravy and breads).
  Apple juice and canned tuna in oil are unblocked; bran flakes, kefir, pork sausage,
  sparkling water and mashed sweet potato stay blocked. Trace values that round to 0.00 are
  skipped. Reference intakes, custom targets, label and product import aliases, tracker CSV
  columns, journal columns, the report, the trend and the density score use all 20.
  Biotin, pantothenic acid, choline, iodine and chloride stay out of scope.
- **Saved weeks.** Plan gains **Saved weeks**: save the shown Monday–Sunday week of planned
  meals as a named week, then apply any saved week to another calendar week. Apply adds to
  an empty week; when the target week already has planned meals, Fuel asks whether to add
  to them or replace that week's plan (replace clears only that week), and diary entries
  are never touched. Items whose recipe or food has gone are skipped, a deleted week can be
  undone, and the list keeps the 50 most recently used weeks.
- **Training programme builder.** Train gains **Programme**: build a 1–52 week plan from saved
  routines, one per weekday, with a start week that snaps to its Monday. The active
  programme shows its week, sessions done, a progress bar and this week's planned days, each
  with **Start**; a workout saved on that date from the planned routine marks the day done
  (`StrengthSession.templateId`). One programme is active at a time; programmes can be
  edited, stopped, reactivated or deleted, and deleting a routine removes its planned days
  (and a programme left with none).
- **Body and progress depth.** With a goal weight set, the weight chart draws a dashed goal
  line with a label inside the plotted range, and Progress states the percent of the way
  from the earliest weigh-in on record to the goal and the weight still to go, or that the
  goal is reached or passed. Each measurement tile shows the latest value and its 30-day
  change; the Measurements card has chips for fields with data and a 90-day line chart with
  the first and last date and a plain-language change line. The Vitals card shows the
  body-fat 30-day change. No new data is stored for these views.

### Fixed — 2.4.0

- A clean mirror written by 2.3.0 is migrated on warm start instead of adopted, so saved
  weeks and programmes exist before Plan or Train first opens; malformed saved weeks or
  programmes also fall back to migration. The audit pass also added the missing programme
  form styles, an Add-or-Replace choice when a saved week lands on a planned week, and goal
  progress from all-history weigh-ins.

### Verification — 2.4.0

- `bun test`: 646 pass, 0 fail, 14,583 `expect()` calls across 53 files.
- `npx tsc --noEmit`: clean.
- `npm run build`: clean; 336 modules transformed. Startup JS is 251.19 kB (73.41 kB gzip);
  CSS is 76.79 kB (14.27 kB gzip); the progress chunk is 74.19 kB (22.32 kB gzip), settings
  is 86.00 kB (24.56 kB gzip), train is 49.90 kB (14.24 kB gzip), plan is 17.75 kB
  (5.58 kB gzip), foods is 20.07 kB (6.68 kB gzip), micro-targets is 8.80 kB (3.53 kB gzip)
  and scan is 6.88 kB (2.93 kB gzip). Whole `dist` is 1,219,791 bytes (1,219.8 KB): installed
  core 765,441 bytes (765.4 KB) plus optional scanner 454,350 bytes (454.4 KB).
- `bun run bench`: all checks pass.
- Real-device checks (folder picker, two tabs, iPhone share sheet, Firefox download,
  progress photos, camera scan and photo decode, reload persistence, print) remain
  **UNVERIFIED**; the steps and pass/fail criteria are in
  [docs/guides/development.md](docs/guides/development.md#real-device-checks). No real-device
  result is claimed.

### Three-month roadmap wave

The six cards and release gate in [`docs/roadmap.md`](docs/roadmap.md), all local-first.
Planned meals gain an optional single-food reference; older recipe-only plans migrate and
keep loading.

#### Added

- **Local product and menu import.** **Settings → Data → Import products** reads a local CSV
  or JSON file of packaged foods or menu items and adds them as custom foods. Values are per
  serving and stored per 100 g, an optional barcode links the code for offline scanning,
  rows are validated with a preview, and duplicate barcodes or matching custom foods are
  skipped. Unknown optional fields stay unknown and explicit zeros stay real; a kJ energy
  value is converted to kcal. Ready rows save and link barcodes in one store commit. The file
  stays on the device.
- **Wider micronutrient coverage.** The generated USDA extra-micronutrient map grows from
  241 to **295 of 448** starter foods after 54 reviewed manual rows. The generator stays
  deterministic and keeps its name, macro and fingerprint checks.
- **Transparent micronutrient-density score.** The nutrient report shows a score out of 100
  with its coverage and formula. Each of the ten extra vitamins and minerals is scaled to a
  2,000 kcal day, capped at 100%, then averaged; missing nutrients are excluded and the score
  needs at least 3 logged days and 3 nutrients with data.
- **Adaptive target suggestion.** Progress compares the current calorie target with observed
  maintenance plus the goal adjustment. When they differ by at least 150 kcal, it shows a
  suggested calorie and macro target, respecting the existing intake floors and the 6,000
  kcal ceiling. **Use suggested target** saves manual targets and leaves the profile alone.
- **Plan any food.** Planned meals can hold a single food (`foodId`) as well as a recipe
  (`recipeId`). The Plan picker has **Recipes** and **Foods** tabs; a planned food logs as a
  normal snapshot and adds its serving grams to the shopping list. The **Foods** picker uses
  the same typo- and synonym-tolerant search as Log food. Old plans still load.
- **Health CSV import.** **Settings → Data → Import health CSV** reads a local CSV of weight
  and vitals (weight kg/lb, body fat, resting heart rate, blood pressure, sleep, glucose and
  ketones) with a preview. Existing weigh-ins are skipped, imported vitals fill only empty
  fields on that date, bad or partial rows are rejected, and zero ketones stay real. Ready
  rows apply in one commit.

#### Changed

- The Settings Data card lists **Import products** and **Import health CSV** beside the
  diary CSV import, and its copy describes all three imports.
- CSV parsing for tracker, product and health imports now lives in `src/lib/csv.ts`, with
  shared delimiter detection, RFC 4180 records and physical line numbers.
- README, user guide, development guide, build story, parity page and roadmap now describe
  the new features, measured sizes and updated coverage.
- README data model, architecture map and test list include the new modules and test files.

#### Fixed

- Imported product and custom-food values of zero for sugar, saturated fat, sodium or an
  extra micronutrient are kept as real zeros instead of being dropped; blank fields still
  stay unknown.
- A kJ energy value in a product CSV or JSON file is converted to kcal instead of being
  stored as if it were kcal.
- Product and health CSV imports save all ready rows in one store commit and one repaint,
  instead of one per row.
- Tracker CSV imports keep explicit zero micronutrients.
- The custom-food form no longer turns blank optional fields into zeros, and editing a food
  shows its stored zeros.
- Plan's **Foods** tab uses the shared typo- and synonym-tolerant search index.
- The product import sheet now lists vitamin C in mg, and the health import's unused header
  metadata was removed.

#### Verification (roadmap wave pass)

- `bun test`: 580 pass, 0 fail, 8,296 assertions across 50 files (before the 2.4.0 cards).
- `npx tsc --noEmit`: clean.
- `npm run build`: clean; 332 modules transformed. Startup JS is 203.91 kB (63.51 kB gzip);
  CSS is 76.30 kB (14.17 kB gzip); the progress chunk is 69.31 kB (20.80 kB gzip), settings
  is 84.54 kB (24.23 kB gzip), plan is 12.30 kB (4.12 kB gzip), foods is 20.07 kB
  (6.68 kB gzip), micro-targets is 8.27 kB (3.41 kB gzip) and scan is 6.88 kB (2.93 kB gzip).
  Whole `dist` is 1,148,239 bytes (1,148.2 KB): installed core 693,889 bytes (693.9 KB) and
  optional scanner 454,350 bytes (454.4 KB).
- `bun run bench`: all checks pass.
- Chromium browser check after the audit fixes: product and health import previews rendered
  from local test files, and the **Import** buttons wrote both files (`1 product imported ·
  1 barcode linked · 1 skipped`; `Imported 2 weigh-ins and 15 vital values · 6 existing or
  repeated values kept`). The custom-food form created a food with explicit zero values and
  saved an edit from 400 to 420 kcal per 100 g. Plan's Foods tab added and removed Banana and
  updated the shopping list; the Nutrients report showed the thin-data message and a 53 / 100
  score on seeded 7-day data; Progress showed a 2,400 kcal adaptive suggestion (214 lower
  than the 2,614 kcal estimate), and **Use suggested target** wrote manual targets and left
  the profile unchanged. The seeded local state was restored after the check.

## Unreleased — nutrient trend view

A focused view over the existing nutrient report. No stored data shape changes.

### Added

- **Nutrient trend.** The Nutrients sheet now has **Report** and **Trend** tabs. Trend shows
  one nutrient over **30 or 90 days** with its average, target or upper limit, and coverage.
  The selector groups energy and macros, fats and sodium, and vitamins and minerals.
- **Honest gaps.** The line joins only adjacent days that carry the nutrient. A missing day is
  a gap, not zero; an explicit zero stays a real value. Points above a goal by more than 20%
  (or above an upper limit) are amber.
- **Coverage.** The summary shows days with a value out of the full window, logged days, and
  entries that carried the nutrient. A nutrient with no values says so instead of drawing a
  flat line.
- **Direct entry.** **Trend** on the Progress Nutrients card opens the trend view. The
  micronutrient target editor is available inside it and repaints the trend after saving.

### Changed

- The nutrient sheet subtitle and controls now cover both views; the report keeps its 7- or
  30-day range.
- The chart labels sit in the top margin so a data point cannot cover the target label.
- Sugar and upper-limit nutrients explain their own target rules instead of showing macro
  copy. Saving a custom target returns focus to the editor button, and replaced or closed
  chart canvases stop being observed.

### Verification

- `bun test`: 499 pass, 0 fail, 2,736 assertions across 45 files.
- `npx tsc --noEmit`: clean.
- `npm run build`: clean; 326 modules transformed. Startup JS 196.86 kB (61.71 kB gzip);
  CSS 76.30 kB (14.17 kB gzip); the progress chunk is 65.74 kB (19.67 kB gzip) and the
  micro-target sheet is 7.32 kB (3.06 kB gzip).
- Live Chromium check: opened Trend from Progress, switched 30/90 days and nutrients, saw the
  target line, gaps and coverage text, and confirmed the missing-data message for a nutrient
  with no values.

## Unreleased — barcode label capture and lookup

Barcode-to-label capture with an optional online prefill. The stored data shape does not
change. This work is on local `main` and not yet pushed or deployed.

### Added

- **Barcode to label capture.** An unknown scan stops the camera and opens the custom-food
  form with the barcode attached and marked **Linked on save**. Saving creates a normal local
  food, links the code and opens the portion sheet, so the next scan is local.
- **Optional Open Food Facts prefill.** The label form offers **Find it online**. Only the
  barcode is sent, and only after the user asks. A complete match fills the name, serving and
  label values for review. Nothing is saved until the user submits the form. A match with
  incomplete nutrition fills only the name.
- **Link a food.** The label form can still link the code to an existing food instead.
- **Safe fallbacks.** No match, incomplete nutrition, offline, rate limit, server failure and
  a closed form all leave the label form open or abort the request. No product is saved
  automatically.
- **Source and privacy copy.** The form says that online lookup is optional and sends only
  the barcode, and the filled status links to the Open Food Facts source page.

### Changed

- The Content-Security-Policy allows data requests to `world.openfoodfacts.org` only. No
  background API, analytics or remote script was added.
- Scanner, privacy, parity and using guides now describe the online path and the local
  fallback.

### Verification

- `bun test`: 486 pass, 0 fail, 2,644 assertions across 44 files.
- `npx tsc --noEmit`: clean.
- `npm run build`: clean; 326 modules transformed. Startup JS 195.41 kB (61.19 kB gzip);
  the scan chunk is 6.88 kB (2.93 kB gzip) and the foods form is 19.94 kB (6.64 kB gzip).
- Live Chromium check: an unknown barcode opened the label form with the code attached; a
  real product filled the form, saved a local food and link, and the link was still in local
  state after reload. A missing code left the form open for manual entry.

## Unreleased — custom micronutrient targets

A focused follow-up to the parity pass. Stored settings gain one optional target map; older
exports, local diaries and mirrors migrate with an empty map and keep the reference values.

### Added

- **Custom micronutrient targets.** Settings offers an optional daily goal for each of the ten
  extra vitamins and minerals. Blank fields use the existing age/sex reference, shown as a
  placeholder and hint. **Use all reference values** clears the set. Values are validated,
  rounded and bounded before they are stored.
- The nutrient report labels a custom row **custom target** and uses that value for its
  percentage, tone and top-source ranking. Its **Set micronutrient targets** button opens the
  same editor and repaints the report after saving.

### Changed

- The report says how many of the ten vitamin and mineral targets are custom, and its footer
  explains the custom-or-reference rule. Missing targets keep the previous reference-only
  behaviour.
- Clean mirrors from before this field are migrated instead of taking the warm-start fast
  path, so a reload cannot adopt a state without `settings.microTargets`.

### Verification

- `bun test`: 463 pass, 0 fail, 2,504 assertions across 43 files.
- `npx tsc --noEmit`: clean.
- `npm run build`: clean; 325 modules transformed. Startup JS 193.08 kB (60.61 kB gzip); the
  new micro-target sheet is a 6.41 kB lazy chunk.
- `bun run bench`: all checks pass; the 30-day report on 15,000 entries takes 24.37 ms on the
  final run, within this machine's usual spread.

## Unreleased — backup and data safety

A backup and data-safety pass. The stored data shape does not change; existing exports and
local diaries remain compatible. This work is on local `main` and not yet pushed or deployed.

### Added

- **Verified automatic backups.** Fuel reads each file back after writing it and compares it
  with the exact snapshot it wrote. Encrypted files are decrypted and compared. It shows
  **Verified** with the time, size and entry count in Settings. A failed read-back uses the
  Today warning instead of reporting success.
- **Backup warning states.** Today warns when automatic backup fails, when the folder needs a
  reconnect, when encrypted backups are locked, and when the last write is three or more days
  old. The quiet notice has **Export JSON** and **Settings** links and replaces the 30-day
  nudge while it is visible.
- **Safety copies before destructive actions.** **Erase entries** and **Replace everything**
  write a verified `fuel-YYYY-MM-DD-HHMMSS-before-erase.json` or
  `fuel-YYYY-MM-DD-HHMMSS-before-replace.json` copy to the connected folder. The action stops
  if that copy fails. Both confirmations offer a manual **Download copy**; Replace also shows
  the local records it will delete.
- **Restore from folder.** Settings lists the newest 10 `fuel-*.json` files with date and
  size, shows the merge/replace preview, and restores without a separate file picker. An
  encrypted file asks for its passphrase.
- **Save backup on phones.** **Save backup** uses the phone share sheet where the Web Share
  API supports files, and downloads otherwise. This is the backup path on iPhone Safari and
  Firefox, which do not support `showDirectoryPicker`; Chrome Android 132+ does.
- **Old-backup cleanup.** An opt-in, confirmed cleanup keeps the last 30 days, the newest
  file from each older month, the newest file overall, and every before-erase or
  before-replace safety copy. Settings shows the folder file count and size.
- **Optional backup encryption.** A passphrase of at least 8 characters encrypts automatic
  backups with PBKDF2-SHA256 and AES-GCM. The passphrase stays in memory for the visit only;
  a reload locks the folder until **Unlock**. A lost passphrase means the encrypted files
  cannot be read. Manual **Save backup** and **Export JSON** stay readable and plain.
  Encrypted files can be imported or restored with the passphrase.

### Changed

- **Multi-tab safety.** Before writing, Fuel compares the folder file with the revision this
  tab last saw and uses the Web Locks API where available. A file another tab writes after this
  tab last checked is left in place; this tab stops with an error instead of overwriting it.
  The last check survives a reload, including a reload that waits at the browser permission
  prompt, so a write made while the tab waited is also left in place. A locked encrypted folder
  keeps the same check when it unlocks. A reload with permission already granted adopts the
  current file as the new base.
- Automatic backup now reports a paused, locked or stale folder on Today, not only a failed
  write.
- Tests grew to 365 across 32 files (2,054 assertions) during this pass; the parity pass
  below brings the full suite to 446 across 40 files.
- The production build adds an 18.05 kB (6.47 kB gzip) backup chunk; the Settings chunk is
  58.29 kB (16.73 kB gzip) before the parity pass.

## Unreleased — Cronometer and MyFitnessPal parity

A feature pass against Cronometer and MyFitnessPal. The stored data shape gains only optional
fields, so existing exports and local diaries remain compatible. The version is unchanged and
nothing is committed or deployed.

### Added

- **Micronutrient report.** Calcium, iron, potassium, magnesium, zinc, vitamins A, C, D and
  B12, and folate are stored per 100 g where a defensible USDA FoodData Central SR Legacy row
  exists. The report covers 7 or 30 days, averages only days that carry each nutrient, shows
  the reference intake and coverage, ranks top sources, and states that 241 of 448 starter
  foods carry the ten extra values. Unknown stays unknown, never zero.
- **Custom food label values.** The custom food form accepts the ten extra nutrients per
  serving and converts them to per 100 g, beside the existing sugar, saturated fat and sodium
  fields.
- **Goal presets.** Settings offers maintain, cut 15%, lean bulk 10%, high protein and custom
  targets. Each shows its calorie and macro effect before it is applied; manual fields remain
  editable.
- **Multi-day logging.** The portion sheet can log one food into today and the next six days
  in one action. Each day gets its own entry snapshot; the action is undoable.
- **Progress photos.** A local-only photo gallery in Progress stores downscaled JPEGs in
  IndexedDB with a date and note. A photo opens at full size. Photos are not uploaded, not in
  JSON and not in automatic folder backups; clearing site data deletes them.
- **Logging streaks.** Progress shows the current streak, the best streak and the number of
  logged days in the last 70. Today is a grace day until midnight, and a day counts with at
  least one entry.
- **Blood glucose and ketones.** The vitals sheet and Progress now accept glucose (mg/dL) and
  ketones (mmol/L) beside body fat, resting heart rate, blood pressure and sleep. They are
  manual values, not a meter or wearable connection.
- **CSV coverage.** The journal has 13 extra nutrient columns, and the tracker import maps
  the same ten nutrient headers from MyFitnessPal, Cronometer or a generic export.

### Changed

- Recipes publish an extra nutrient only when every ingredient carries it. One unknown
  ingredient leaves that nutrient unknown instead of producing a low total that looks
  complete.
- Progress adds a full nutrient report, a streak card and a photo entry point. Settings adds
  the goal preset picker.
- The nutrient sheet states its real coverage in the UI, and the README, user guide, build
  story, development guide and new [parity page](docs/parity.md) describe the same numbers.
- A generator, `scripts/build-micronutrients.ts`, rebuilds the map from USDA SR Legacy. It
  blocks known-bad rows, uses a hand-picked row for ambiguous sources, and prints
  lower-confidence rows for review.
- Micronutrient matches grew from 139 to 241 of 448 after two reviewed expansions. The 178
  lower-confidence rows were checked; salt-only differences and close recipe variation are
  accepted only where the remaining fingerprint agrees. This pass adds 22 explicit rows for
  common produce, fish, dairy, nuts, breads and composites, each tied to an exact source row.
- Total sugars are shown without a daily reference. The common 50 g figure is for added
  sugar, which Fuel does not track separately, so the report does not call total sugar a
  limit.
- A male cut preset cannot go below the app's 1,500 kcal floor. Small profiles show the
  floor in the preset detail instead of silently applying a lower target.
- Ketones may be saved as 0.0 mmol/L, including a typed `0.0` in the form. Glucose and the
  other vitals still treat zero as unknown.
- Custom targets now set calories, protein, carbs, fat and fibre together. Typed numbers stay
  in place while another preset is compared, a blank field is rejected instead of becoming zero,
  and intentional custom targets do not preselect Maintain. A shared validator rejects
  out-of-range values before they reach the diary.
- The nutrient report builds in one pass. Top sources now add every serving of a food and rank
  only vitamins and minerals, never energy or macros. The vitamin D reference is 15 µg through
  age 70 and 20 µg from age 71. `bun run bench` measures 15,000 synthetic entries over 30 days
  at 15–19 ms per report on this machine.
- Progress photos use constant-time card lookup and show the count and total size. Any photo
  opens at full size in a nested sheet. Streak cells have a legend and a CSS-only layout;
  multi-day logging has a one-tap reset.
- The micronutrient generator fails when a blocked food id disappears, instead of leaving a
  stale block silently in place.

### Verification

- `bun test`: 446 pass, 0 fail, 2,445 assertions across 40 files.
- `npx tsc --noEmit`: clean.
- `npm run build`: clean; 324 modules transformed. Startup JS 192.49 kB (60.43 kB gzip),
  CSS 75.95 kB (14.11 kB gzip), Progress 62.43 kB, Settings 66.56 kB, food sheet 42.33 kB.
- `bun run bench`: all checks pass; 30-day report on 15,000 synthetic entries, 18.37 ms.
- Real-device checks remain **UNVERIFIED**: folder picker, iPhone share sheet, two-tab backup
  conflict, camera scan, photo capture and reload persistence.

## 2.3.0 — 2026-12-11

A training-control and data-safety release. The stored data shape does not change; existing
exports and local diaries remain compatible. The exercise library now records equipment,
which changes the strength form and load labels but not the saved session records.

### Added

- **Edit saved training.** Open a saved workout from Train to change its date, minutes,
  exercises, sets or order. The edit replaces that workout and keeps its id and saved order;
  its burn changes only when the minutes change. Open a routine to change its exercises,
  order and target sets; its id and last-used time stay the same.
- **Automatic local backup.** Choose a backup folder once in Settings → Data. After a change,
  Fuel writes or replaces a dated JSON file (`fuel-YYYY-MM-DD.json`) in that folder, keeping
  one file per day. The folder handle stays in this browser and the file is never uploaded.
  If folder access is unavailable or needs a reconnect, **Export JSON** remains the manual
  fallback. Coach-only fields (including custom-food tags and recipe confirmations) are omitted
  from the portable JSON, so an imported recipe starts unconfirmed. Existing exports and local
  diaries are unchanged.
- **Equipment-aware strength logging.** Every library exercise now declares barbell,
  dumbbell, cable, machine or bodyweight equipment. **Plates & warm-up** appears only for
  barbell moves. Dumbbell fields are labelled **kg total** and use the total weight in your
  hands, so volume and 1RM stay consistent with saved loads. Bodyweight fields use
  **added kg**; cable and machine moves use the stack load. Custom moves hide the plate panel
  until their name matches the library.
- **Per-exercise history.** Tap a lift in Personal bests, or open **Lift history** in the
  Strength card, to see its last 10 sessions. Each session shows the top set, the best
  estimated 1RM and the exercise's volume, with a small trend line. A picker includes every
  logged exercise, including bodyweight moves. Imported or sample sessions with a local
  exercise id join the same lift by name. No new data is stored; the view uses saved sessions.

### Changed

- The release version is 2.3.0. The service-worker cache name is still derived from the build.
- Tests grew by 42 to 321 across 28 files, covering training edit, automatic backup,
  equipment-aware strength logging, lift history and their sheets.
- README, the user guide and the changelog describe the four new features.

## 2.2.0 — 2026-12-10

A training-depth and portability release. The data model adds saved routines; existing
exports and local diaries remain compatible. An imported backup without routines loads with
an empty routine list, and an older cached mirror falls back to the full migration path.

### Added

- **Routines.** Save any logged strength session as a named routine, then start a new session
  from it in one tap. The loads become starting targets, the session and the routine stay
  separate, the list is ordered by last use, rename leaves the targets alone, and delete is
  undoable. Routines live in the local state, the JSON backup and the merge import like
  every other record.
- **Plate calculator and warm-up ramp.** Every strength exercise has a “Plates & warm-up”
  panel. It rounds a target down to plates you can actually load, shows the per-side stack,
  the shortfall when the target cannot be matched, and a 40/60/80% ramp at 5/3/1 reps.
  Metric (20 kg bar, 1.25 kg plates), microplates and imperial (45 lb bar) are supported.
  The session store still keeps kilograms; the panel converts at the edge.
- **Routine check-in.** Progress shows each exercise in a saved routine with the final set
  from its latest session and the change in load and reps from the session before. A routine
  selector keeps several routines on one card, an exercise that was skipped compares with its
  own last session, and an unlogged exercise is shown as empty rather than as no change.
- **Weekly sets by muscle.** Progress shows last-7-day working sets and tonnage for chest,
  back, shoulders, arms, legs, glutes, core and unknown exercises, with the common 10–20
  sets-per-muscle range stated as information, not a prescription. Each set counts once for
  the exercise’s primary muscle.
- **Tracker CSV import.** Settings can import a MyFitnessPal, Cronometer or generic diary
  CSV. Quoted fields, BOM, CRLF, comma or semicolon delimiters, several date shapes, meal
  labels and unit-suffixed numbers are handled. The sheet previews rows, dates, calories and
  a rejected-row count before anything is written; imported rows become snapshot meals, never
  catalog links, and a repeated file is skipped on date, meal, name and calories. Duplicate
  items inside one file are kept.
- **Tests** grew by 55: routines (10), plate and warm-up maths (13), CSV import (14),
  weekly volume (9) and routine check-in (9).

### Changed

- README, the build story and the changelog describe routines, plate maths, routine
  check-ins, muscle volume and diary import.
- The release version is 2.2.0. The service-worker cache name is still derived from the build.

## 2.1.4 — 2026-12-08

This release fixes the deployed site loading for returning visitors. No data model changes;
existing exports and local diaries remain compatible.

### Fixed

- **The hosted app no longer strands returning visitors on a dead build.** The service worker
  precached the shell at `/index.html`, which the host answers with a 307 to `/`. A redirected
  response can neither be precached (`Cache.addAll` rejects it, failing the install) nor answer
  a navigation (the browser fails it with `net::ERR_FAILED`), so anyone who had visited before
  got the browser's own error page, and the worker could never be replaced. The shell is now
  cached at `/` and the install fails closed unless it holds a shell the browser can serve.
- The host worker serves `/index.html` as a plain 200 instead of the 307.
- Navigations are network-first with the cached shell as the fallback, so a returning visitor
  always receives the current build rather than being pinned to chunk names a later deploy no
  longer serves.
- An offline navigation with no usable shell gets a small branded offline page instead of the
  browser's network-error screen.
- A service worker that fails to register is now reported in the console once, instead of
  failing silently.
- The storage-persistence request no longer runs at boot ahead of the offline install, where
  it could delay the precache by tens of seconds.

### Changed

- Tests grew to 224 across 16 files, including the redirected-shell and navigation cases.
- README, the build story and the development guide describe the new caching policy.

## 2.1.3 — 2026-12-08

### Changed

- The first-run coach card now also promises “up to three realistic servings”, matching the
  active card, setup sheet, Settings and guides.
- The screenshot tour is recropped at complete card boundaries: Plan includes its shopping
  list, Progress includes the full weekly change, and Today no longer clips the next card.
- README wording now describes the light theme as a token set with explicit surface overrides
  and limits the network claim to third-party traffic; the user guide's coach bullets agree
  with their plural subject.

## 2.1.2 — 2026-12-08

A documentation and visual-polish release. No data model changes; existing exports and
local diaries remain compatible.

### Fixed

- The light theme now keeps its headline surfaces readable. The Today hero, desktop rail,
  week-in-review and measurement tiles, target preview, strength blocks, weight/portion
  fields and coach callouts had hardcoded dark backgrounds under dark ink. They now use the
  light surface tokens, with the same layout and the existing dark palette unchanged.
- The light-theme hero keeps its gradient instead of inheriting a dark image over a light
  `background-color`.

### Added

- A screenshot set captured from the production build: Today on desktop and phone, Plan,
  Train, Progress, Settings, food search, and the light palette on both phone and desktop.
- An in-depth README with the screenshot tour, a table of contents, a build-story section,
  FAQ, guides and measured performance numbers.
- [Using Fuel](docs/guides/using-fuel.md) — a complete user manual.
- [How Fuel was built](docs/guides/how-fuel-was-built.md) — the long-form engineering story.
- [Developing Fuel](docs/guides/development.md) — setup, architecture, extension points,
  testing, performance budget and the release checklist.

### Changed

- The food-coach copy now says “up to three realistic servings”, matching the three rows the
  What fits? card actually renders. The setup sheet and Settings use the same wording.
- Measured build figures refreshed for the current output: 158.5 KB startup JS, 68.0 KB CSS,
  434 KB installed core and 923 KB whole build.

## 2.1.1

A hardening release around installs and updates.

### Fixed

- Multi-tab updates wait for every open Fuel window before activating the new worker, instead
  of stranding a tab that had not yet visited every lazy route.
- A failed update activation offers **Close other Fuel tabs, then retry** / **Reload anyway**
  instead of silently reloading into the old shell.
- A failed runtime cache write no longer becomes an unhandled rejection.
- The Sites worker returns a real 404 for a missing file-like asset while still serving the
  app shell for SPA routes.

### Added

- A no-JavaScript fallback in the shell.
- A single source of truth for the visible version, with the Node engine floor declared.
- Service-worker, built-output and Sites-worker tests, including cache-list order and
  `Vary: Origin` handling.
