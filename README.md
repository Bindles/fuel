# Fuel

A calorie and training tracker that opens instantly, works with no signal and keeps every
byte of your data on your own device. Installable from the browser on Android and iPhone.

<p align="center">
  <img src="docs/screenshots/today-desktop.png" alt="Fuel Today screen on desktop: calorie ring, macros and food coach" width="100%">
</p>

<p align="center"><em>Today: one ring for the energy budget, macros below it, and up to three realistic food suggestions that fit what is left.</em></p>

One build, one codebase: a PWA rather than two native binaries. That choice is what makes
it possible to be roughly **247× smaller** than MyFitnessPal's installed app.

No account. No server. No analytics. No spinners. Your diary is local data, not a feed.

<p align="center">
  <a href="https://fuel.freebuff.site"><strong>Open the live app</strong></a>
  &nbsp;·&nbsp;
  <a href="https://fuel-n81xlm-preview.freebuff.site">Preview build</a>
  &nbsp;·&nbsp;
  <a href="https://github.com/Bindles/fuel">Source</a>
  &nbsp;·&nbsp;
  <a href="docs/guides/using-fuel.md">User guide</a>
  &nbsp;·&nbsp;
  <a href="docs/guides/how-fuel-was-built.md">How it was made</a>
</p>

## At a glance

| Item | Detail |
| --- | --- |
| **Status** | v2.5.0 is tagged in the repository and deployed to https://fuel.freebuff.site (2026-12-19); real-device checks remain **UNVERIFIED**. |
| **Stack** | Vite 7, strict TypeScript, vanilla DOM and IndexedDB |
| **Data** | Local only: no account, server, analytics or cloud sync |
| **License** | [MIT](LICENSE) |

## What's new in 2.5.0

v2.5.0 is shipped and deployed. It ships the three cards from the
[v2.5.0 product spec](docs/spec-v2.5.0.md) and closes the remaining in-boundary roadmap,
all local-first:

- **Full-label micronutrients** — the extra set grows from 20 to **25** nutrients:
  pantothenic acid (B5), biotin (B7), choline, iodine and chloride join the list. Reference
  intakes, custom targets, the label form, product import, tracker CSV import, the journal
  (39 columns), the report, trend and density score all use the 25. The regenerated USDA map
  covers **314 of 448** starter foods, with 274 carrying pantothenic acid and 266 carrying
  choline. SR Legacy has no biotin, iodine or chloride rows, so those three stay label-only
  and are never filled with invented values.
- **Wider USDA coverage** — three reviewed manual rows close more of the gap: canned
  sweetcorn, white bread roll and baguette. Coverage rises from 311 to 314 of 448; the five
  blocked foods stay blocked and `avocado-oil` stays absent because its source row has no
  extra values.
- **Recipe import and export** — **Settings → Data → Import recipes** reads a local CSV or
  JSON file of recipes, matches every ingredient to a starter or custom food by id or exact
  name, and previews ready recipes, duplicates and skipped rows before adding them in one
  commit. **Export recipes** writes a portable JSON file with food ids and names, so recipes
  move between devices; a missing custom food is listed instead of failing the recipe.
  Imported recipes start as not coach-checked.

The v2.4.0 cards (saved weeks, training programme builder, body and progress depth, fuller
micronutrients) and the completed [roadmap wave](docs/roadmap.md) are in the
[changelog](CHANGELOG.md). Real-device checks remain **UNVERIFIED**; their steps are in the
[development guide](docs/guides/development.md#real-device-checks).

## Contents

- [What's new in 2.5.0](#whats-new-in-250)
- [What it does](#what-it-does)
- [Backup and data safety](#backup-and-data-safety)
- [Screens](#screens)
- [How Fuel was made](#how-fuel-was-made)
- [Why it is fast and light](#why-it-is-fast-and-light)
- [Stack](#stack)
- [Run it](#run-it)
- [Guides](#guides)
- [Architecture](#architecture)
- [Accuracy](#accuracy)
- [Privacy](#privacy)
- [FAQ](#faq)
- [Verification](#verification)
- [Known limits and next steps](#known-limits-and-next-steps)
- [License](#license)
- [Changelog](CHANGELOG.md)

## What it does

- **Daily budget** — remaining calories, eaten, target and training credit in one ring.
- **Macros** — protein, carbohydrate, fat and fibre against targets.
- **Food logging** — a 448-food local database plus your own custom foods, instant search
  that tolerates a typo or a synonym (`chikn`, `yoghurt`, `coke`), recent and favourite
  foods, household portions, grams or ounces, one-tap add, and quick calories for anything
  with a label. Each food remembers the portion you last used.
- **One-tap usual** — the foods you actually repeat for this meal, at their remembered
  portion, logged in one tap from Today with Undo.
- **Multi-day logging** — send one portion to today and the next six days in one action. Each
  day gets its own snapshot, so editing a later portion does not rewrite history.
- **Barcode scanning** — native BarcodeDetector when available, with a lazily loaded
  one-dimensional decoder for Safari and other browsers without it. Photo import where the
  native detector exists, torch control where the camera supports it, or typed digits. An
  unknown code opens the custom-food form with the barcode attached. Enter the label values
  yourself, or choose **Find it online** to fill them from Open Food Facts, a public database
  of millions of packaged foods. Only the barcode is sent, and only after you ask. Saving
  creates a local food and links the code, so the next scan is local. You can also link an
  existing food. Links stay local and travel in JSON backups.
- **Recipes** — combine ingredients once and log a serving in one tap. Nutrition per serving
  is derived from the ingredients, so there are no macros to add up or type in.
- **Meals** — breakfast, lunch, dinner and snacks; edit, move or delete any entry (delete is undoable).
- **Per-meal budgets** — an editable share of the daily budget for each meal (default
  25/30/35/10). Each meal header shows `420 / 600 kcal` and turns amber only when that meal
  is over its share; the daily ring stays the total.
- **Food coach** — save a diet and any of nine allergen rules, then see a **What fits?**
  card with up to three realistic servings that fit both the remaining daily budget and the current
  meal share. Once a week, Progress offers one change based on the last completed Monday–Sunday
  week: log one more meal, plan a weekend meal, add one protein or fibre serving, move one
  snack, bring one meal back to its budget, or deliberately change nothing. You choose
  whether to take it; no target, diary row or habit is edited for you. Legacy recipes and
  unchecked imported ones — and saved plates built from them —
  stay out of suggestions until an explicit
  **Coach check** lists every ingredient, lets you tag an unknown food locally and
  then confirms the recipe. Resolution is fail-closed: unknown, “may contain” and unchecked
  recipe or plate ingredients never become suggestions. A local safety gate blocks under-18s,
  medical-caution profiles, underweight fat-loss goals and targets below the intake floor,
  and marks rapid-loss or low-target setups maintenance-only. The coach is a suggestion
  tool, not medical advice.
- **Repeat logging** — repeat a meal into another day or meal, copy a whole food day, or
  duplicate one row in place. Multi-select recent foods adds several at once. Every copied
  row owns the nutrition snapshot it had when it was first logged, copies are appended
  (never destructive), and each action has an Undo.
- **Plates** — save a meal or a whole day as a named combo that needs no ingredient maths,
  then log it into any meal in one tap. A plate keeps the nutrition it held when saved and
  every log is undoable.
- **Daily notes** — one short note per day, saved with the diary and included in JSON backups
  and the CSV journal. Useful for energy, hunger, cravings or a meal worth repeating.
- **Hydration and fasting** — a water bar with quick 250/500 ml adds, and a 16:8 or 18:6
  fasting timer with the last completed fast and weekly completed-fast totals.
- **Strength training** — 26-exercise library with equipment, sets/reps/load, volume, in-place
  editing of saved sessions, recent sessions, personal bests with a top-set Epley estimate,
  per-exercise history for the last 10 sessions (top set, estimated 1RM, volume and trend),
  repeat-last-workout, a rest countdown that survives tab changes, and an estimated training
  burn. Cardio remains a separate MET log.
- **Routines** — save any completed session as a named routine and start it again in one
  tap. The loads become starting targets, the routine keeps its own copy, the list puts
  recently used routines first, renaming leaves the targets alone, editing changes exercises,
  order and targets in place, and deleting one is undoable. Routines travel in the JSON backup
  and the merge import.
- **Edit saved training** — open a saved workout from Train and change its date, minutes,
  exercises, sets or order. The same id and place in the list stay, and the burn is recomputed
  only when the minutes change. Open a saved routine and change its exercises, order or target
  sets; its id and last-used time stay. An empty edit is refused; zero-rep sets are dropped
  when valid sets remain.
- **Training programme** — build a 1–52 week programme from your routines, one per weekday,
  starting on the Monday of its start week. The active programme shows its week, sessions done
  and this week's planned days with **Start**; a workout saved on a planned date from that
  routine marks the day done. One programme is active at a time, and deleting a routine
  removes its planned days (and a programme left with none).
- **Plate maths and warm-ups** — barbell exercises have a panel that rounds a target down to
  plates you can load and shows the per-side stack, the shortfall when the rack cannot hit the
  number, and a 40/60/80% warm-up ramp at 5/3/1 reps. Dumbbell loads are labelled total kg;
  bodyweight, cable and machine moves hide the panel, and a custom move hides it until its
  name matches the library. Metric 20 kg, metric with
  microplates and imperial 45 lb bars are built in; the session stays in kilograms.
- **Routine check-in** — Progress shows each exercise in a saved routine with the final set
  from its latest session and the change in load and reps from the session before. Switch
  between saved routines; a skipped exercise compares with its own last session.
- **Weekly sets by muscle** — Progress totals the last seven days of working sets and
  tonnage for chest, back, shoulders, arms, legs, glutes, core and unknown exercises, and
  states the common 10–20 sets-per-muscle range as information. Each set counts once for
  the exercise’s primary muscle, so the number is a floor, not an estimate of secondary work.
- **Meal planning** — plan recipes and single foods across a seven-day strip, log a whole day
  at once, and get a shopping list that aggregates recipe ingredients and single-food grams
  for the week. **Saved weeks** keeps named copies of a planned week and applies one to any
  calendar week, on the same weekdays, adding to or replacing that week's plan without
  touching the diary.
- **Vitals and measurements** — optional waist, hips, chest, arm, thigh, body fat, resting
  heart rate, blood pressure, sleep, blood glucose and blood ketones check-ins in Progress.
  Weight shows a dashed goal line and a progress line when a goal weight is set; each
  measurement tile and the body-fat tile show a 30-day change, and the Measurements card has
  metric chips with a 90-day chart. These are manual values, not a meter or wearable
  connection.
- **Micronutrients** — sodium, total sugars and saturated fat for 337 of the 448 starter foods,
  plus 25 extra vitamins and minerals (calcium, iron, potassium, magnesium, zinc, phosphorus,
  copper, manganese, selenium, vitamins A, C, D, E, K, thiamin, riboflavin, niacin, vitamin B6,
  B12 and folate, pantothenic acid, biotin, choline, iodine and chloride) for 314. Optional
  fields on custom foods, import columns and a 39-column CSV journal, a 7- or 30-day report
  with averages, reference or custom per-nutrient targets, coverage, top sources and a
  transparent micronutrient-density score, and a 30- or 90-day single-nutrient trend with a
  target line and honest gaps. Biotin, iodine and chloride come only from labels and imports
  because SR Legacy has no rows for them. Only foods with a value count; unknown is shown as
  unknown, never zero.
- **Product and menu import** — add packaged foods or menu items as custom foods from a
  local CSV or JSON file. Values are entered per serving and stored per 100 g; an optional
  barcode links the code for offline scanning. A kJ energy value is converted to kcal,
  explicit zeros are kept and blanks stay unknown. Rows are validated with a preview before
  writing, duplicate barcodes and custom foods with the same name and serving size are
  skipped, and starter foods are never overwritten. Ready rows save and link barcodes in one
  commit.
- **Recipe import and export** — add recipes from a local CSV or JSON file whose ingredients
  match starter or custom foods by id or exact name. The sheet previews ready recipes,
  duplicate names, skipped recipes and skipped rows; bad grams, unknown ingredients and names
  already saved are listed and skipped, repeated names inside one file import separately, and
  ready recipes save in one commit. Limits are 2,000 recipes, 200 ingredients each, 5,000 CSV
  rows and 2 MB. Imported recipes start as not coach-checked. **Export recipes** writes a
  portable JSON file with food ids and names; on another device a missing custom food is
  listed as a skipped ingredient. Nothing is fetched from a web page.
- **Health CSV import** — bring weight, body fat, resting heart rate, blood pressure, sleep,
  glucose and ketones from a local health CSV file. The preview lists ready dates, skipped
  rows and existing values that will be kept; an existing weigh-in is skipped and a vital
  fills only an empty field on that date. Ready rows apply in one commit. Nothing is
  uploaded and no wearable is connected.
- **Micronutrient density score** — the nutrient report shows a score out of 100 with its
  formula and coverage beside it. It scores the 25 extra vitamins and minerals on a
  2,000 kcal scale, caps each at 100%, excludes missing nutrients and waits for at least
  3 logged days and 3 nutrients with data.
- **Adaptive target suggestion** — when the maintenance estimate exists and the current
  calorie target is at least 150 kcal away from the goal-adjusted suggestion, Progress shows
  a suggested calorie and macro target with the numbers behind it. Intake floors and the
  6,000 kcal ceiling apply. Nothing changes until you tap **Use suggested target**.
- **Body and weekly review** — waist, hips, chest, arm and thigh check-ins, weekly adherence,
  training, water and fasting review, plus a maintenance estimate that appears only after
  enough logged days and weigh-ins. Measurements and journal data export to CSV.
- **Weight** — log, trend line and weekly rate.
- **Progress** — 7- or 30-day energy bars against target, weight trend, macro and nutrient
  averages with a full 7- or 30-day nutrient report and a 30- or 90-day single-nutrient trend,
  a logging streak, a 10-week consistency
  grid, local-only progress photos, and a printable weekly report with dates, adherence,
  training, weight change and notes.
- **Insights** — eight local rules over your own log: calorie adherence, protein, fibre,
  weekend drift, logging consistency, a flat weight against intake, training frequency and
  resting heart rate. Each one states the numbers behind it, stays silent until there is
  enough evidence, and runs as pure arithmetic — no model, no upload.
- **Goal presets** — start from maintain, cut 15%, lean bulk 10%, high protein or custom
  targets, with the calorie and macro effect of each choice shown before it is applied. Custom
  targets set calories, protein, carbs, fat and fibre together. A preset is a starting point;
  the manual fields stay editable.
- **Targets and counting** — Mifflin–St Jeor resting energy, activity factor and goal rate,
  with a manual override. An optional goal weight adds a projected date from your observed
  weekly trend, and says so plainly when the trend is flat or moving away. Protein 2.0 g/kg
  when cutting, 1.8 g/kg otherwise; fat floored at 0.7 g/kg; carbohydrate fills the remainder.
  Switch to net carbs (fibre subtracted) or stop crediting exercise to the calorie budget
  from Settings. A weekly budget mode adds a rolling seven-day balance on Today and Progress;
  the window is capped at one week. The palette follows the system light/dark preference by
  default, with a manual override in Settings.
- **Portability and data safety** — full JSON export and import, with a merge option that
  adds new entries, keeps the newest copy of a conflicting id and never duplicates a record;
  plus a single CSV journal for food, weight, water, measurements, vitals, notes, strength,
  cardio and fasts. An optional automatic folder backup is read back and verified after every
  write; Today warns when it fails, is paused, is locked or is stale; destructive actions
  write a safety copy first when a folder is connected; and Settings can restore, clean old
  files and encrypt the folder.
  **Save backup** uses the phone share sheet on iPhone Safari and downloads the file on
  Firefox, where folder access is unavailable. The [backup and data safety](#backup-and-data-safety) section has the full
  rules. Fuel asks the browser for persistent storage and reports how much it uses. After 30
  days without a JSON backup, Today offers a one-tap backup you can dismiss.
  A tracker diary import takes a MyFitnessPal, Cronometer or generic CSV, previews the rows,
  dates and calories, and writes snapshot meals without a catalog lookup; a repeated file is
  skipped on date, meal, name and calories, while two identical items inside one file are
  kept. Local product and health CSV/JSON imports are described above. Metric or imperial.
  Erase whenever you want.

## Backup and data safety

The diary is local data. A backup is the only copy that survives a cleared browser, a lost
phone or a failed device, so Fuel treats backup state as part of the product rather than a
setting nobody opens.

- **Verified automatic backup.** Choose a folder once in Settings → Data. After a change,
  Fuel writes or replaces `fuel-YYYY-MM-DD.json`, reads the exact file back, and compares it
  with the snapshot it wrote; encrypted files are decrypted and compared. Settings shows
  **Verified** with the time, size and entry count. A write that cannot be read back is a
  failure, not a success.
- **Today warning.** A quiet notice appears when the last backup failed, when the browser
  needs the folder reconnected, when encrypted backups are locked, or when the last write is
  three or more days old. It has **Export JSON** and **Settings** links and replaces the
  30-day nudge while visible.
- **Safety copies.** When a backup folder is connected, **Erase entries** and **Replace
  everything** write a verified `fuel-YYYY-MM-DD-HHMMSS-before-erase.json` or
  `-before-replace.json` copy first. If that copy fails, the action stops. Both confirmations offer a manual **Download copy**, and
  Replace shows the local record counts it will delete.
- **Restore from folder.** Settings lists the newest 10 `fuel-*.json` files with date and
  size, previews the merge/replace counts, and restores from the same folder. Encrypted files
  ask for their passphrase. **Import backup** still accepts a file from anywhere.
- **Cleanup.** **Clean old backups** is opt-in and confirmed. It keeps the last 30 days, the
  newest file from each older month, the newest file overall, and every safety copy. It shows
  the folder file count and size before deleting anything.
- **Encryption.** Automatic backups can be encrypted with a passphrase of at least 8
  characters. PBKDF2-SHA256 derives the key and AES-GCM encrypts the file; the envelope still
  identifies itself as an encrypted Fuel backup. The passphrase is kept in memory for the
  visit only, so a reload locks the folder until **Unlock**. A lost passphrase means the
  encrypted files cannot be read. **Save backup** and **Export JSON** stay readable and plain.
- **Two tabs.** Before writing, Fuel compares the folder file with the revision this tab last
  saw and uses the Web Locks API where available. A file another tab writes after this tab last
  checked is left in place; this tab stops with an error instead of overwriting it.
- **Browsers without folder access.** iPhone Safari and Firefox do not support
  `showDirectoryPicker`. **Save backup** uses the phone share sheet where files can be shared
  and downloads otherwise. Chrome Android 132+ supports the folder picker. These real-device
  paths are **UNVERIFIED**; the checks are in the
  [development guide](docs/guides/development.md#real-device-checks).
- **Privacy.** The folder and its files stay on the device. Nothing is uploaded. Coach-only
  fields remain out of the portable JSON, as before.

The automatic file is a full, readable JSON copy unless encryption is on. Use a folder whose
other software you trust, and keep a manual export if the history matters. Encryption
protects the file at rest; it cannot recover a forgotten passphrase.

## Screens

The captures below come from a production build in a real Chromium browser, with a seeded
demo week. They are not mockups: same markup, same app CSS, same local database. The dark and
light palettes are the same app; light uses its own token set plus explicit surface overrides,
not a separate build. A capture-only 48 px safety strip, hidden scrollbars and, on some tall
pages, the fixed tab bar were left out; tall pages were stitched at known page offsets and
cropped at card boundaries. The [capture notes](docs/screenshots/README.md) document the
viewports, stitching, data and crop.

<table>
  <tr>
    <td align="center" width="50%"><img src="docs/screenshots/today-mobile.png" alt="Fuel Today on a phone: energy ring and food coach" width="100%"><br><sub><b>Today</b> — budget, macros, coach</sub></td>
    <td align="center" width="50%"><img src="docs/screenshots/train-mobile.png" alt="Fuel Train on a phone: weekly volume and next session" width="100%"><br><sub><b>Train</b> — volume, next session, rest</sub></td>
  </tr>
  <tr>
    <td align="center" width="50%"><img src="docs/screenshots/progress-mobile.png" alt="Fuel Progress on a phone: weekly review and one change" width="100%"><br><sub><b>Progress</b> — review and one change</sub></td>
    <td align="center" width="50%"><img src="docs/screenshots/settings-mobile.png" alt="Fuel Settings on a phone: calculated daily target and profile details" width="100%"><br><sub><b>Settings</b> — targets you can inspect</sub></td>
  </tr>
</table>

<table>
  <tr>
    <td align="center" width="50%"><img src="docs/screenshots/plan-mobile.png" alt="Fuel Plan on a phone: a week strip, planned recipes and the shopping list" width="100%"><br><sub><b>Plan</b> — week strip, recipes, shopping list</sub></td>
    <td align="center" width="50%"><img src="docs/screenshots/food-search-mobile.png" alt="Food search sheet with chicken results" width="100%"><br><sub><b>Food search</b> — 448 local foods, typo-tolerant</sub></td>
  </tr>
  <tr>
    <td align="center" width="50%"><img src="docs/screenshots/today-light-mobile.png" alt="Fuel Today in the light palette" width="100%"><br><sub><b>Light palette</b> — same layout, readable ink</sub></td>
    <td align="center" width="50%"><img src="docs/screenshots/today-light-desktop.png" alt="Fuel Today in light theme on desktop with the rail" width="100%"><br><sub><b>Desktop rail</b> — Today at 1280 px</sub></td>
  </tr>
</table>

## How Fuel was made

Fuel began with a deliberately awkward question: why does a food diary need an account, a
network round trip, a 300 MB download and a spinner to add an apple?

The answer is usually not the food database or the maths. It is the shape of the product:
a client-server app that treats the phone as a thin terminal. Fuel was built the other way
around — the phone owns the diary, the maths runs locally, and the network is optional after
the first visit. That one decision explains most of the rest of the codebase.

### 1. Start with the arithmetic, not the screens

The first piece was pure TypeScript: Mifflin–St Jeor resting energy, activity factors, goal
rates, macro floors, MET burn, weekly balance, weight trends and date keys. No DOM, no
storage, no framework. Those functions are still pure and still covered by the first tests,
which means the product can explain a number instead of merely displaying it.

### 2. Make the daily screen feel like one object

Today is the only eager view. It has to answer four questions in one glance: how much is
left, what did I eat, what did I train, and what should I eat next? The energy ring, macro
bars, meals, water, fasting, training credit and weight all share one budget. The visual
language followed from that: near-black surfaces, one lime accent, tabular numerals and no
images in the interface. A number should be the loudest thing on the screen.

### 3. Put the food table on the device

A local tracker is only useful if search is instant and works offline. The starter table is
448 curated whole foods with household portions. A pair-bucket index turns a query into a
scan of a few dozen rows; a thin bucket widens, and only a zero-result query gets one bounded
edit-distance pass plus a synonym map. That is why `chikn`, `yoghurt` and `coke` resolve
without a server. The same table feeds recipes, plates, the coach and the shopping list.

### 4. Treat persistence as a product feature

The diary is written to IndexedDB and mirrored synchronously to `localStorage`, so a warm
launch paints before the database opens and a killed tab does not take the last entry with
it. Saves are debounced and flushed on `pagehide` and `visibilitychange`. JSON export, or the
optional automatic folder copy, is the real backup; CSV is the escape hatch. The import path
is deliberately conservative: merge by id, keep the newest copy, never duplicate a record,
and validate before writing.

### 5. Split the routes, then make the shell survive updates

Today stayed eager; Plan, Train, Progress, Settings and every sheet became dynamic imports
warmed on pointer/focus intent. The startup bundle fell from 315 KB to 193.1 KB. The service
worker precaches the shell and every core route, but deliberately leaves the 454 KB barcode
decoder out until the first camera scan. Updates were the hard part: a new worker must not
strand an open tab that has not visited every route yet. The worker waits for the last Fuel
window to close, and the page offers a one-tap Reload only after the new worker is active.

### 6. Add judgement, not magic

The food coach is the most opinionated feature and the most constrained. Restrictions are
resolved fail-closed: unknown ingredients, “may contain” labels and unchecked imported
recipes never become suggestions. A local safety gate blocks under-18s, medical-caution
profiles, underweight fat-loss goals and targets below the intake floor. The weekly review
offers one small change from the last completed Monday–Sunday week and never edits a target,
a diary row or a habit. There is no model and no upload; it is arithmetic with a clear reason.

### 7. Polish, measure, then cut

The last pass was not about adding features. It was about making the existing ones legible:
keyboard focus, 320 px layouts, reduced motion, the light palette, a waiting-update path,
empty states, and honest “unknown” values for nutrients. Performance claims were measured
rather than assumed — including the ones that did **not** improve. Launch time was not a
reliable win after route splitting; the startup bytes and parse work were. The README says
so, and the benchmark says so too.

### Decisions that shaped the build

| Decision | Why |
| --- | --- |
| Vanilla TypeScript, no UI framework | A food diary does not need a virtual DOM; the startup budget belongs to the user |
| One CSS file with tokens | The light/dark swap is a variable change, not a second stylesheet |
| Local-first, no account | Privacy is a product property, not a setting; export is the backup, with an optional local folder copy |
| A curated local food table | Instant, offline and explainable beats a branded catalog that needs a server |
| Route and sheet splitting | Today is the product; everything else can arrive on intent |
| Pure functions for maths and rules | Testable, explainable, and reusable by a future on-device model |
| A native PWA, not a wrapper | One build, no store review, full-screen install and real offline behaviour |
| Fail-closed coach rules | A suggestion that cannot prove its ingredients is worse than no suggestion |

### What was hard

- **Per-meal budgets versus the daily ring.** The ring must stay the total while each meal
  shows its own share. The split is computed from the daily budget, including exercise
  credit, with the rounding remainder assigned to the largest share.
- **Snapshots versus references.** A logged entry stores the nutrition it had at the time;
  a recipe stores ingredients and derives nutrition on read. Both choices protect history,
  but they solve different problems.
- **Offline updates.** Serve navigations from the network and keep the cached shell as the
  fallback, so nobody is pinned to a build the server has replaced; never let a new worker
  take over while another tab still needs the old chunks.
- **Search that stays fast as the table grows.** The index must cover mid-word matches and
  abbreviations without scanning every food on the common path.
- **A light theme that is actually light.** The first pass left several dark insets under
  light ink. The polish pass found them in screenshots, not in a unit test; the fix is a
  set of explicit light-theme surfaces plus a documented screenshot check.

### What is deliberately absent

No cloud sync, no account system, no hosted branded product catalog, no native wrapper and no AI.
Those are not unfinished corners; they are the boundaries that keep the app local, small and
honest. The [long-form build notes](docs/guides/how-fuel-was-built.md) cover the trade-offs,
the measurements that disappointed me, and the parts that remain unverified.

## Why it is fast and light

| Decision | Effect |
| --- | --- |
| No UI framework, no virtual DOM | 262.0 KB startup JS before compression (75.8 KB gzip) |
| Route and sheet splitting | Plan/Train/Progress/Settings and every sheet load on demand; Today stays eager |
| No webfonts, no UI images, no icon font | first paint needs no extra requests |
| In-memory state, write-behind IndexedDB | a log action never waits for disk |
| Mirror first, IndexedDB second | a warm start paints without waiting for the database |
| Two-letter bucketed search with a widening fallback | **0.008 ms** over 448 foods; **0.12 ms** over a synthetic 10,000-food index |
| Derived recipe nutrition, cached per food set | 0.0002 ms for a three-ingredient recipe |
| Canvas charts at device pixel ratio | no chart library, redraw only on resize |
| Hand-written CSS, one file | 76.8 KB before compression (14.3 KB gzip) |
| Lazy 1D barcode decoder | 454 KB / 117 KB gzip, fetched only without BarcodeDetector, on the first scanner use |
| Static build + service worker | instant launch and offline use after the first visit |

The v2.5.0 main entry is 262.00 KB (75.81 KB gzip) and the CSS is 76.79 KB (14.27 KB
gzip); the Settings chunk is 101.08 KB (27.62 KB gzip), the Progress chunk is 74.19 KB
(22.32 KB gzip), the Train chunk is 49.90 KB (14.24 KB gzip), the Plan chunk is
17.75 KB (5.57 KB gzip), the scan chunk is 6.88 KB (2.93 KB gzip), the foods chunk is
20.07 KB (6.68 KB gzip), and the micronutrient-target sheet is 9.05 KB (3.59 KB gzip).
The installed offline core is 791.6 KB and the whole build is 1,245.9 KB, including the
optional 454.4 KB barcode decoder. The launch and memory timings remain from the 2.3.0
split.

Measured on the development machine with `npm run bench` (Bun 1.4, Windows):

```
Starter index (448 foods)            0.008 ms median · 0.012 ms p95
Synthetic index (10,000 foods)       0.12 ms per query
Recipe nutrition (3 ingredients)     0.0002 ms
Target calculation (Mifflin–St Jeor) 0.0001 ms
Portion scaling                      0.0000 ms
```

The index buckets every two-letter pair in a word, so a query scans a few dozen rows instead
of all of them, and mid-word matches (`ana` → banana) do not disappear as the table grows.
Thin buckets still widen to one full scan, which covers fuzzy abbreviations (`chkbrst`), and
a query that finds nothing gets one extra bounded pass at one edit per term plus a small
synonym map. The common path never runs that pass. On the 10,000-food index a query takes
**0.12 ms**; at 448 foods it is 0.008 ms.

### First render

Production build, this machine, measured with the Performance API on a benchmark diary with
**4,380 entries**, 104 weigh-ins and 156 workouts:

| Measure | Before the split | After the split |
| --- | --- | --- |
| Startup JavaScript | 315 KB · 92 KB gzip | **193.1 KB · 60.6 KB gzip** |
| First-screen JS + CSS | 381 KB · 105 KB gzip | **269.0 KB · 74.7 KB gzip** |
| Installed offline core | 446 KB | **643.7 KB** |
| Entire production build | 900 KB | 1,098.0 KB |

The startup bundle is **1.63× smaller** and the first screen needs 30% fewer raw bytes. A
clean mirror skips the migration pass on a warm launch; an older mirror migrates and
upgrades itself once, then takes the fast path on the next launch.
Launch time was **not** a reliable win on this machine: warm `fuel-ready` samples ranged from
about 22 to 75 ms before and after, because browser and service-worker startup is a large
fixed share and only about 18 ms is app work (evaluate the bundle, read the mirror, hydrate,
build the screen). This is a byte and parse reduction, not a measured 2.5× launch speedup.

Nor did the split halve installed bytes: the core was 446 KB before and is 791.6 KB now,
because every lazy screen is still cached once it has been visited. The win is startup parse
and first paint, not total install. The 454 KB barcode decoder remains outside the install,
so the offline core is 63.5% of the build. Memory did not halve either: on the
4,380-entry benchmark the JS heap stayed in the same 4–8 MB range before and after, with the
entries dominating. These are spot measurements on this machine, not a promised range. The
repeat launch never waits for the database: the mirror is read synchronously and IndexedDB
reconciles a moment later if it has anything newer.

### Size against the leaders

Store listings and install analyzers, December 2026:

| App | Size |
| --- | --- |
| MyFitnessPal, iOS App Store listing | 362.4 MB |
| MyFitnessPal, installed (Bitrise Size Analyzer) | 307.6 MB |
| Cronometer, iOS App Store listing | 164.9 MB |
| Cronometer, Android listing | 96 MB |
| **Fuel, entire production build** | **1,245.9 KB** (installed core 791.6 KB + optional lazy scanner 454.4 KB) |

The whole app — HTML, CSS, JS, five icons, manifest and service worker — is 1,245.9 KB.
The **installed offline core is 791.6 KB, 63.5% of the build**: every screen works offline once
the cache has installed, while the 454 KB barcode decoder is left out until the first camera
scan. Against MyFitnessPal's installed size the whole build is roughly **247×** less
storage; the compressed first load is about **90 KB**, plus **117 KB** only on the first
camera scan in a browser without BarcodeDetector. The built-output test caps the installed core at
1,000,000 bytes and the optional barcode decoder at 500,000 bytes; the full build is larger
than 1 MB because it contains both.

That is a real difference in kind, not a benchmark trick: there is no framework runtime and
no image assets in the interface. The only network work is loading the app, checking for an
updated service-worker build, the optional scanner decoder, and a barcode lookup that you
start yourself.

## Stack

- **Vite 7 + TypeScript**, strict mode. No UI framework; one lazily loaded barcode dependency.
- **Vanilla DOM** with targeted re-renders. One view re-renders at a time; the search field
  lives outside the body that changes, so typing never loses focus.
- **IndexedDB** for persistence, mirrored to `localStorage` as a safety net. Saves are
  debounced and flushed on `pagehide`/`visibilitychange`. On boot the mirror paints first
  and IndexedDB replaces it only if it holds a newer snapshot.
- **Route and sheet splitting**: Today is the only eager view. Plan, Train, Progress,
  Settings and every sheet are dynamic imports, warmed on pointer/focus intent and cached
  after first use. The startup bundle drops from 315 KB to 165 KB.
- **Service worker**: a navigation goes to the network first and falls back to the cached
  shell, so a returning visitor can never be pinned to chunk names a later deploy no longer
  serves. A new build installs its own cache and waits for open pages to close before taking
  over, so an old page never loses chunks it has not visited yet; a waiting update offers a
  one-tap Reload. Install reads `asset-manifest.json` and precaches the shell plus every core
  screen chunk; if that manifest cannot be read the install fails and the previous worker
  stays live. The shell is cached at `/`, never `/index.html`: the host redirects that path,
  and a redirected response can neither be precached nor answer a navigation. The optional
  scanner is excluded, and an offline navigation with no usable shell gets a small offline
  page instead of the browser's own network-error screen. Cache matches ignore `Vary: Origin`
  — Vite's preview sends it, while a module import sends an Origin header, and without that
  the offline route would miss its precached chunk.
- **Search** is a prepared index with two-character pair buckets. Nothing is fetched and
  the common path never fuzzy-scans; a thin bucket widens, and only a zero-result query gets
  one bounded edit pass plus the synonym map.
- **`<dialog>`** for sheets: native focus trapping and modal semantics, styled as a bottom
  sheet on phones and a panel on desktop. Cleanup is synchronous and self-healing because
  some embedded Chromium builds never dispatch the `close` event.
- **Canvas** for charts; **no** chart library.
- **Hand-rolled PNG encoder** (`scripts/make-icons.mjs`) so the app icons are generated from
  code instead of checked-in binaries.

## Run it

```bash
npm install
npm run dev -- --host 127.0.0.1   # http://127.0.0.1:5173
npm run build                     # type-check, then production build into dist/
npm test                          # 663 unit tests (Bun test runner)
npm run bench                     # engine benchmark (needs Bun)
npm run icons                     # regenerate PWA icons
```

Production output is static: serve `dist/` from any static host. The service worker is
registered only in production builds, so development never serves stale assets.

### Install on a phone

- **Android / Chrome** — menu ⋮ → *Add to Home screen*. Chrome may offer an install button
  (the app listens for `beforeinstallprompt`).
- **iPhone / iPad / Safari** — Share → *Add to Home Screen*.

Once installed it runs full screen, opens from the cached shell when the network is slow, and
works with no connection.

## Guides

The README is the tour. These are the manuals, for people who want the whole workflow or
want to change the code.

| Guide | What it covers |
| --- | --- |
| [Using Fuel](docs/guides/using-fuel.md) | Install, onboarding, logging, portions, barcodes, recipes, plates, planning, training, progress, backups and troubleshooting |
| [How Fuel was built](docs/guides/how-fuel-was-built.md) | The full build story: constraints, phases, architecture decisions, performance work, hard bugs and what is still unverified |
| [Developing Fuel](docs/guides/development.md) | Local setup, scripts, state flow, persistence, adding routes/sheets/foods, testing, release and deployment |
| [Parity with Cronometer and MyFitnessPal](docs/parity.md) | What is done, what is partial, what is a deliberate difference and what remains |
| [Changelog](CHANGELOG.md) | What changed in each release |

## Architecture

```
index.html                 app shell, inline boot styles, PWA meta
public/theme-init.js       pre-paint theme restore (kept outside the module graph)
src/main.ts                boot, shell, tab routing, global actions
src/ui/routes.ts           route names, validation and intent preloads
src/ui/actions.ts          lazy sheet entry points and one-dialog guard
src/styles.css             complete design system and responsive layout
src/views/today.ts         energy ring, macros, meals, water, fasting, training, weight, backup warning
src/views/plan.ts          seven-day recipe and food planner and live shopping list
src/views/train.ts         strength sessions, edit controls, volume, PRs and cardio
src/views/progress.ts      charts, weekly review, measurements, consistency grid
src/views/settings.ts      targets, habits, custom foods, backup restore/cleanup/encryption, import, install
src/ui/sheets/food.ts      search, portions, quick calories, entry editing
src/lib/product-lookup.ts  optional Open Food Facts lookup and product mapping
src/ui/sheets/scan.ts      camera, typed barcode and label-form handoff
src/ui/recipe-builder.ts   inline recipe draft, ingredients, keyboard flow
src/ui/sheets/recipeTrust.ts legacy recipe coach check, local tags and confirmation
src/ui/sheets/activity.ts  MET activity picker and duration
src/ui/sheets/strength.ts  strength builder and in-place edit sheet, sets/reps/load
src/ui/sheets/exercise-history.ts per-lift history sheet and trend line
src/ui/sheets/plan.ts      recipe and food picker for a planned meal
src/ui/sheets/product-import.ts product and menu import sheet
src/ui/sheets/health-import.ts health CSV import sheet
src/ui/sheets/recipe-import.ts recipe CSV/JSON import sheet with preview and skips
src/ui/sheets/measurement.ts body check-in form
src/ui/sheets/vitals.ts    body fat, heart rate, blood pressure, sleep, glucose and ketone check-in
src/lib/nutrients.ts      7/30-day nutrient report, density score and US reference intakes
src/lib/adaptive-target.ts maintenance-based target suggestion (pure)
src/lib/product-import.ts  product/menu CSV and JSON import, per-serving conversion (pure)
src/lib/recipe-import.ts   recipe CSV/JSON parsing, matching, preview plan and limits (pure)
src/lib/recipe-export.ts   portable recipe JSON, no coach trust (pure)
src/lib/health-import.ts   health CSV parsing, validation and merge plan (pure)
src/lib/csv.ts             shared CSV parsing for tracker, product, health and recipe imports (pure)
src/lib/goal-presets.ts   maintain, cut, lean bulk, high protein and custom targets
src/lib/photos.ts         IndexedDB progress photos, downscale and encode
src/lib/streaks.ts        current, best and monthly logging streaks
src/lib/multi-day.ts      next-seven-days window and multi-select helpers
src/ui/sheets/nutrients.ts full nutrient report sheet
src/ui/sheets/micro-targets.ts optional daily targets for the 25 extra nutrients
src/ui/sheets/plan-weeks.ts saved weeks sheet
src/ui/sheets/programme.ts programme builder sheet
src/ui/sheets/goals.ts    goal preset picker
src/ui/sheets/photos.ts   local progress photo gallery
src/ui/sheets/streaks.ts  streak heat strip and stats
src/ui/sheets/note.ts      one short daily note
src/ui/sheets/foods.ts     custom food creation, editing and deletion
src/ui/sheets/plate.ts     named plates, meal choice and one-tap logging
src/ui/sheets/weight.ts    weigh-in and recent history
src/ui/sheets/onboarding.ts first-run setup
src/ui/profile-form.ts     shared profile/goal editor and target summary
src/ui/charts.ts           canvas energy bars and weight line
src/ui/dom.ts              icons, toasts, modal sheet, confirm dialog
src/lib/store.ts           state, selectors, mutations, derived recipes, coach persistence, demo content
src/lib/db.ts              IndexedDB + localStorage persistence, sync mirror read, persistence request
src/lib/backup.ts          backup-age rule for the reminder (pure)
src/lib/barcode.ts         barcode checksum, link and scan helpers (pure)
src/lib/checkin.ts         routine check-in rows and change labels (pure)
src/lib/import-csv.ts      tracker CSV parsing and row validation (pure)
src/lib/insights.ts        eight local insight rules over logged data (pure)
src/lib/journal.ts         CSV journal rows and formula neutralisation (pure)
src/lib/rest.ts            rest countdown persisted across tabs (pure clock maths)
src/lib/exercise-history.ts per-lift rows, top set, estimate and trend (pure)
src/lib/theme.ts           system/dark/light appearance preference
src/lib/version.ts         user-visible release version, asserted against package.json
src/lib/export.ts          JSON/CSV downloads, phone share and the backup timestamp
src/lib/auto-backup.ts      folder backup schedule, verified writes, safety copies, restore, cleanup, encryption state
src/lib/backup-folder.ts    File System Access names, read/write/verify, listing and cleanup plan
src/lib/backup-crypto.ts    PBKDF2-SHA256 + AES-GCM backup envelope
src/lib/backup-health.ts    pure warning selector for failed, paused, stale and locked backups
src/lib/backup-import.ts   bounded, testable backup file parsing
src/lib/nutrition.ts       BMR/TDEE, macro targets, MET burn (pure)
src/lib/plates.ts          plate rounding and warm-up ramp maths (pure)
src/lib/recipes.ts         ingredient maths, per-serving Food derivation (pure)
src/lib/coach/restrictions.ts restriction registry resolution, recipes/plates, fail-closed filters (pure)
src/lib/coach/safety.ts    age, medical, BMI, floor and loss-rate safety gate (pure)
src/lib/coach/whatFits.ts  candidate builder, typed blocks, budget fit and ranking (pure)
src/lib/coach/blockedSummary.ts  reason-aware summary for hidden recipes and plates (pure)
src/lib/coach/weeklyReview.ts completed-week signals and the one-change rule set (pure)
src/lib/coach/rebuild.ts   legacy recipe ingredient audit for the rebuild flow (pure)
src/lib/search.ts          pair index, scoring, widening, one-edit fallback, synonyms (pure)
src/lib/date.ts            local-time date keys and labels
src/lib/format.ts          number/unit formatting
src/lib/perf.ts            real latency samples for the diagnostics panel
src/lib/install.ts         install prompt capture and standalone detection
src/lib/trend.ts           pure weight-trend maths with a two-weigh-in rule
src/lib/volume.ts          muscle mapping and weekly set totals (pure)
src/lib/programme.ts       programme status, week progress and day marks (pure)
src/lib/body-progress.ts   30-day body changes and goal progress (pure)
src/data/foods.ts          448-item curated food database, per 100 g, with household portions
src/data/foodRestrictions.ts curated tags and the single/composite coverage gate
src/data/activities.ts     MET table
src/data/exercises.ts      strength library with equipment, volume, personal bests (pure)
scripts/bench.ts           engine benchmark with assertions
scripts/sw-version.mjs     build-derived service-worker cache name
scripts/make-icons.mjs     dependency-free PNG icon generator
tests/core.test.ts         dates, targets, units, trends, recipes, snapshots, import safety, search
tests/complete.test.ts     v2 migration, water, fasting, notes, vitals, copy, plans, strength, custom foods, maintenance
tests/built-output.test.ts built shell, lazy routes, scanner exclusion and the payload guard
tests/checkin.test.ts      routine check-in latest/previous sets, matching and empty rows
tests/import-csv.test.ts   tracker CSV delimiters, dates, units, rejected rows and re-import
tests/product-import.test.ts product/menu CSV and JSON import, kJ, zeros, duplicates, links and batch saves
tests/plan-any-food.test.ts single-food plans, migration, logging, shopping list and typo search
tests/adaptive-target.test.ts adaptive target thresholds, floors and goal directions
tests/health-import.test.ts health CSV parsing, units, ranges, existing-data merge and batch saves
tests/food-form.test.ts     custom-food label form blank versus explicit-zero fields
tests/plan-weeks.test.ts   saved weeks: save, apply, replace, skip, undo, cap, migration, merge, sheet
tests/programme.test.ts    programme status, builder store, migration, merge, sheet and Train card
tests/body-progress.test.ts body-change windows, goal progress, goal line chart and Progress view
tests/recipe-import.test.ts recipe CSV/JSON import, matching, limits, export round trip, store action and sheet
tests/plates.test.ts       plate rounding, shortfall and warm-up ramps in three racks
tests/routines.test.ts     routine save, copy independence, rename, recency, delete and merge
tests/scan.test.ts         barcode validation, scanner fallback and media mocks
tests/service-worker.test.ts built shell, cache version and the offline list
tests/shipped.test.ts      shipped source and version consistency
tests/volume.test.ts       muscle mapping, weekly set windows and volume bands
tests/insights.test.ts     insight rules, their numbers and their sample guards
tests/coach.test.ts        coverage gate, fail-closed resolution, recipes/plates, safety and What fits
tests/coach-phase-two.test.ts weekly one-change review, decisions and the legacy recipe rebuild
tests/actions.test.ts      lazy sheet loading, duplicate guard and onboarding race
tests/mirror.test.ts       clean mirror fast path, legacy fallback and one-time upgrade
tests/routes.test.ts       tab validation and harmless no-op preloads
tests/sw-version.test.ts   CSS, shell and order sensitivity of the cache name
  tests/auto-backup.test.ts  dated names, exact read-back, aborts, encryption failure, stale-tab conflict, safety copies, folder restore and cleanup deletion
tests/backup-folder.test.ts names, verification, listing, cleanup plan, newer check and lock
tests/backup-crypto.test.ts encryption round trip, wrong passphrase, tamper and envelope checks
tests/backup-health.test.ts failed, paused, stale and locked warning selection
tests/today-backup-warning.test.ts Today warning kinds, nudge suppression, export and Settings links
tests/exercise-history.test.ts ten-session window, top set, estimate, volume and trend
tests/exercise-history-sheet.test.ts requested lift, selector and rendered history
tests/exercise-equipment.test.ts library equipment coverage and id/name resolution
tests/strength-sheet.test.ts validation, reorder focus and equipment-gated plate panel
tests/training-edit.test.ts in-place update rules, burn recompute and empty-edit refusal
tests/train-edit-flow.test.ts Train Edit button through save for a workout and a routine
tests/backup-import.test.ts wrapped/bare backups, malformed files and the size ceiling
tests/sites-worker.test.ts security and revalidation headers on the Sites worker
tests/production-assets.test.ts manifest, icon files and no-inline-script shell
```

### Data model

```ts
Exercise         { id, name, group, equipment: barbell | dumbbell | cable | machine | bodyweight }
Entry            { id, date, meal, name, foodId?, grams?, kcal, p, c, f, fiber,
                   sugar?, satFat?, sodium?, at }
Workout          { id, date, name, minutes, kcal }
StrengthSession  { id, date, name, minutes, kcal, exercises: [{ id, name, sets: [{ reps, kg }] }], templateId?, at }
StrengthTemplate { id, name, exercises: [{ id, name, sets: [{ reps, kg }] }], createdAt, at }
Weight           { date, kg, profileBefore? }
Water            { date, ml }
Fast             { id, start, end?, goalHours }
Measurement      { date, waist?, hips?, chest?, arm?, thigh? }
VitalLog         { date, bodyFat?, restingHr?, systolic?, diastolic?, sleepHours? }
DailyNote        { date, text, at }
PlannedMeal      { id, date, meal, recipeId?, foodId?, servings }
PlanWeek         { id, name, items: [{ day, meal, recipeId?, foodId?, servings }], createdAt, at }
Programme        { id, name, start, weeks, days: [{ weekday, routineId }], active, createdAt, at }
Recipe           { id, name, servings, ingredients: [{ foodId, grams }], createdAt,
                   restrictionTrust?: 'complete' | 'unknown' }
Plate            { id, name, items: [{ name, foodId?, grams?, kcal, p, c, f, fiber,
                   sugar?, satFat?, sodium? }], createdAt, at }
Profile          { sex, age, heightCm, weightKg, activity, goal, rateKgPerWeek, units, goalWeightKg? }
Settings         { profile, manual, manualTargets, microTargets, habits: { waterMl, fastHours, netCarbs,
                   exerciseCredit, mealSplit, budgetMode }, coach: { status, restrictions,
                   medicalCaution, overrides, review?: { week, code, decision, basis? } } }
State            { version, entries, workouts, weights, water, fasts, strength, templates,
                   programmes, measurements, vitals, notes, plan, planWeeks, barcodes, plates,
                   favorites, customFoods, recipes, portions, lastExportAt, settings, onboarded }
```

Dates are local-time `YYYY-MM-DD` keys, so "today" means the user's today. Macros and known
micros are snapshotted onto each entry when it is logged, so editing a food later never
rewrites history. A plate is the same idea at meal scale: it stores the rows it held, not a
reference that can change.
Recipes store their ingredients, not copied macros: the per-100 g food and the per-serving
portion are derived on read, so every future log follows the ingredient values.

## Accuracy

- Resting energy: Mifflin–St Jeor. Activity multipliers 1.2–1.9. One kilogram of fat is
  treated as 7,700 kcal. Intake floors: 1,500 kcal (male), 1,200 kcal (female).
- Exercise: `kcal = MET × 3.5 × kg / 200 × minutes`. Strength sessions use 3.5 MET and the
  session's minutes; the burn is snapshotted when saved.
- Fibre target: 14 g per 1,000 kcal.
- Per-meal budgets split the day's calorie budget (including any exercise credit) by the
  saved percentages, with the rounding remainder going to the largest share.
- The weekly balance is target × 7 minus the last seven days of intake. The rolling window
  is the cap: a deficit cannot be carried forward indefinitely.
- Estimated 1RM uses Epley (`kg × (1 + reps/30)`), with a single rep returned as the weight
  itself rather than adding a fictional 3%.
- Sodium, sugars and saturated fat use USDA FoodData Central SR Legacy reference values per
  100 g for 337 of the 448 starter foods. The 25 extra nutrients use the same source and a
  reviewed name-plus-macro match, with explicit source rows for common foods and composites,
  for 314 of 448. Rows are matched to the SR Legacy description, so a preparation with no
  defensible row stays unknown rather than borrowing another food's numbers; each nutrient is
  divided by the days carrying that nutrient, and the UI states how many entries carried data.
  The 2018-04 SR Legacy release has rows for pantothenic acid (274 foods) and choline (266
  foods) but none for biotin, iodine or chloride, so those three keys come only from labels,
  custom foods and imports. The generator blocks known bad matches instead of publishing a
  confident wrong value.
- Maintenance estimate: average logged intake minus the energy implied by the weight trend,
  shown only after 10 logged days and two weigh-ins spanning at least a week in 28 days.
- Micronutrient-density score: for each of the 25 extra vitamins and minerals with a value
  and target, take the daily average over the days carrying it, divide by the target, scale to
  a 2,000 kcal day with `min(100, (avg / target) / (avgKcal / 2000) × 100)`, then average the
  capped values. It shows only with at least 3 logged days and at least 3 nutrients with data;
  missing nutrients are excluded; sodium, sugars and saturated fat are not scored.
- Adaptive target: with a maintenance estimate and a difference of at least 150 kcal between
  the current target and `maintenance + goal adjustment`, Progress suggests a full target for
  the current goal. The 1,500/1,200 kcal intake floors and the 6,000 kcal ceiling apply.
  Nothing is saved until the user applies it; that writes manual targets and leaves the
  profile alone.
- The food table is a curated starter set of common whole foods at per-100 g values. It is
  not a lab database. Use the label form, with its optional online lookup, or quick calories
  for packaged foods.
- Weight moves for reasons no app can see. Weekly averages are the signal; daily changes are noise.

## Privacy

Apart from loading the app, its local fallback decoder chunk and an online barcode lookup you
start, it makes no network requests: no analytics, fonts, remote scripts or background API
calls. A restrictive Content-Security-Policy allows scripts only from the app and data
requests only to the app and `world.openfoodfacts.org`.
The service worker fetches the shell from the network when it can and falls back to the
installed copy; a new build installs a new versioned cache, so open pages keep the chunks
they started with. The fallback decoder is a
bundled local chunk fetched on demand and never uploads camera frames. There is no account.
An online barcode lookup sends only the barcode. It returns product data that can fill the
label form; saving stays on this device, and Open Food Facts does not receive your diary or
profile. Food-coach restrictions,
local ingredient tags, recipe coach confirmations, weekly review decisions and the
medical-caution flag stay on this device and are omitted from JSON backups and merges. They
are not included in the CSV journal either. A folder backup is optional and stays local; the
manual export is the fallback. Clearing site data deletes everything.

## Known limits and next steps

- **Packaged-food coverage depends on local data and Open Food Facts.** The optional lookup
  covers millions of packaged products, but no database covers every product, homemade meal or
  restaurant dish. A missing product can be added from its label and linked to the code, or
  imported in bulk from a local CSV or JSON product file. The 448 whole foods remain the
  offline starter table; there is no account or hosted catalog.
- **No cloud sync or multi-device.** This is deliberate: the app is local-first. JSON export
  and import are the bridge until a sync layer exists.
- **448 whole foods plus your recipes.** The table is generic (no branded items). Search
  uses two-character prefix buckets, so a
  much larger local table still scans a sliver; a million-row catalog would want a real
  trigram/trie index and a paged UI.
- **Meal planning is a week at a time.** Recipes and single foods can be planned, logged by
  day and added to the shopping list, and a saved week can be applied to another week. Nothing
  repeats automatically and there are no reminders.
- **Micros are partial.** Sodium, total sugars and saturated fat cover 337 of the 448
  starter foods. The 25 extra vitamins and minerals (calcium, iron, potassium, magnesium,
  zinc, phosphorus, copper, manganese, selenium, vitamins A, C, D, E, K, thiamin, riboflavin,
  niacin, vitamin B6, B12 and folate, pantothenic acid, biotin, choline, iodine and chloride)
  cover 314; 134 starter foods have no extra values. Pantothenic acid and choline come from
  SR Legacy (274 and 266 foods); SR Legacy has no biotin, iodine or chloride rows, so those
  three keys come only from labels, custom foods and imports. Composite dishes, regional items
  and branded products without a defensible USDA match stay unknown. Coverage is shown with
  the average, and the density score uses only those 25 nutrients with data. Custom foods,
  product import and recipe import cover the rest of a label.
- **Recipes come from hand entry or a local file.** Import and export use a CSV or JSON file;
  Fuel never fetches a recipe from a web page. Ingredients must match a starter or custom
  food, recipes never contain other recipes, and imported recipes are not coach-checked until
  you confirm them.
- **Progress photos are device-local.** They live in IndexedDB, are not in JSON or automatic
  folder backups, and are deleted by clearing site data. This is deliberate: a photo is
  personal data and is never uploaded.
- **Strength is sets, reps and load.** A programme schedules saved routines by weekday for
  1–52 weeks, without per-set progression tables or exercise media; repeat-last and the rest
  countdown cover the common session. Loads are stored in kilograms and the 1RM is an
  estimate, not a tested max.
- **Vitals are manual or imported.** Body fat, resting heart rate, blood pressure, sleep,
  blood glucose and blood ketones can be typed in or imported from a local CSV; there is no
  meter, wearable or HealthKit sync. They are personal trend markers, not a diagnosis.
- **The food coach is deliberately conservative.** Only plain foods with predictable
  ingredients have curated tags; mixed dishes, branded foods and legacy/imported recipes stay
  unknown until the explicit Coach check confirms every ingredient, and saved plates built
  from them stay out too. The weekly review offers one small change and stores the decision
  only: it never edits a target, and targets change only through the user’s profile, a logged
  weight or a manual target. It is not medical advice.
- **PWA, not a native binary.** Install works from Chrome and Safari; no App Store or Play
  Store wrapper is included. Tauri 2 or Capacitor could wrap the same build later.
- **Imported/v1 weigh-ins have no saved pre-history baseline.** Deleting the only such
  weigh-in keeps the profile weight used for targets and says so in the confirmation; new
  weigh-ins capture the baseline needed to restore targets on deletion.

### The AI seam (not built)

Nothing in this build is AI. The Insights card is arithmetic over selectors, not a model.
Every read goes through selectors in `store.ts` and every calculation through pure functions
in `nutrition.ts`, so a small on-device model could be added later as a consumer of the same
state — reading today's log and target, writing only suggestions — without touching the UI
or the data model. That work is intentionally absent.

## FAQ

**Do I need an account?** No. Fuel has no sign-up, no profile server and no analytics. The
first-run sheet asks for the numbers needed to calculate a target, and that is it.

**Does it sync between devices?** Not by itself. Export a JSON backup on one device and
import it on another; the merge import adds new records and keeps the newest copy of a
conflict without duplicating ids. Cloud sync is deliberately out of scope.

**Does it work offline?** Once the offline cache has installed, yes. Navigations normally come
from the network, so an online launch always gets the current build; with no connection the
cached shell and every core screen are served instead. The barcode decoder is fetched only
when you first open the scanner, so the first scan needs a connection (or a browser with the
native `BarcodeDetector`). A brand-new device with no connection cannot load the app until it
has visited once.

**Where is my data?** In this browser's IndexedDB, with a synchronous `localStorage` mirror
for warm starts and crash recovery. Clearing site data deletes it. In **Settings → Data** you
can choose a local folder once and Fuel will write a dated JSON file there after changes. If
folder access is unavailable or fails, use **Settings → Export JSON** and keep the file
somewhere else; the manual export is the fallback and works in every browser.

**Why only 448 foods?** The offline starter table is a curated set of common whole foods at
per-100 g values. An unknown barcode opens a label form that can fill values from Open Food
Facts for packaged products; custom foods, local product import and quick calories cover
labels, branded products and eating out. Micronutrient values are partial: 337 foods have
sodium, sugars and saturated fat, and 314 have the 25 extra vitamins and minerals. A blank
value is unknown, not zero.

**Can I set my own micronutrient targets?** Yes. **Settings → Micronutrient targets** sets an
optional daily goal for each of the 25 extra vitamins and minerals. Leave a field blank to
use the reference for your age and sex. The nutrient report labels a custom target, and uses
it for the percentage, tone and top-source ranking. These are goals, not medical advice.

**Can I import my own products or health data?** Yes. **Settings → Data → Import products**
reads a local CSV or JSON file and adds custom foods, with optional barcode links.
**Import health CSV** reads weight and vitals from a local CSV into weigh-ins and empty vital
fields; existing values are kept. **Import recipes** reads a local CSV or JSON file of
recipes, matching ingredients to starter or custom foods, and **Export recipes** writes a
portable recipe file. All of them show a preview first and never upload the file.

**Are progress photos in my backup?** No. They stay in this browser's IndexedDB and are not
in JSON exports or automatic folder backups. Clearing site data deletes them. To keep a photo,
use your phone's photo app; Fuel never uploads it.

**Can I scan any product barcode?** You can scan a code. If it is not in your local links,
Fuel opens the custom-food form with the barcode attached. Enter the label values yourself,
or tap **Find it online** to fill a complete match from Open Food Facts. Saving links the
code to the food, so the next scan opens its portion sheet. If there is no match or the label
is incomplete, enter the values yourself or link a food you already have. Only the barcode is
sent, and only when you ask for the lookup.

**Is the food coach medical advice?** No. It is a suggestion tool with fail-closed diet and
allergen rules. It never changes your target and it blocks profiles where a suggestion would
be unsafe. Talk to a qualified professional for medical or dietetic advice.

**Why a PWA instead of an App Store app?** One build, no wrapper, no store review and no
300 MB download. You install it from the browser; it runs full screen and offline. Native
wrappers are possible later without changing the data model.

**Is there AI in it?** No. Insights and the weekly review are arithmetic over selectors. No
model, no API key and no upload. A local model could later consume the same pure functions,
but that work is intentionally absent from this build.

**Why is the first load bigger than the installed core?** The first load includes the shell,
CSS and startup JavaScript; the installed core also includes every lazy route and sheet but
deliberately excludes the 454 KB barcode decoder. See [Why it is fast and light](#why-it-is-fast-and-light)
for the measured numbers.

## Verification

- Three-month roadmap wave: checked in Chromium after the audit fixes. Product and health
  import previews rendered from local test files (1 product ready, 1 skipped; 3 health dates,
  2 weigh-ins, 15 vital values, 6 existing values kept, 0 rows skipped); clicking **Import**
  wrote both files. The custom-food form created a food with explicit zero values and saved
  an edit from 400 to 420 kcal per 100 g. Plan's Foods tab added Banana to breakfast, the
  shopping list showed 118 g, and removing it restored the empty plan. The Nutrients report
  showed the thin-data message with 1 logged day, then 53 / 100 with 7 seeded days and 10 of
  10 nutrients. Progress showed a 2,400 kcal adaptive suggestion (214 below the 2,614 kcal
  estimate); clicking **Use suggested target** wrote manual targets and left the profile
  unchanged. The original seeded local state was restored after the check.
- Nutrient trend: checked in Chromium with the 30/90-day toggle, nutrient switching, target
  line, gaps and coverage text, plus the message for a nutrient with no values.
- Barcode-to-label capture: an unknown code opened the label form with the barcode attached,
  saved a local food and link in Chromium, and the link was still in local state after a
  reload. The optional online prefill and no-match fallback were checked in the same browser.
- Real-device checks: the folder picker, two tabs, iPhone share sheet, Firefox download,
  progress photos, camera scan and photo decode, reload persistence, print and recipe file
  import/export are **UNVERIFIED**. The steps and pass/fail criteria are in the
  [development guide](docs/guides/development.md#real-device-checks).
- `.github/workflows/ci.yml` runs `npm ci`, the production build and the full test suite on
  every push and pull request.
- `npm run build` — TypeScript strict type-check plus production build.
- Release 2.5.0 local checks: the three spec cards pass 663 tests / 15,969 assertions across
  54 files, the strict type check, the production build and the benchmark. The tag is pushed
  to GitHub, and both Sites environments serve the final 2.5.0 build (`index-BQYJ0_C_.js`,
  cache `fuel-b4d781f5e8`) at https://fuel.freebuff.site and
  https://fuel-n81xlm-preview.freebuff.site. Real-device checks remain **UNVERIFIED**.
- Release 2.5.0 deployment: the polish build replaced the first deploy on 19 December 2026.
  Sites preview operation `7d5dc045-2d82-461f-b7cc-c31fc910d6fb` (07:19:40–07:19:42 UTC) and
  production operation `5a62cdc5-4b71-4568-815f-f951726eae42` (07:20:10–07:20:13 UTC)
  succeeded after the earlier pair (`5c3c4783-c32a-4da1-b94b-2f7eb21a2e0c`,
  `d2d42fbd-0f30-43e6-b413-f9859deca049`). Both environments serve `index-BQYJ0_C_.js`
  (262,004 bytes), `settings-Cx7KHvoW.js` (101,076 bytes) and service-worker cache
  `fuel-b4d781f5e8`. HTTP checks passed for the security headers, `index.html` 200,
  missing-asset 404 and SPA fallback; production returned 404 for the old settings chunk;
  the older `fuel-n81xlm.freebuff.site` URL redirects with 307. The `v2.5.0` tag points at
  the release commit `ef537b0`; the polish copy fix and these receipts are post-tag commits
  on `main`.
- Release 2.5.0 live browser check (desktop Chromium, fresh profile, 19 December 2026):
  https://fuel.freebuff.site loaded `index-BQYJ0_C_.js` with service-worker cache
  `fuel-b4d781f5e8`; Today, Plan, Train, Progress and Settings rendered; Settings showed
  v2.5.0 and the 25-nutrient card; the micronutrient targets sheet had 25 fields with the
  new references (pantothenic acid 5 mg, biotin 30 µg, choline 550 mg, iodine 150 µg,
  chloride 2,300 mg); the nutrient report showed 22 of 25 have values and hid the density
  score at 1 logged day; a recipe CSV previewed 1 ready, 2 rows skipped and 5 rows in file,
  imported with toast `1 recipe imported · 2 skipped`; Export recipes wrote
  `fuel-recipes-2026-12-19.json` (kind `recipes`, version 1, food names, no coach trust), and
  re-importing it showed 1 duplicate with Import disabled; the 390 px Settings view had no
  horizontal overflow. The only console error was the host's Cloudflare beacon blocked by
  CSP. Real-device checks remain **UNVERIFIED**.
- `npm test` — 663 tests / 15,969 assertions across 54 files, covering date-key arithmetic,
  25 micronutrient keys and 314-food coverage, recipe CSV/JSON import, matching, export round
  trip and the import sheet, saved weeks, programme status and the programme builder, 30-day
  body-change windows, goal progress and the goal-line chart,
  goal presets, 7/30-day nutrient reports and 30/90-day nutrient trends, reference intakes and
  custom micronutrient targets,
  photo downscale/type guards,
  seven-day multi-day windows, streak grace days and best runs, glucose/ketone formatting,
  extra-micro scaling and recipe fail-closed sums, target maths, unit
  round-trips, weight-trend rules and profile-weight restoration, recipe nutrition and
  portions, entry-snapshot scaling, import sanitisation, merge-import conflict rules,
  search ranking, typo and synonym recall, per-meal and rolling-week maths (including
  training-credited weekly targets), full plate snapshots and logging, portion memory after
  edits, Epley 1RM, per-exercise history windows, top-set ties, best session estimates,
  exercise-only volume, bodyweight rows and trend, per-nutrient micro coverage, optional
  micro scaling and CSV alignment,
  v2 migration, routines (save, copy independence, rename, recency, delete, sanitise, merge
  import and the 100 cap), plate rounding in metric, microplate and imperial racks with
  shortfall reporting and a microplate dead-end case, equipment coverage and id/name
  resolution, barbell-only plate controls, total dumbbell labels, bodyweight added-load
  labels, cable/machine and custom-move gates,
  warm-up ramp order and duplicates, routine check-in latest and previous final sets,
  id/name matching, same-day order and empty rows, weekly sets by muscle with window edges
  and unknown exercises, tracker CSV parsing (quoted commas, BOM/CRLF, comma or semicolon, several date
  shapes, unit-suffixed numbers, rejected rows) and idempotent re-import,
  water/fast bounds, daily notes, vitals clamping and replacement, copied meals, repeated
  meals, whole-day copies, duplicate entries and multi-add snapshots, barcode checksum
  validation, link replacement and cleanup, scanner permission denial, known and unknown
  detections, lazy fallback loading, camera setup failure and teardown with mocked
  BarcodeDetector/media stream, Open Food Facts parsing, serving conversion, request errors,
  online prefill and local save/link, planned-recipe and single-food shopping, plan
  migration, missing-food plans and dangling-plan cleanup, micronutrient-density formula and
  its data gate, adaptive target thresholds/floors/goal directions/apply-to-manual-targets,
  product and menu CSV/JSON import with per-serving conversion, kJ handling, explicit zeros,
  duplicate skips, barcode links and one-commit batch writes, single-food plan search with
  typos, health CSV parsing with kg/lb, vital ranges, zero ketones, existing-data merge rules
  and one-commit batch writes, custom-food form blank versus explicit-zero fields,
  strength volume/burn and bodyweight bests, in-place editing of saved workouts and routines
  (id and order kept, burn re-priced only when minutes change, empty edits refused), the Train
  Edit-to-save flow for both record types, measurement replacement, custom-food deletion
  safety, the maintenance estimate's thin-data guards, the CSV journal's cardio rows and
  formula neutralisation, a short weigh-in gap normalised to a weekly rate, backup age from
  an export or the first log, automatic backup naming, folder writes, failed-write abort and
  silent-commit wake-ups, exact read-back, safety copies, folder listing and cleanup,
  encryption failures, stale-tab, reloaded-tab and later-write conflicts, folder restore, cleanup deletion,
  paused/stale/locked warning selection, local coach-data omission
  from backups, silent export marks, the Today backup warning, goal projection and its
  refusals, portion memory and usual-food
  ranking, migration of portions/last export/goal weight, the expanded table's unique ids
  and household portions, and all eight insight rules with their sample guards and order.
  New coach coverage includes the 448-food single/composite coverage gate, unknown and
  may-contain exclusion, diet-class propagation through recipes and live plates, override
  strengthening without relaxation, the under-18/medical/BMI/floor safety rules, the 25 kcal
  budget tolerance and a property-style check that every returned candidate passes every
  active rule. Phase-two coverage adds the fixed Monday–Sunday review window, the priority
  order and evidence for all seven one-change rules (including the poor-adherence guard), one
  decision per week, persistent Change my mind plus Undo, no target mutation, legacy recipe
  ingredient audits, unresolved-composite refusal, local tags completing a rebuild, checked
  recipes losing trust whenever their ingredient list changes, imported recipes keeping a
  missing ingredient for repair, missing-ingredient and empty-recipe refusals, typed hidden-
  compound reasons and their summary, and a rebuilt recipe appearing in What fits with
  complete tags.
- `npm run bench` — correctness assertions and latency measurements.
- Exercised in the browser preview: food search and one-tap logging; recipe creation and
  one-tap logging; the logged-entry snapshot regression; custom food creation from a label
  (per-serving entry converted to per-100 g and found again at the right calories); a sample
  day loaded through Settings; water quick-add; starting and ending a fasting timer; a
  strength session built from the exercise picker with typed load/reps, saved, and reflected
  in volume, personal bests and daily training burn; repeating that workout and confirming
  it opens on today's date; the strength discard guard; a measurement
  check-in that cleared deselected fields; logging 80 kg from Progress and seeing targets
  move, deleting the weigh-in with confirmation, watching the target restore, and undoing
  the deletion; the Plan empty-state recipe builder opening from the page; creating and
  saving a recipe from a meal's empty plan picker and returning to that meal with it
  selected; planning two servings of a recipe, seeing the scaled shopping list, and logging
  the whole planned day into Today; the sample-day confirmation when only a weigh-in exists;
  repeating breakfast into lunch and undoing it; copying a full day to another date and
  undoing it; duplicating an entry in place and undoing it; scanning a known code through the
  manual fallback and landing on its portion sheet; teaching an unknown code a food, changing
  that link from the sheet, and rejecting a bad checksum; and multi-selecting two recent
  foods, adding them together, and undoing the batch. The new batch was exercised at 320 px:
  meal headers against their shares, the weekly balance card, saving a sample breakfast as a
  plate and logging it into lunch with Undo, starting a 90-second rest, the Epley 1RM beside a
  squat and deadlift best, the nutrient averages and coverage line, the weekly report card,
  and the Settings meal-share, budget and appearance switches. Light theme was checked for
  computed body/card/text colours, and every touched view was checked for horizontal
  overflow. The audit pass then rechecked the light switch/form/footer surfaces, the base-
  target review evidence, the set-level rest button and the per-nutrient micro labels at
  320 px, with no horizontal overflow.
- Layout checks: 320 px Today/Train/Progress/Settings plus the strength, repeat, copy-day,
  barcode and barcode-link sheets, plus the 320 px scanner fallback and 390 px
  Today/Train/Plan/Settings layout, and the desktop rail
  with 840 px content width. Per-meal add buttons and the empty-state action cover phone
  logging; Cmd/Ctrl-K works anywhere. The new   Today note card, vitals check-in and
  net-carb/exercise-budget switches were checked at 320 px; note editing, the blood-pressure
  pair guard and both switches were exercised in the browser. The backup reminder, one-tap
  usual strip and Undo, goal-weight field, projected goal date and the Settings storage rows
  were also checked at 320 px with no horizontal overflow. The Insights card was checked at
  320 px with seven rules active, correct good/watch/info dots and no overflow. In the food
  sheet, "pepperoni pizza" resolved to one result with chips for 1 slice, 2 slices and 100 g
  (2 slices set the portion to 200 g), the placeholder read 448 foods, and the mid-word query
  "ana" returned Banana first. Today, Settings, Train and Progress were rechecked at 320 px
  with the new cards and no horizontal overflow. Phase two was exercised at 320 px in light
  theme, with the coach surfaces rechecked for computed colours in dark theme: the weekly
  review card’s accept, dismiss and Undo states, the accepted card keeping its instruction,
  the 44 px persistent Change my mind control reopening the offer with focus on its primary
  action, the legacy-recipe flag and coach check, a tag save leaving the editor open at the
  same scroll position, the destructive tag-clear confirmation, keyboard focus returning to
  the coach control after the check closed, the Today notice’s separate unchecked,
  unconfirmed and missing-food reasons with Recipes/Plates actions, and repairing an imported
  recipe whose food is gone (Needs repair row, remove the missing row, save, then a normal
  recipe row). No horizontal overflow was measured in the recipe rows, the tag editor or the
  hidden-compound notice.
- Offline and size checks: after stopping the preview server, all five routes and the food
  sheet still opened from the build-stamped service-worker cache, including deep-link
  reloads at `#plan` and `#settings`. The cache held 22 core files and no barcode decoder;
  startup JS was 158.5 KB and the installed core 434 KB (22 files, 434,399 bytes, measured in
  the browser against the 2.1.4 build).
- Offline reload was exercised by stopping the server on a local `dist/` preview and by the
  service-worker tests; the hosted origins were not taken offline, so the live offline page
  is covered only by those checks.
- Release 2.3.0 live checks: the production build, strict type check and benchmark pass, and
  `npm test` reports 321 tests / 1,845 assertions across 28 files. Startup JS is 165.3 KB
  (53.3 KB gzip). The preview and production deployments serve the same build
  (`index-D_93fWU4.js`, cache `fuel-29d72358dc`). The live Settings page shows v2.3.0, the
  `#settings` deep link renders, a missing asset returns 404 and the service worker installs.
  The host's Cloudflare beacon is blocked by the app's CSP.
- Release 2.2.0 live checks: the production build and the strict type check pass locally,
  and all 279 tests pass. The 22 files the offline app reads now total 467 KB (467,234
  bytes); startup JS is 161.8 KB. Both deployed origins serve 2.2.0; the live Settings page
  shows v2.2.0, the Train routines card opens and the Progress routine check-in shows the
  latest sets and changes. The host's Cloudflare beacon is blocked by the app's CSP.
- Release 2.1.4 browser checks: both deployed origins were loaded in a real browser; the
  worker installs and activates, its cache holds a plain 200 shell at `/` and no
  `/index.html`, and Today renders. The screenshot pass was made at 390 px and 1280 px in
  both palettes against the production build; it caught and fixed unreadable light-theme
  insets on the hero, rail, progress tiles and form surfaces. The README screenshots are the
  resulting captures, not mockups.

Not exercised end to end: live camera detection, the real ZXing decoder, torch control or
photo decoding in this camera-less preview host; CSV download in a browser save dialog, the
system print dialog and paper output, custom-food delete confirmation, measurement delete,
iOS Safari install, an import of an externally edited file through a real file picker, and
screen-reader traversal. The CSV contents themselves are covered by a test, including cardio
and spreadsheet-formula neutralisation.

## License

MIT. See [LICENSE](LICENSE). You may use, change and share the code with the copyright
notice. The data you log remains on your device under your control.
