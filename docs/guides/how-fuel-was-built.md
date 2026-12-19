# How Fuel was built

Fuel is a local-first calorie and training tracker that fits in less space than a single
screenshot from the apps it replaces. This is the long version of how it got there: the
constraints, the decisions, the measurements, the bugs that only appeared in a real browser,
and the parts that are still unverified.

The short version is in the [README](../../README.md). The code-level map is in
[Developing Fuel](development.md).

<p align="center">
  <img src="../screenshots/today-desktop.png" alt="Fuel Today on desktop" width="100%">
</p>

---

## The brief

The starting point was not “build a calorie app”. It was a reaction to what calorie apps had
become:

- a 300 MB download for a diary,
- an account before the first entry,
- a network round trip to search for an apple,
- a dashboard that is more interested in engagement than in the next meal,
- a privacy policy that treats a food diary as advertising inventory.

The brief I gave myself was narrower:

> Build the food diary I would actually use: instant, local, legible, and small enough that
> installing it is not a decision.

That implies a different architecture from the start. The phone is not a terminal for a
server. It owns the data, the maths and the interface. The network is an optional delivery
mechanism for the first visit, not a dependency for the daily loop.

### Non-goals

These were explicit boundaries, not missing features:

- no account or cloud sync,
- no hosted branded product catalog,
- no native wrapper or store listing,
- no AI or generated advice,
- no social feed, streaks-as-guilt or engagement mechanics.

Saying no to those kept the product small enough to finish and honest enough to explain.

---

## Principles that survived contact with the code

### 1. A number should be the loudest thing on the screen

The interface has no photography, no illustration and no icon font. The largest element on
Today is the calorie number inside the ring. The palette is near-black with one lime accent;
light mode swaps the tokens rather than the layout. Numbers use tabular figures so they do
not jitter when they change.

### 2. The common path gets the engineering budget

Search, one-tap usual foods, remembered portions and the food sheet's keyboard flow matter
more than a settings page nobody opens twice. Today is the only eager route. The expensive
optional scanner is downloaded only when someone actually scans. The common path is measured;
the rare path is allowed to be a little slower.

### 3. Local-first is a data model, not a marketing line

Every mutation is local. There is no optimistic UI waiting for a server, because there is no
server. The persistence layer has two jobs: make the next launch instant, and do not lose the
last entry when a phone kills the tab.

### 4. Explain the number

A target should show its inputs. A weekly suggestion should show the evidence. A nutrient
average should say how many entries carried the nutrient. “Unknown” is a valid value; it is
not zero. This is why the maths lives in pure functions with tests, not inside render code.

### 5. Fail closed when the data is incomplete

The food coach is the clearest example. A recipe with an unchecked ingredient does not become
a suggestion just because its calories fit. Unknown, “may contain” and incomplete data are
excluded until a human confirms the ingredients. A missing suggestion is better than a
confident wrong one.

---

## The build, in phases

There were no calendar-driven sprints. The work moved in phases, each one making the previous
phase usable before adding the next.

### Phase 1 — the arithmetic

The first code was pure TypeScript:

- local `YYYY-MM-DD` date keys,
- Mifflin–St Jeor resting energy,
- activity multipliers,
- goal rates and macro floors,
- MET exercise burn,
- weekly balance,
- weight trend maths.

No DOM and no storage. The functions were small enough to reason about and test before any
screen existed. That decision paid off later: the same functions drive Today, Progress,
Settings, the weekly review and the coach.

### Phase 2 — the daily screen

Today came next: the ring, macro bars, meal sections, water, fasting, training and weight.
The visual system was built at the same time as the markup, in one CSS file with tokens. The
first version already had the local-first persistence model; the UI never had a “loading from
server” state to design around.

The important interaction was the budget: target + training − food. Everything else on the
screen had to agree with that one number.

### Phase 3 — the food table and search

A tracker is only as good as its food entry. The starter table is 448 curated whole foods at
per-100 g values, with household portions and partial USDA micronutrients. It stays generic.
An unknown scan opens the custom-food label form with the barcode attached. Saving links the
code locally. The form also offers an optional, user-started Open Food Facts prefill for
branded products; only the barcode leaves the device, and the local link is saved only when
the user submits the form.

Search needed to feel instant on a phone. The solution is a prepared index with two-character
pair buckets. A query scans the few dozen rows sharing its letter pairs instead of all 448
foods. Thin buckets widen to a full scan. A zero-result query gets one bounded edit-distance
pass and a small synonym map, so `chikn`, `yoghurt` and `coke` still resolve. On the starter
table a query is about 0.008 ms; on a synthetic 10,000-food index it is about 0.12 ms.

### Phase 4 — recipes, plates and planning

Recipes store ingredients, not copied macros. The per-100 g food and the per-serving portion
are derived on read, so a recipe log always follows its ingredients. A plate is the opposite
choice: it stores the nutrition snapshot it had when saved. Both choices protect history, but
they solve different problems.

Planning started recipe-first because a shopping list can be exact when the planned meal has
known ingredients. It now stores an optional single food as well: a planned recipe feeds the
shopping list ingredient by ingredient, and a planned food adds its serving grams. Older
recipe-only plans keep loading, and logging a planned day appends both kinds to Today.

### Phase 5 — training

Cardio and strength share the same daily training credit. Cardio is a MET calculation.
Strength is a session builder with a 26-exercise library, sets, reps and load, volume,
personal bests, repeat-last and a rest countdown that survives tab changes. A finished
session can become a named routine: the routine owns a copy of the exercises and target
loads, so editing or deleting the session never rewrites it. Starting a routine opens the
same builder, which keeps one code path for validation, burn calculation and save.

The rest timer was a small lesson in state ownership: a countdown that lives only in a DOM
interval breaks when the tab is hidden. It stores its end timestamp and recomputes on return.

The plate panel is pure arithmetic with a deliberate floor: it rounds down to plates that
exist and reports the shortfall instead of inventing a weight the rack cannot load. The
warm-up ramp reuses that same function, so a 40% step and the working set can never
disagree about what is loadable. Volume by muscle maps each logged set once to the
exercise’s primary group; a name fallback keeps imported or legacy sessions out of
“Other” when the id is missing.

Tracker import is a parser, not a sync. It reads the file on the device, accepts the column
shapes the big exporters use, previews the result and then writes snapshot meals. There is
no food matching and no catalog request: the imported row keeps the numbers the file had.

### Phase 6 — the coach

The coach started as a simple “what fits the calories left?” filter and became the most
constrained part of the app:

- diet classes propagate through recipes and plates,
- allergens are resolved fail-closed,
- unknown ingredients block a suggestion,
- imported recipes can be audited and tagged locally,
- a safety gate blocks profiles where a suggestion would be inappropriate,
- the weekly review offers one change from a completed week and never edits a target.

That is a lot of rule surface for a feature that shows a few candidate servings. The tests grew to match:
coverage gates, tag propagation, override strengthening, safety rules, budget tolerance,
weekly decision persistence and a property-style check that every candidate passes every
active rule.

### Phase 7 — hardening and polish

The final phase was about the unglamorous paths:

- service-worker update races,
- cache matching with `Vary: Origin`,
- imported data validation,
- no-JavaScript fallback,
- light-theme contrast,
- 320 px layouts,
- empty states,
- the difference between “not measured” and “zero”,
- an honest backup reminder.

This is where most of the product quality lives. It is also where the screenshots became a
tool: a light-theme bug that made the hero numbers invisible was obvious in a capture and
invisible in a unit test.

---

## Architecture decisions

### Vanilla TypeScript instead of a framework

A food diary is a small number of views with targeted updates. A virtual DOM is not the
bottleneck; the startup budget is. The app renders one view at a time and re-renders it when
state changes. The search field lives outside the changing body, so typing never loses focus.
There is no component runtime to download and no hydration step.

### Route and sheet splitting

Today stays eager. Plan, Train, Progress, Settings and every sheet are dynamic imports,
warmed on pointer/focus intent and cached after first use. This cut startup JavaScript from
315 KB to 193.1 KB. The first screen also got 30% fewer raw bytes.

The split was not free: the total build grew slightly from chunk overhead, and the installed
core did not halve. The README says that plainly because the honest result is more useful than
a round number.

### IndexedDB plus a synchronous mirror

Writes go to an in-memory state, then a debounced IndexedDB write, with a synchronous
`localStorage` mirror. On boot the mirror paints first and IndexedDB replaces it only if it
holds a newer snapshot. Saves flush on `pagehide` and `visibilitychange`.

The mirror is a safety net, not the primary database. It keeps a killed tab from losing the
last few seconds of work and makes a warm start independent of an asynchronous database open.
A clean mirror skips the migration pass; an older mirror migrates once and then takes the fast
path.

### One CSS file with tokens

The whole design system is one hand-written stylesheet. Dark and light are token sets; layout
and components are shared. That keeps the light theme honest: every surface is either a token
or an explicit override with a reason. The polish pass had to add overrides for surfaces that
had been hardcoded dark, which is exactly the kind of bug a second stylesheet would have hidden.

### Native `<dialog>` for sheets

Sheets use the native dialog element for focus trapping and modal semantics. On phones they
are bottom sheets; on desktop they are panels. Cleanup is synchronous and self-healing because
some embedded Chromium builds do not dispatch the `close` event reliably.

### Canvas charts, no chart library

The energy bars and weight line are drawn on a canvas at device pixel ratio and redrawn only
on resize. A chart library would cost more than the charts. The trade-off is that charts are
not interactive; the numbers are printed next to them.

### A service worker that respects open tabs

The worker precaches the shell and every core route chunk, excluding the 454 KB barcode
decoder. The difficult part is updates:

- a new worker installs its own cache and refuses to install at all unless it holds a shell
  the browser can actually serve,
- it waits for every open Fuel window to close before taking over,
- the page offers a one-tap Reload only after the new worker is active,
- a second tab that is still on old HTML cannot be stranded without its lazy chunks.

Navigations go to the network first and fall back to the cached shell. Serving the shell first
is how a returning visitor ends up pinned to chunk names a later deploy no longer serves:
every reload lands on the same dead build, and because the worker is already installed nothing
replaces it. Two details make the fallback safe. The shell is cached at `/`, never
`/index.html` — the host answers that path with a 307, and a redirected response can neither be
precached (`Cache.addAll` refuses it) nor answer a navigation (the browser fails it with
`net::ERR_FAILED`). And a navigation with no network and no usable shell gets a small offline
document rather than `Response.error()`, which would surface as the browser's own error page.

The cache match ignores `Vary: Origin`. Vite's preview sends that header, while a module import
sends an `Origin` header; without ignoring it, an offline route would miss its own precached
chunk. That bug only appears offline, which is why the offline checks are part of the release
routine rather than an afterthought.

### Phase 8 — the parity pass

Cronometer and MyFitnessPal set the expectation for the daily loop. Closing that gap without a
server meant choosing features that are arithmetic or local data, not API calls:

- a 7- or 30-day nutrient report over the existing diary,
- a 30- or 90-day single-nutrient trend with coverage,
- goal presets and multi-day logging,
- progress photos in IndexedDB,
- logging streaks,
- blood glucose and ketone check-ins.

The hard part was micronutrients. The starter table already had sodium, sugars and saturated
fat for 337 foods, but vitamins and minerals need a real reference row per food. The build
script downloads USDA FoodData Central SR Legacy, matches a food when its name and
calories/macros agree with one row, uses the existing micros as a fingerprint, and writes a
small generated map. Common foods and composites that need a hand-picked row use an explicit
source ID and description. The first pass produced 139 defensible matches out of 448. Two reviewed
expansions brought that to 241, accepting salt-only differences and close recipe variation only
where the rest of the row agrees. The rest stay unknown on purpose. A match
that is obviously a different food (plain apple juice borrowing a fortified baby-food row) is
blocked by id and never published.

The UI states that coverage in the report. A nutrient that no logged food carried is skipped,
not averaged as zero, and a recipe publishes a nutrient only when every ingredient has it.
That is the same fail-closed rule the coach uses, applied to numbers instead of suggestions.

The same sheet also shows one nutrient over 30 or 90 days. The chart joins only adjacent days
with a value, so a gap stays a gap; the summary states coverage against the full window and
how many entries carried the nutrient. A target line and amber points above it make the
comparison visible without turning missing data into zero.

Progress photos are the one place where the local-first rule needed a new store. IndexedDB
holds downscaled JPEGs; the JSON backup deliberately does not, because a photo is personal
data and should not be copied into a folder by default. The sheet says so before the first
upload.

### Phase 9 — the three-month roadmap wave

The next three months were planned as six cards and one release gate in
[roadmap.md](../roadmap.md), and all six cards landed together in one pass:

- **Local product and menu import.** A pure CSV/JSON parser turns per-serving packaged foods
  or menu items into custom-food inputs at per-100 g values. It validates the GTIN check digit
  on optional barcodes, skips duplicates and never overwrites starter foods.
- **Wider micronutrient coverage.** Fifty-four reviewed USDA SR Legacy rows raised the extra
  micronutrient map from 241 to **295 of 448** foods. A missing row still stays unknown.
- **Transparent nutrient-density score.** The report scales the ten extra vitamins and
  minerals to a 2,000 kcal day, caps each at 100%, averages them and requires at least three
  logged days and three nutrients with data. The formula stays on screen beside the score.
- **Adaptive target suggestion.** Observed maintenance plus the goal adjustment gives a
  suggested target. Progress shows it only when it differs from the current target by at
  least 150 kcal, respects the existing floors, and saves nothing until the user applies it.
- **Plan any food.** A planned meal can now hold a food as well as a recipe. Old recipe-only
  plans migrate, a planned food logs as a snapshot and adds its serving grams to the shopping
  list.
- **Health CSV import.** A local health CSV adds weigh-ins and fills empty vital fields. An
  existing weigh-in is skipped, existing vitals win, bad rows are rejected and zero ketones
  stay real. Nothing is uploaded and no wearable connection was added.

The wave kept the same boundary as the rest of the app: both imports are file reads on the
device, the target suggestion is arithmetic, and the density score fails closed on thin or
missing data.

An independent audit of the integrated wave then found a handful of edges worth fixing:
explicit zero label values were dropped, product and health imports committed once per row,
the three import paths had drifted CSV parsers (product kJ was stored as kcal), and Plan's
food tab bypassed the shared typo-tolerant search. The fixes share one CSV helper, preserve
explicit zeros while keeping blanks unknown, batch each import into one store commit, and
use the existing search index for planned foods.

### Phase 10 — the v2.4.0 spec cards

The next release was written as a product spec in [spec.md](../spec.md) with four cards,
one real-device gate and a release gate. All four cards landed in one pass, with the stored
state version unchanged at 3:

- **Fuller micronutrient coverage.** Ten more nutrients joined the extra set (phosphorus,
  copper, manganese, selenium, vitamins E and K, thiamin, riboflavin, niacin and vitamin B6),
  taking it from 10 to **20**. Sixteen reviewed USDA rows took the generated map from 295 to
  **311 of 448** foods; apple juice and canned tuna in oil were unblocked and five foods
  stay blocked. Every surface reads the twenty keys from one list, so the report, density
  score, trend, targets, label form, product and tracker CSV imports and journal all moved
  together. Trace values that round to 0.00 are skipped rather than stored as a false zero.
- **Saved weeks.** A saved week stores planned meals by weekday (Monday = 0) plus a name and
  timestamps. Applying one adds to or, after a confirmation, replaces only the target week;
  it skips items whose recipe or food is gone, never touches diary entries, can be undone
  after deletion, and the list is capped at the 50 most recently used weeks. Migration and
  merge drop unresolved items and duplicate ids.
- **Training programme builder.** A pure `programmeStatus` turns a programme (Monday start,
  1–52 weeks, routines per weekday) plus session history and today into upcoming, active or
  ended state, the shown week's days and done marks. A workout started from a routine now
  carries `templateId`, so a day is done only for a session saved on that exact date from the
  planned routine. One programme is active at a time; deleting a routine prunes planned days
  and drops a programme left empty.
- **Body and progress depth.** A pure `bodyChange` returns the latest reading and the change
  from the earliest reading inside a 30-day window for weight or any body metric, with clear
  single-reading and no-reading states; `goalProgress` reports percent, remaining weight and
  reached or passed for loss, gain and maintain goals. The weight and measurement charts
  reuse the existing canvas helper, with an optional dashed goal line that joins the scale so
  it stays inside the plot. Nothing new is stored.

The full suite reached **646 tests / 14,583 assertions across 53 files** (`npx tsc --noEmit`
clean, `npm run build` clean, `bun run bench` passing). The real-device gate is still a
person's job: folder picker, two tabs, iPhone share sheet, Firefox download, progress photos,
camera scan and photo decode, reload persistence and print remain **UNVERIFIED** with
device, steps and pass/fail criteria in the
[development guide](development.md#real-device-checks).

### Phase 11 — closing the in-boundary roadmap (v2.5.0)

The v2.5.0 spec ([spec-v2.5.0.md](../spec-v2.5.0.md)) took the last in-boundary roadmap
items and finished the label:

- **Full-label micronutrients.** Five keys joined the extra set (pantothenic acid, biotin,
  choline, iodine and chloride), taking it from 20 to **25** with references, input ceilings,
  aliases and a 39-column journal. The USDA generator gained ids 1170, 1176, 1180 and 1100.
  The 2018-04 SR Legacy release has rows only for pantothenic acid (274 foods) and choline
  (266 foods), so biotin, iodine and chloride stay label-only. Unknown stays unknown instead
  of a made-up zero.
- **Wider USDA coverage.** Three reviewed manual rows — canned sweetcorn, white bread roll
  and baguette — took the map from 311 to **314 of 448** foods. Each records its source id,
  exact description, macro distance and reason; the five blocked foods and `avocado-oil`
  stay absent.
- **Recipe import and export.** A pure parser and planner reads local CSV (grouped by recipe)
  or JSON, matching each ingredient by food id then exact name against starter and custom
  foods, merging duplicate lines, listing every skipped row with a reason and enforcing
  limits (2,000 recipes, 200 ingredients, 5,000 CSV rows, 2 MB). The sheet previews ready,
  duplicate, skipped-recipe and skipped-row counts separately so no row of a dropped recipe is
  hidden, and the store adds ready recipes in one commit with unknown coach trust. Only
  names already saved count as duplicates, so exported recipes with repeated names, large
  books and 60-ingredient recipes import back whole. Export writes portable JSON with food
  ids and names from a separate small module, so the main bundle does not pull in the import
  parser; coach trust never leaves the device.

The suite reached **663 tests / 15,969 assertions across 54 files** (`npx tsc --noEmit` clean,
`npm run build` clean, `bun run bench` passing). Startup JS is 262.00 KB (75.81 KB gzip) and
the whole build 1,245.9 KB, including the optional 454.4 KB scanner. Recipe file import and
export joined the real-device gate; all nine checks remain **UNVERIFIED**. Both Sites
environments deployed the final v2.5.0 build on 19 December 2026 (preview completed
07:19:42 UTC, production 07:20:13 UTC, replacing the first deploy pair); HTTP checks passed
for `index-BQYJ0_C_.js`, the security headers, the missing-asset 404 and the recipe buttons
in the settings chunk. A fresh desktop Chromium profile then loaded the live app, rendered
all five routes and completed a recipe CSV import/export round trip; the only console error
was the host's Cloudflare beacon blocked by CSP. The `v2.5.0` tag stays at release commit
`ef537b0`; the polish copy fix and receipts are post-tag commits on `main`.

---

## The food coach, in more detail

The coach's product promise is narrow: **up to three realistic servings that fit the remaining
budget and pass every rule.** The implementation is deliberately boring:

1. Resolve the active diet and allergen rules.
2. Build candidates from foods and confirmed recipes/plates.
3. Exclude anything unknown or “may contain” when a rule applies.
4. Filter by the remaining calorie budget and the current meal share.
5. Rank by a small, explainable preference.
6. Show up to three results, each with the numbers that justify it.

No model, no API, no randomness in the decision. The weekly review is the same idea over a
completed Monday–Sunday week: compute evidence, choose the highest-priority applicable change,
show the evidence, and store the user's decision. It never edits a target, diary row or habit.

The safety gate is intentionally conservative. Under-18s, medical-caution profiles, underweight
fat-loss goals and targets below the intake floor are blocked from suggestions. Rapid-loss or
low-target setups are marked maintenance-only. The UI says “not medical advice” because it
means it.

---

## Performance work

### What improved

- Startup JavaScript: **315 KB → 193.1 KB** (92 KB → 60.6 KB gzip).
- First-screen JS + CSS: **381 KB → 269.0 KB** (105 KB → 74.7 KB gzip).
- Search: **0.008 ms** on 448 foods, **0.12 ms** on a synthetic 10,000-food index.
- Recipe nutrition: **0.0002 ms** for three ingredients.
- Installed offline core: **643.7 KB**, including every core screen.
- Whole production build: **1,098.0 KB**.
- CSS: **75.8 KB** before compression, **14.1 KB** gzip.

The barcode decoder is 454 KB (117 KB gzip) and stays out of the install until the first
camera scan. That is why the installed core is smaller than the whole build, and why the
first load is larger than the installed core.

### What did not improve

Launch time was not a reliable win on the development machine. Warm `fuel-ready` samples
ranged from about 22 to 75 ms before and after route splitting, because browser and
service-worker startup is a large fixed share and only about 18 ms is app work. The split is a
byte and parse reduction, not a measured 2.5× launch speedup.

Memory did not halve either. On a 4,380-entry benchmark the JS heap stayed in the same 4–8 MB
range before and after; the entries dominate. The README says this because a benchmark that
only reports the good number is not a benchmark.

### The benchmark diary

The first-render measurements use a synthetic diary with 4,380 entries, 104 weigh-ins and 156
workouts. It is deliberately larger than a normal year so the eager path is measured under
load. The search benchmark uses the real starter table plus a generated 10,000-food index.

Run the engine benchmark with:

```bash
npm run bench
```

---

## Bugs worth remembering

### The offline route that missed its own chunk

The service worker precached chunks at install time. Vite's preview sent `Vary: Origin`; a
module import sent an `Origin` header. The cached response had no Origin, so the match missed
and the offline route failed even though the chunk was in the cache. The fix was a same-origin
cache match that ignores `Vary`. The regression test is a built-output test, not a unit test of
the worker in isolation.

### The update that reloaded too early

An update used a fixed timer before reloading. On a slow activation, the page could reload
into the old shell one more time, leaving the user one version behind. The fix waits for the
new worker to reach `activated`, with a bounded fallback that offers “Reload anyway” instead of
silently reloading into the old shell.

### The second tab that could be stranded

A new worker must not activate while another Fuel window may still need the old lazy chunks.
The worker now checks for other windows and posts `UPDATE_BLOCKED`; the page shows “Close other
Fuel tabs, then retry.” A single tab is enough for the update to proceed. This is more
complicated than a cache bump, but it is the difference between an update and a broken tab.

### The light theme with dark insets

The light tokens changed the ink but several components had hardcoded dark backgrounds. The
hero numbers, progress tiles and some form fields became unreadable. A unit test cannot see
that; a screenshot can. The fix is a set of explicit light surfaces and a screenshot check in
the release routine. It is a good example of why visual verification belongs in the process.

### The search that had to stay fast as the table grew

The pair-bucket index had to preserve mid-word matches (`ana` → banana) and widen for
abbreviations without scanning every row on the common path. The index and the fallback are
separate so the common path stays cheap. The benchmark asserts the result order, not just the
timing.

---

## Testing and release

### A backup you can prove

The backup path does not trust `close()`. It reads the file back and compares it with the
exact snapshot it wrote; an encrypted file is decrypted and compared with the same text. Only
then does it record a verified write. A failed check uses the same error state the UI already
shows. Before Erase or Replace, a dated safety copy is written and verified first; if it
fails, the action stops. Encryption is opt-in: PBKDF2-SHA256 derives a key from a passphrase
held only in memory, AES-GCM encrypts the file, and the envelope still names itself a Fuel
backup. The passphrase is never stored, so a reload locks the folder until it is entered
again. A tab also keeps the folder revision it last saw in its own tab storage, so the check
survives a reload, including one that waits at the browser permission prompt. A file another
tab writes after this tab last checked is left in place and reported instead of overwritten.
The pure helpers, exact read-back, stale-tab, reloaded-tab, permission-prompt reconnect,
encrypted unlock, later-write conflict, encryption round trip and warning states have unit
tests. The folder picker, two tabs, iPhone share sheet, Firefox download, progress photos,
camera scan and photo decode, reload persistence, print and recipe file import/export are
**UNVERIFIED**; their steps, pass criteria and fail criteria are in the
[real-device check plan](development.md#real-device-checks). The encrypted-folder reload also
still needs a real browser check.

The test suite is **663 tests / 15,969 assertions** across 54 files, using Bun's test runner
and happy-dom. It covers:

- date arithmetic and local-time keys,
- targets, macros, units and trends,
- goal presets, 7/30-day nutrient reports, 30/90-day nutrient trends, reference intakes,
  custom micronutrient targets, extra-micro scaling and recipe fail-closed sums,
- micronutrient-density formula and its data gate, adaptive target suggestion and apply rules,
  product and menu CSV/JSON import with unit, kJ and per-serving conversion, explicit zeros,
  duplicate barcodes and one-commit batch writes, single-food plans, typo search and migration,
  health CSV parsing, ranges, existing-data merge rules and batch writes, custom-food form
  blank versus explicit-zero fields, 25 extra micronutrient keys across every surface
  (including SR-empty biotin, iodine and chloride),
- recipe CSV/JSON import, matching, skips, limits, export round trip, one-commit save and
  the import sheet,
- saved weeks (save, apply, replace, skip, undo, cap, migration, merge and sheet flows),
- programme status, the programme builder store and sheet, the Train programme card and
  routine-linked sessions,
- 30-day body-change windows, goal progress for loss, gain, maintain and reached or passed,
  the chart goal line and the Progress body cards,
- multi-day date windows, streak grace days and best runs, photo guards and glucose/ketone formatting,
- search ranking, typo and synonym recall,
- recipe maths and portion scaling,
- snapshots, merge import and backup validation,
- water, fasting, notes, vitals and measurements,
- copy/repeat/duplicate and undo,
- barcode validation, scan-to-label capture, scanner failure paths and optional Open Food Facts prefill,
- plan/shopping-list maths and dangling plans,
- strength volume, personal bests and rest maths,
- routines, plate rounding, warm-up ramps, routine check-ins and weekly sets by muscle,
- in-place edits of saved workouts and routines,
- automatic backup files, folder failures, exact read-back, stale-tab conflicts, safety copies, folder restore and cleanup deletion,
- backup folder listing, cleanup plans, newer-file protection, encryption failures and wrong passphrases,
- equipment-aware strength loads and per-exercise lift history,
- tracker CSV parsing and idempotent re-import,
- coach coverage, safety, fail-closed rules and weekly review,
- service-worker cache naming, built output and Sites headers.

The release pass also does things a unit test cannot:

- build the production app and run the type checker,
- serve `dist/` and exercise the main routes in a browser,
- stop the server and confirm the installed shell works offline,
- inspect the update path with two tabs,
- capture desktop and phone screenshots in both themes,
- check the Sites worker's security headers and 404 for missing assets.

GitHub Actions runs `npm ci`, the production build and the full suite on every push and pull
request. The deployment is a static `dist/` plus a small Sites worker for SPA fallback and
headers.

---

## What I would do next

The in-boundary roadmap is closed as of v2.5.0. These are deliberate next steps, not
missing pieces that were forgotten:

1. **An optional sync layer with the same local-first guarantees.** End-to-end encrypted,
   exportable, and off by default. It would need a real key-management story, not just a
   database table.
2. **More starter-food micronutrient coverage.** 134 of 448 foods still have no extra values,
   and SR Legacy (2018-04) has no biotin, iodine or chloride rows at all: labels, custom
   foods and imports carry all 25 keys. Composite dishes and regional foods need an exact
   reviewed source row, and the three label-only keys would need a newer reviewed dataset.
   The generator and the [parity page](../parity.md) make the gap visible.
3. **A larger local food index.** The search already handles 10,000 foods in 0.12 ms, but a
   million-row table would want a real trigram/trie index and a paged UI.
4. **A native wrapper.** Tauri 2 or Capacitor could ship the same build with a better install
   story and camera permissions, without changing the data model.
5. **More verified platforms.** Live camera detection, the real ZXing decoder, photo decode,
   iOS install, progress-photo capture, print output, the recipe file picker and
   screen-reader traversal remain unverified in the development host. A web recipe fetch
   stays out because it would break the no-network default; local recipe files now exist.

None of those require changing the core promise. That is the test of the architecture: the
next feature should be additive, not a reason to move the diary to a server.

---

## Lessons

- **The constraint is the product.** Local-first is not a technical detail; it decides what
  the app can promise, how it fails, and what it refuses to build.
- **Measure the disappointing result too.** Route splitting cut bytes, not launch time. Saying
  so is more useful than claiming a speedup that the data does not support.
- **The uncommon path is where trust is won.** Offline install, update handoff, import
  validation and “unknown” nutrients are not demo features. They are the difference between a
  prototype and something you trust with a year of entries.
- **Screenshots are a test.** The light-theme bug was invisible to the type checker and obvious
  in a real capture. Visual verification belongs in the release checklist.
- **A small app is a design decision, not a lack of ambition.** The goal was never to be
  feature-poor; it was to make every feature small enough to understand and fast enough to use.

---

## Related

- [Using Fuel](using-fuel.md) — the complete user manual.
- [Developing Fuel](development.md) — setup, architecture and release checklist.
- [README](../../README.md) — the product overview and measured performance.
