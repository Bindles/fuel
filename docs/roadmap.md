# Roadmap: 15 December 2026 – 15 March 2027

> **Status: complete, and the follow-on work is shipped.** All six cards and the release gate
> below are done (tagged v2.4.0, 19 December 2026). The v2.5.0 release, built from
> [spec-v2.5.0.md](spec-v2.5.0.md), closes the remaining in-boundary items: 25 micronutrient
> keys, 314-food coverage and recipe import/export. What stays open is listed there as
> deliberate differences.

This was the working task list for the three-month wave. It turns the
[remaining work in the parity review](parity.md#remaining-work-in-order) and the
[known limits](../README.md#known-limits-and-next-steps) into six deliverable cards and
one release gate. Fuel stays local-first: no account, no server and no background network
call. A feature that needs one of those is not on this list.

Status values: **Planned**, **In progress**, **Done**.

## Month 1 — Trust the data (15 Dec – 15 Jan)

### 1. Local product and menu import — Status: Done

Bring packaged foods and restaurant-style menu items into the local database from a file.
A CSV or JSON file adds custom foods, and an optional barcode links each one so the next
scan finds it offline. This covers the branded-food and restaurant-menu items on the parity
list without adding a hosted catalog.

- **Owned paths:** `src/lib/product-import.ts`, `src/ui/sheets/product-import.ts`,
  `tests/product-import.test.ts`.
- **Accepted when:** CSV and JSON files parse with a preview; bounded values are checked;
  unknown optional fields stay unknown; duplicate barcodes and duplicate custom foods are
  skipped; imported foods and links are stored locally; the sheet explains the format and
  fails with a readable message; tests pass.
- **Entry point:** **Settings → Data → Import products**.
- **Verified:** 15 tests in `tests/product-import.test.ts` cover CSV and JSON parsing,
  per-serving to per-100 g conversion, kJ-to-kcal, validation, duplicate skips, barcode
  links, explicit-zero preservation and single-commit batch writes. In Chromium, the
  Settings sheet showed the accepted columns and a preview for a test CSV (1 product ready,
  1 row skipped, 200 kcal from 836.8 kJ); clicking **Import** wrote the product and link,
  with the toast `1 product imported · 1 barcode linked · 1 skipped`. The seeded local state
  was restored after the check.

### 2. Wider micronutrient coverage — Status: Done

Add reviewed USDA FoodData Central SR Legacy matches for starter foods that still have no
extra micronutrients. The generator keeps its existing name, macro and fingerprint rules;
manual rows use an exact source description and a macro ceiling.

- **Owned paths:** `scripts/build-micronutrients.ts`, `src/data/micronutrients.ts`,
  `tests/micros.test.ts`.
- **Accepted when:** each new row is tied to its exact USDA description and fdcId, its macro
  difference is checked, the generator regenerates the map without throttling or loosening
  the safety blocks, the new coverage count is stated, and tests pass.
- **Verified:** 54 reviewed `MANUAL` rows added. The generated map covers **295 of 448**
  starter foods (was 241); `tests/micros.test.ts` asserts 295, and a generator rerun produced
  the same map. 153 starter foods still have no extra values.

### 3. Transparent nutrient-density score — Status: Done

Add a single micronutrient-density score to the nutrient report, with its formula and limits
shown beside it. Missing nutrients are excluded, never counted as zero, and the score stays
hidden until there is enough coverage to be meaningful.

- **Owned paths:** `src/lib/nutrients.ts`, `src/ui/sheets/nutrients.ts`,
  `tests/nutrients.test.ts`, `tests/nutrients-sheet.test.ts`.
- **Accepted when:** the pure formula is tested (scale, cap, missing values, coverage gate);
  the report states the score, coverage and formula; upper-limit nutrients are not rewarded;
  the view does not show a score from thin data.
- **Verified:** scale, cap, missing-value and coverage-gate tests sit in the nutrient and
  sheet suites. In Chromium, the report showed the thin-data message at 1 logged day, then
  **53 / 100** (10 of 10 nutrients, 7 logged days) on seeded data, with the formula shown.

## Month 2 — Make the loop adapt (15 Jan – 15 Feb)

### 4. Adaptive target suggestion — Status: Done

Use the observed maintenance estimate to suggest a calorie and macro target for the current
goal. The suggestion is transparent, uses the app's existing floors, and changes nothing
until the user taps **Use suggested target**.

- **Owned paths:** `src/lib/adaptive-target.ts`, `src/lib/nutrition.ts`,
  `src/views/progress.ts`, `tests/adaptive-target.test.ts`.
- **Accepted when:** no suggestion appears without enough logged days and weigh-ins, or when
  the current target is already close; lose, maintain and gain goals show the intended
  direction; floors are respected; applying the suggestion writes manual targets and leaves
  the profile alone; tests pass.
- **Verified:** 13 tests in `tests/adaptive-target.test.ts` cover thresholds, floors, goal
  directions and applying the suggestion as manual targets without changing the profile. In
  Chromium, seeded data (10 days at 2,400 kcal and two 80 kg weigh-ins) showed a suggested
  target of **2,400 kcal** (214 kcal lower than the observed 2,614 kcal). Clicking **Use
  suggested target** wrote manual targets (2,400 kcal; 133 g protein, 334 g carbs, 59 g fat,
  34 g fibre) and left the profile unchanged. The seeded local state was restored after the
  check.

### 5. Plan any food — Status: Done

Let a planned meal hold a single food as well as a recipe. Saved plans from before this
change keep loading, logging a planned food writes a normal snapshot entry, and the shopping
list adds a planned food's grams with its name.

- **Owned paths:** `src/lib/store.ts`, `src/views/plan.ts`, `src/ui/sheets/plan.ts`,
  `tests/plan-any-food.test.ts`.
- **Accepted when:** old recipe plans still load, log and shop; a food plan resolves, logs
  alone or with the day, is removed and appears in the shopping list; missing foods do not
  crash a plan; the picker searches recipes and foods separately; tests pass.
- **Verified:** 18 tests in `tests/plan-any-food.test.ts` cover old-plan migration, logging,
  removal, missing foods, shopping-list grams and typo-tolerant Foods-tab search. In
  Chromium, the Foods tab added Banana to breakfast, the shopping list showed Banana 118 g,
  and removing it restored the empty plan.

## Month 3 — Close the portability gap (15 Feb – 15 Mar)

### 6. Health CSV import — Status: Done

Import weight and vitals from a local health CSV file: weight, body fat, resting heart rate,
blood pressure, sleep, glucose and ketones. Existing values are not overwritten silently.
Nothing is uploaded and no wearable connection is added.

- **Owned paths:** `src/lib/health-import.ts`, `src/ui/sheets/health-import.ts`,
  `tests/health-import.test.ts`.
- **Accepted when:** column aliases and kg/lb weight are handled; bad dates and out-of-range
  values become rejected rows; conflicts with existing data are reported and skipped or
  merged into empty fields; zero ketones remain a real value; a preview appears before
  writing; tests pass.
- **Entry point:** **Settings → Data → Import health CSV**.
- **Verified:** 15 tests in `tests/health-import.test.ts` cover aliases, kg/lb, ranges, zero
  ketones, existing-data rules, the preview plan and the single-commit batch write. In
  Chromium, a test CSV previewed 3 dates, 2 weigh-ins and 15 vital values with 6 existing
  values kept and 0 rows skipped; clicking **Import** wrote the data, with the toast
  `Imported 2 weigh-ins and 15 vital values · 6 existing or repeated values kept`. The seeded
  local state was restored after the check.

### 7. Integration and release gate — Status: Done

- [x] Wire the Settings entry points and update the Data card copy. No shared CSS was needed.
- [x] Update the README, user guide, development guide, build story, parity page, changelog
  and this roadmap.
- [x] Refresh the measured counts and build sizes: 580 tests / 8,296 assertions / 50 files;
  startup JS 203.91 kB (63.51 kB gzip); CSS 76.30 kB (14.17 kB gzip); whole `dist` 1,148.2 KB
  (installed core 693.9 KB + optional scanner 454.4 KB).
- [x] Run `bun test`, `npx tsc --noEmit`, `npm run build`, `bun run bench` and a Chromium
  smoke check.
- [x] Run one independent audit and fix findings that were worth making. The audit found
  explicit-zero optional values being dropped, per-row import commits, duplicated CSV parsers
  (with kJ stored as kcal), Plan's Foods tab bypassing the shared search index, and missing
  real-browser write clicks. The code findings are fixed and covered by tests; the import,
  apply and custom-food form writes were then checked in Chromium and the seeded local state
  was restored after the check.

## Not on this list

- **Recipe import from a URL.** Most recipe sites do not allow a browser fetch, and opening
  `connect-src` to every site would weaken the privacy rule that network reads happen only
  when the user asks for the barcode lookup. A local recipe file import is the compatible
  path to revisit later.
- **Cloud sync and accounts, live wearable or HealthKit sync, hosted branded food and menu
  catalogs, and AI logging.** These stay deliberate differences, not unfinished tasks.
- **Restaurant menus as a hosted catalog.** Card 1 covers the local-import path for menu
  items; it does not add a branded-menu service.
