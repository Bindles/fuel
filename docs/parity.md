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
| Macro targets, auto or manual | **Done** | `autoTargets`, Settings |
| **Goal presets** (maintain, cut, lean bulk, high protein, custom five-target form) | **Done** | `src/lib/goal-presets.ts`, `src/ui/sheets/goals.ts` |
| **Multi-day logging** (one food into up to seven days) | **Done** | `logFoodToDates`, `src/ui/sheets/food.ts` |
| **Micronutrient report, trend and density score** (7/30 days; 30/90 trend) | **Done, partial data** | `src/lib/nutrients.ts`, `src/ui/sheets/nutrients.ts` |
| Local product and menu import (CSV/JSON, optional barcodes) | **Done** | `src/lib/product-import.ts`, `src/ui/sheets/product-import.ts` |
| Health CSV import (weight and vitals) | **Done** | `src/lib/health-import.ts`, `src/ui/sheets/health-import.ts` |
| Adaptive target suggestion from observed maintenance | **Done** | `src/lib/adaptive-target.ts`, Progress |
| Plan single foods alongside recipes | **Done** | `PlannedMeal.foodId`, Plan |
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

The first micronutrient pass adds ten more nutrients: calcium, iron, potassium, magnesium,
zinc, vitamin A, vitamin C, vitamin D, vitamin B12 and folate. Values come from USDA FoodData
Central SR Legacy (2018-04). A row must agree on the name and calories/macros, or be an
explicit reviewed row for a common food or composite. For automatic matches, existing sugar,
saturated fat and sodium values act as a fingerprint: a close difference is accepted only when
salt, rounding or normal recipe variation explains it, and every flagged row is checked by
hand. Manual rows use an exact source description and a macro limit instead.
The generated map has **295 of 448** foods. The roadmap wave adds 54 explicit reviewed rows
with an exact SR Legacy description and a checked macro ceiling.

- Missing rows stay missing. The report shows **No data**, never zero.
- The nutrient sheet states the real coverage and counts entries that carried extra values.
- `scripts/build-micronutrients.ts` regenerates the map. It downloads the source only when the
  extracted CSV is absent.
- Known-bad rows are blocked by id. `apple-juice` would otherwise borrow a baby-food
  apple-and-peach row with a vitamin C value that is clearly wrong for plain juice; brand-only
  rows also stay absent when the starter food is generic.
- The first reviewed expansion grew the map by 80 matches and checked the generator's
  178-row lower-confidence list. The next pass added 22 explicit rows, and this pass adds 54
  more explicit rows. Every new row was checked against its source row and macro ceiling.

The remaining gap is real: 153 starter foods have no extra micros. Composite dishes, regional
foods and branded items are the hardest to match. Adding a food to the map is a data task,
not a UI task.

## Three-month roadmap wave

The tasks for 15 December 2026 – 15 March 2027 are kept in [roadmap.md](roadmap.md). All six
cards and the release gate landed locally in one pass:

| Card | Result | Tests |
| --- | --- | --- |
| Local product and menu import | CSV/JSON products become custom foods; per-serving to per-100 g conversion; kJ handling; explicit zeros kept; optional barcode links; preview; duplicates skipped; one-commit save | 15 |
| Wider micronutrient coverage | 54 reviewed USDA rows; coverage 241 → **295 of 448** | `micros.test.ts` asserts 295 |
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

- `bun test`: **580 pass, 0 fail** across 50 files (8,296 assertions).
- `npx tsc --noEmit`: clean.
- `npm run build`: clean; 332 modules transformed. Startup JS is 203.91 kB (63.51 kB gzip);
  CSS is 76.30 kB (14.17 kB gzip); the lazy scan screen is 6.88 kB (2.93 kB gzip), the foods
  form is 20.07 kB (6.68 kB gzip), and the micronutrient-target sheet is 8.27 kB
  (3.41 kB gzip). The whole `dist` is 1,148,239 bytes (1,148.2 KB): installed core 693,889
  bytes (693.9 KB) plus optional scanner 454,350 bytes (454.4 KB).
- `bun run bench`: all checks pass.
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
- The folder picker, iPhone share sheet, Firefox download, two-tab backup conflict, camera
  scan, photo capture and reload persistence still need a human browser and phone. The photo
  path uses IndexedDB and canvas, which Bun tests cannot exercise.

## Remaining work, in order

1. **Continue micronutrient coverage.** 153 of 448 foods still have no extra values. Add more
   reviewed USDA matches, especially composites, and keep the review list current. This is the
   largest honest gap against Cronometer.
2. **Recipe import from a local file.** Recipe import from a URL stays deferred because it
   conflicts with the no-network default (CORS, CSP and privacy). A local recipe file import is
   the compatible next step.
3. **Live wearable and HealthKit sync.** A health CSV import is now available; a live
   connection or health-store integration stays out of scope for the local-first design.
4. **Hosted branded food and restaurant-menu catalogs.** Local product and menu import covers
   the compatible path; a hosted catalog or proprietary menu API remains a deliberate
   difference.
5. **Full-label micronutrient coverage.** The report still covers sodium, sugars, saturated
   fat and ten extra vitamins and minerals; the rest of the label stays unknown unless a
   custom food or product import supplies it.
