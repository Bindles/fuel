# Parity with Cronometer and MyFitnessPal

This page is the working answer to one question: what would it take for Fuel to stand beside
Cronometer and MyFitnessPal for everyday food and body tracking, without giving up its
local-first design?

It lists what is already done, what was added in this pass, what is a deliberate difference,
and what is still missing. It is not a marketing comparison: a feature is **Done** only when
the code and a test or a build check exist in this repository.

## The product boundary

Fuel is a local-first tracker. There is no account, server, analytics, background branded-food
API or wearable connection. That is not a temporary gap. A feature that needs one of those
things is listed as a **deliberate difference**, not as a missing checkbox. The one exception
is an Open Food Facts barcode lookup that the user starts; it sends only the barcode.

The two reference apps are large products with different trade-offs. Fuel aims for parity on
the daily loop a person actually uses — find food, log it, see the numbers, review progress —
not on catalog size or social features.

## Status

| Area | Status | Where it lives |
| --- | --- | --- |
| Food database, instant search, typo tolerance, synonyms | **Done** | 448 curated whole foods, `src/lib/search.ts` |
| Custom foods with label values | **Done** | `src/ui/sheets/foods.ts`, `src/lib/store.ts` |
| Barcode scanning with optional Open Food Facts lookup | **Done** | Scan-to-label form with barcode attached, local link, user-started online prefill and fallback |
| Diary, four meals, edit, move, delete, undo | **Done** | Today and entry sheets |
| Copy a meal, repeat a day, saved plates | **Done** | `repeatMeal`, `logPlate` |
| Recipes derived from ingredients | **Done** | `src/lib/recipes.ts` |
| Recipe file import and export | **Done** | `src/lib/recipe-import.ts`, `src/lib/recipe-export.ts`, `src/ui/sheets/recipe-import.ts`, Settings |
| Macro targets, auto or manual | **Done** | `autoTargets`, Settings |
| **Goal presets** (maintain, cut, lean bulk, high protein, custom five-target form) | **Done** | `src/lib/goal-presets.ts`, `src/ui/sheets/goals.ts` |
| **Multi-day logging** (one food into up to seven days) | **Done** | `logFoodToDates`, `src/ui/sheets/food.ts` |
| **Micronutrient report, trend and density score** (7/30 days; 30/90 trend) | **Done, partial data** | `src/lib/nutrients.ts`, `src/ui/sheets/nutrients.ts` |
| Local product and menu import (CSV/JSON, optional barcodes) | **Done** | `src/lib/product-import.ts`, `src/ui/sheets/product-import.ts` |
| Health CSV import (weight and vitals) | **Done** | `src/lib/health-import.ts`, `src/ui/sheets/health-import.ts` |
| Adaptive target suggestion from observed maintenance | **Done** | `src/lib/adaptive-target.ts`, Progress |
| Plan single foods alongside recipes | **Done** | `PlannedMeal.foodId`, Plan |
| Saved weeks (repeating meal plans) | **Done** | `PlanWeek` in `src/lib/store.ts`, `src/ui/sheets/plan-weeks.ts`, Plan |
| Training programme builder | **Done** | `src/lib/programme.ts`, `src/ui/sheets/programme.ts`, Train |
| Goal line, goal progress, 30-day changes and 90-day measurement chart | **Done** | `src/lib/body-progress.ts`, `src/ui/charts.ts`, Progress |
| **Progress photos** (local only) | **Done** | `src/lib/photos.ts`, `src/ui/sheets/photos.ts` |
| **Logging streaks** | **Done** | `src/lib/streaks.ts`, `src/ui/sheets/streaks.ts` |
| **Glucose and ketones** | **Done** | `src/ui/sheets/vitals.ts`, `src/lib/vital-format.ts` |
| Water, fasting, weight, measurements, sleep, blood pressure, resting heart rate | **Done** | Today and Progress |
| Exercise and strength logging, volume, check-ins | **Done** | Train and Progress |
| Weekly report, CSV journal, JSON backup, automatic folder backup | **Done** | Progress and Settings |
| Cloud sync and multi-device accounts | **Deliberate difference** | Local-first, no server |
| Hosted branded catalog and proprietary food API | **Deliberate difference** | Optional public lookup and local label entry instead |
| AI photo or voice logging | **Deliberate difference** | No model, no upload |
| Wearable, HealthKit and step-count sync | **Deliberate difference** | Manual vitals only; no sensor or health-store access |
| **Custom micronutrient targets** (optional, per nutrient) | **Done** | Settings editor, `src/ui/sheets/micro-targets.ts`, report overrides |
| Restaurant menus | **Done, local import** | CSV/JSON menu items become custom foods; no hosted menu catalog |
| Social feed, challenges, friends | **Deliberate difference** | Not a social product |
| Ads or data sale | **Deliberate difference** | No ads, no account |

## Barcode-to-label capture and optional online lookup

When a code is not in the local link table, scanning stops and the custom-food form opens with
the barcode attached and marked **Linked on save**. The user can type the label values, or
choose **Find it online** to send only the barcode to Open Food Facts, a public, crowd-sourced
database with millions of packaged products. Nothing else leaves the device. A complete match
fills the product name, serving, calories and macros from the per-100 g label values for
review. Saving the form writes a normal custom food, links the barcode and opens the portion
sheet. The next scan is local and can work offline. A match is never saved automatically.

The form also offers **Link a food** for an existing food. Open Food Facts is not a guarantee.
It may have no match, incomplete nutrition values, or values that differ from the package. If
the label is incomplete, the form fills only the name and the user enters the missing values.
No result fills false zeros. The data is under the Open Database License; the filled status
links to the Open Food Facts page. The public read API allows 15 product requests per minute
per address, so there is no automatic retry loop. The lookup is one request at a time and
stops when the form closes or the user chooses **Link a food**.

## Micronutrient coverage, stated honestly

Sodium, total sugars and saturated fat are present for **337 of 448** starter foods. They were
already in the table and remain per 100 g.

The extra micronutrient set now holds **25** nutrients: calcium, iron, potassium,
magnesium, zinc, phosphorus, copper, manganese, selenium, vitamins A, C, D, E and K, thiamin,
riboflavin, niacin, vitamin B6 and B12, folate, pantothenic acid, biotin, choline, iodine and
chloride. Where values exist they come from USDA FoodData Central SR Legacy (2018-04). A row
must agree on the name and calories/macros, or be an explicit reviewed row for a common food
or composite. For automatic matches, existing sugar, saturated fat and sodium values act as a
fingerprint: a close difference is accepted only when salt, rounding or normal recipe
variation explains it, and every flagged row is checked by hand. Manual rows use an exact
source description and a macro limit instead.
The generated map has **314 of 448** foods. The v2.4.0 card added 16 reviewed rows (oils,
apple juice, canned tuna in oil, burgers, burritos, nachos, quesadilla, rotisserie chicken,
gravy and breads) and unblocked apple juice and canned tuna in oil. The v2.5.0 pass added
three more (canned sweetcorn, white bread roll and baguette) and added SR Legacy ids for
pantothenic acid (274 foods) and choline (266 foods). The 2018-04 release has no biotin,
iodine or chloride rows, so those three keys come only from labels, custom foods, product
import and tracker import, and are never filled with invented starter values.

- Missing rows stay missing. The report shows **No data**, never zero. Trace values that
  round to 0.00 are skipped rather than stored as a false zero.
- The nutrient sheet states the real coverage and counts entries that carried extra values.
- `scripts/build-micronutrients.ts` regenerates the map. It downloads the source only when the
  extracted CSV is absent.
- Known-bad rows are blocked by id: bran flakes, kefir, pork sausage, sparkling water and
  mashed sweet potato stay absent because only branded or wrong-form rows fit them.
- The first reviewed expansion grew the map by 80 matches and checked the generator's
  178-row lower-confidence list. The roadmap pass added 54 explicit rows (295 foods); the
  v2.4.0 pass added 16 more (311 foods) and the v2.5.0 pass added 3 (314 foods). Every new
  row was checked against its source row and macro ceiling.
- `avocado-oil` stays out of the manual table because its SR Legacy row carries no extra
  micronutrients. Biotin, iodine and chloride have no SR Legacy rows at all.

The remaining gap is real: 134 starter foods have no extra micros. Composite dishes, regional
foods and branded items are the hardest to match. Adding a food to the map is a data task,
not a UI task.

## v2.5.0 product spec cards

The three cards in [spec-v2.5.0.md](spec-v2.5.0.md) shipped in v2.5.0 on 19 December 2026
and close the remaining in-boundary roadmap. The stored state version stays 3; every change
is additive.

| Card | Result | Tests |
| --- | --- | --- |
| Full-label micronutrients | 20 → 25 extra keys; references for pantothenic acid, biotin, choline, iodine and chloride; 39-column journal; SR Legacy supplies choline and pantothenic acid only | `micros.test.ts`, `nutrients.test.ts`, import and journal suites |
| Wider USDA coverage | 3 reviewed rows (canned sweetcorn, white bread roll, baguette); coverage 311 → **314 of 448**; blocked foods stay absent | `micros.test.ts` asserts 314 |
| Recipe import and export | Local CSV/JSON recipe files, id/name matching, preview, skips and limits, one-commit save, unknown trust, portable export with food names; export round trips including repeated names and large books | 15 in `recipe-import.test.ts` |

## v2.4.0 product spec cards

The four cards in [spec.md](spec.md) shipped in v2.4.0 on 19 December 2026. The stored state
version stays 3; every new field is optional.

| Card | Result | Tests |
| --- | --- | --- |
| Fuller micronutrient coverage | 10 → 20 extra keys; 16 reviewed USDA rows; coverage 295 → **311 of 448** | `micros.test.ts`, `nutrients.test.ts`, import and journal suites |
| Saved weeks | Named weeks of planned meals by weekday; add or replace a week's plan; skip missing sources; undo delete; cap 50; migration and merge | 17 in `plan-weeks.test.ts` |
| Training programme builder | 1–52 week programmes from routines; active week, progress and done marks; routine-linked sessions; delete routine prunes days | 15 in `programme.test.ts` |
| Body and progress depth | Goal line and progress line from all-history weigh-ins; 30-day measurement and body-fat change; 90-day metric chart with chips | 22 in `body-progress.test.ts` plus goal-line tests in `charts.test.ts` |

Saved weeks and programme cards share the store and pure modules with the rest of the app;
`tests/mirror.test.ts` adds two upgrade tests proving a clean 2.3.0 mirror (no `planWeeks` or
`programmes`) is migrated rather than adopted, and malformed new arrays fall back to
migration.

## Three-month roadmap wave

The tasks for 15 December 2026 – 15 March 2027 are kept in [roadmap.md](roadmap.md). All six
cards and the release gate landed in one pass (the micronutrient count has since grown from
295 to 311 with the v2.4.0 card and 314 with v2.5.0):

| Card | Result | Tests |
| --- | --- | --- |
| Local product and menu import | CSV/JSON products become custom foods; per-serving to per-100 g conversion; kJ handling; explicit zeros kept; optional barcode links; preview; duplicates skipped; one-commit save | 15 |
| Wider micronutrient coverage | 54 reviewed USDA rows; coverage 241 → 295 (now **314 of 448** after v2.4.0 and v2.5.0) | `micros.test.ts` asserts 314 |
| Transparent nutrient-density score | Report score with formula, coverage and data gate; missing nutrients excluded | 35 across nutrient and sheet suites |
| Adaptive target suggestion | Progress suggests a target from maintenance and the goal; applies as manual targets only on request | 13 |
| Plan any food | Optional `foodId` on planned meals; Recipes/Foods picker with typo-tolerant search; shopping-list grams; migration | 18 |
| Health CSV import | Weight and vitals with kg/lb, ranges, zero ketones, preview, existing-values-win merge and one-commit save | 15 |

The audit pass added `tests/food-form.test.ts` (3 tests) for blank versus explicit-zero
custom-food labels and shared CSV parsing for all three import paths.

## Earlier parity pass

The earlier work followed the parallel-delivery cards in `github.com/bindles/skills`: file-disjoint
cards, one flat wave, integration between waves, then full checks.

| Card | Owned paths | Check |
| --- | --- | --- |
| Nutrient report and trend | `src/lib/nutrients.ts`, `src/ui/charts.ts`, `src/ui/sheets/nutrients.ts`, `tests/nutrients.test.ts`, `tests/nutrients-sheet.test.ts`, `tests/charts.test.ts` | 30 tests |
| Custom micronutrient targets | `src/lib/nutrition.ts`, `src/lib/nutrients.ts`, `src/lib/store.ts`, `src/ui/sheets/micro-targets.ts`, `tests/micro-targets.test.ts`, `tests/micro-targets-sheet.test.ts` | 12 tests |
| Goal presets | `src/lib/goal-presets.ts`, `src/ui/sheets/goals.ts`, `tests/goal-presets.test.ts`, `tests/goals-sheet.test.ts` | 20 tests |
| Progress photos | `src/lib/photos.ts`, `src/ui/sheets/photos.ts`, `tests/photos.test.ts` | 9 tests |
| Multi-day logging | `src/ui/sheets/food.ts`, `src/lib/multi-day.ts`, `tests/multi-day.test.ts` | 12 tests |
| Streak stats | `src/lib/streaks.ts`, `src/ui/sheets/streaks.ts`, `tests/streaks.test.ts` | 12 tests |
| Glucose and ketones | `src/ui/sheets/vitals.ts`, `src/lib/vital-format.ts`, `tests/vitals.test.ts` | 8 tests |

The shared foundation was integrated before the wave: nested `micros` on foods, entries,
plates and custom foods; recipe totals that fail closed when one ingredient is unknown;
journal columns; CSV import aliases; `logFoodToDates`; extra-micro totals; and the glucose and
ketone fields in the vital model.

A polish pass then closed the gaps the first wave left: a typed ketone `0.0` now saves through
the form; custom goals set all five targets and keep typed numbers while presets are compared;
the report builds in one pass, sums each food's full contribution to top sources, ranks only
vitamins and minerals, and uses the age-based vitamin D reference. Progress photos use a
constant-time card lookup, show their count and size, and open a full-size view. The streak
sheet has a readable legend, and multi-day logging has a reset. `bun run bench` also checks the
report: 15,000 synthetic entries over 30 days build in **15–25 ms** on this machine.

## Verification

- `bun test`: **663 pass, 0 fail** across 54 files (15,969 assertions).
- `npx tsc --noEmit`: clean.
- `npm run build`: clean; 339 modules transformed. Startup JS is 262.00 kB (75.81 kB gzip);
  CSS is 76.79 kB (14.27 kB gzip); the lazy progress chunk is 74.19 kB (22.32 kB gzip),
  settings is 101.08 kB (27.62 kB gzip), train is 49.90 kB (14.24 kB gzip), plan is 17.75 kB
  (5.57 kB gzip), scan is 6.88 kB (2.93 kB gzip), the foods form is 20.07 kB (6.68 kB gzip),
  and the micronutrient-target sheet is 9.05 kB (3.59 kB gzip). The whole `dist` is
  1,245,930 bytes (1,245.9 KB): installed core 791,580 bytes (791.6 KB) plus optional scanner
  454,350 bytes (454.4 KB).
- `bun run bench`: all checks pass.
- Deployed on 19 December 2026: final build preview operation
  `7d5dc045-2d82-461f-b7cc-c31fc910d6fb` and production operation
  `5a62cdc5-4b71-4568-815f-f951726eae42` succeeded, after the first pair
  `5c3c4783-c32a-4da1-b94b-2f7eb21a2e0c` and `d2d42fbd-0f30-43e6-b413-f9859deca049`.
  https://fuel.freebuff.site and https://fuel-n81xlm-preview.freebuff.site serve
  `index-BQYJ0_C_.js` (262,004 bytes) and `settings-Cx7KHvoW.js` (101,076 bytes) with the
  recipe buttons, security headers, `index.html` 200, missing-asset 404, SPA fallback and
  service-worker cache `fuel-b4d781f5e8`. A fresh desktop Chromium profile loaded the live app:
  all five routes rendered, Settings showed v2.5.0, the targets sheet had 25 fields with the
  new references, the nutrient report showed 22 of 25 with values, and a recipe CSV
  import/export round trip worked; the only console error was the host's Cloudflare beacon
  blocked by CSP. The `v2.5.0` tag stays at release commit `ef537b0`; the polish copy fix and
  receipts are post-tag commits on `main`. Real-device checks remain **UNVERIFIED**.
- The v2.5.0 card tests cover 25 micro keys across the report, density score, targets, label
  form, importers and 39-column journal, three new reviewed food rows and 314-food coverage,
  recipe CSV/JSON parsing, matching, limits, skipped-recipe row counts, the export round trip
  (including a 204-recipe book with repeated names and a 60-ingredient recipe), the store
  action and the import sheet; a Settings test renders the Data card, checks both recipe
  buttons and the recipe-file copy, clicks Export recipes and opens the import sheet. The
  v2.4.0 tests still
  cover saved weeks, programme status and the builder, body-change windows, goal progress and
  the dashed goal line. Sheets and cards are covered by happy-dom tests; no real-device run is
  claimed.
- The roadmap wave was checked in Chromium after the audit fixes: the Settings Data entries
  opened the product and health import sheets, and local test files rendered previews (1
  product ready, 1 skipped; 3 health dates, 2 weigh-ins, 15 vital values, 6 existing values
  kept, 0 rows skipped). Clicking **Import** wrote both files (toasts: `1 product imported ·
  1 barcode linked · 1 skipped` and `Imported 2 weigh-ins and 15 vital values · 6 existing or
  repeated values kept`). The custom-food form created a food with explicit zero values and
  saved an edit from 400 to 420 kcal per 100 g. Plan's Foods tab added Banana to breakfast,
  the shopping list showed 118 g, and it was removed cleanly. The nutrient report showed the
  thin-data message at 1 logged day and 53 / 100 (10 of 10 nutrients, 7 logged days) on
  seeded data; Progress showed a 2,400 kcal adaptive suggestion (214 below 2,614 kcal), and
  **Use suggested target** wrote manual targets and left the profile unchanged. The original
  seeded local state was restored after the check. The audit had fixed the explicit-zero, kJ,
  single-commit import, shared CSV parser and Plan food-search findings; those fixes are
  covered by tests. Earlier checks in Chromium covered the nutrient trend, scan-to-label
  form, optional Open Food Facts prefill and CSP allowance.
- The folder picker, two tabs, iPhone share sheet, Firefox download, progress photos, camera
  scan and photo decode, reload persistence, print and recipe file import/export still need a
  human browser and phone. The photo path uses IndexedDB and canvas, which Bun tests cannot
  exercise.

## Remaining work, in order

The in-boundary roadmap is closed as of v2.5.0. What stays open is deliberate or waits on a
source that does not exist yet:

1. **Starter-food values for biotin, iodine and chloride.** SR Legacy (2018-04) has no rows
   for them; choline and pantothenic acid cover 266 and 274 of 448 foods. A reviewed source
   would be needed before more starter values could be added honestly. Labels, custom foods,
   product import and tracker import already carry all 25 keys.
2. **Composite-dish coverage.** 134 of 448 starter foods still have no extra values; most are
   composite dishes, regional items or branded foods without a defensible USDA row. Add
   reviewed rows only when an exact source row exists.
3. **Live wearable and HealthKit sync.** Deliberate difference: a local CSV import covers
   weight and vitals; there is no live connection or health-store integration.
4. **Hosted branded food and restaurant-menu catalogs.** Deliberate difference: local product
   and menu import plus the optional Open Food Facts lookup cover the compatible path.
5. **Out-of-boundary roadmap items.** Cloud sync, accounts, AI features and a native store
   wrapper conflict with the local-first boundary or need a product decision beyond a
   release. Web recipe fetching stays out because it conflicts with the no-network default;
   local recipe import and export now exist.
