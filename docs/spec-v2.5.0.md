# Fuel product spec — v2.5.0

> **Status: shipped (19 December 2026).** This spec defines the v2.5.0 release and
> supersedes [spec.md](spec.md) (the shipped v2.4.0 spec). The real-device checks remain
> **UNVERIFIED** until a person records a run in the
> [development guide](guides/development.md#real-device-checks).

This is the third pass through the roadmap: the v2.4.0 release closed the dated roadmap
wave, and the remaining in-boundary items were recorded in [parity.md](parity.md) and the
build story. This release finishes them. After v2.5.0 the only roadmap items left open are
the deliberate differences listed under “Out of scope”.

## Product boundary

Fuel is a local-first calorie and training tracker. It has no account, server, analytics,
background network call or wearable connection. Everything in this release stays inside that
boundary: data comes from the local database, a local file the user selects, or a static
dataset shipped with the build. A recipe is never fetched from a web page.

The release has three feature cards and one manual-check gate. The running version becomes
**2.5.0**. The stored state and backup version stays **3**: the new nutrients live inside the
existing optional `micros` object, and recipe import uses the existing `recipes` array, so
every change is additive.

## Card 1 — Full-label micronutrients

Fuel tracks 20 extra vitamins and minerals. Five nutrients common on labels are still absent:
biotin, pantothenic acid, choline, iodine and chloride. A user copying a full label still
cannot record them.

### Requirements

1. The extra set grows from 20 to **25** keys: `pantothenicAcid`, `biotin`, `choline`,
   `iodine`, `chloride`.
2. Each has a label, unit, input ceiling and daily reference:
   - pantothenic acid (B5): mg, reference 5 (adult AI);
   - biotin (B7): µg, reference 30 (adult AI);
   - choline: mg, reference 425 women / 550 men (adult AI);
   - iodine: µg, reference 150 (adult RDA);
   - chloride: mg, reference 2,300 (adult AI, about the chloride in 5.8 g of salt). It is an
     essential nutrient, so it uses the goal tone like the other vitamins and minerals, not
     the upper-limit tone used for sodium.
3. The generator adds the SR Legacy nutrient ids it can read: pantothenic acid (`1170`),
   biotin (`1176`), choline (`1180`) and iodine (`1100`). The 2018-04 SR Legacy release has
   rows for pantothenic acid and choline only; it has no biotin, iodine or chloride rows.
   Those three keys therefore appear only when a label, custom food, product import or diary
   import supplies them. Zero starter-food rows are filled with invented values.
4. The regenerated map holds **314 of 448** foods: 274 carry pantothenic acid and 266 carry
   choline. The other 134 starter foods stay unknown rather than borrowing an unrelated row.
5. Every surface uses the 25 keys without a separate list: nutrient report, density score,
   30/90-day trend, custom micronutrient targets, custom-food form, product CSV/JSON import,
   diary CSV import and the CSV journal. Column aliases:
   - product and diary import: `pantothenic acid` / `vitamin b5`, `biotin` / `vitamin b7`
     (µg/mcg accepted), `choline`, `iodine` (µg/mcg), `chloride`;
   - journal: `pantothenic_acid_mg`, `biotin_ug`, `choline_mg`, `iodine_ug`, `chloride_mg`
     (39 columns with the existing 14).
6. Unknown stays unknown and an explicit zero stays a real value. Missing nutrients are never
   counted as zero in averages or the density score.

### Acceptance criteria

- `tests/micros.test.ts` asserts 25 keys, coverage of 314 foods, the per-nutrient counts for
  pantothenic acid and choline, spot values, and that biotin, iodine and chloride are absent
  from every starter food.
- `tests/nutrients.test.ts` asserts the five references (including choline by sex) and the
  density total of 25.
- Import, journal, product import, sheet and shipped tests pass with 25 keys, 39 journal
  columns and explicit zero handling.

## Card 2 — Wider USDA coverage

After the v2.4.0 pass 137 starter foods have no extra micronutrient values. The remaining
gap is mostly composite dishes, branded foods and regional items. Each release should close
what can be closed honestly with reviewed rows.

### Requirements

1. Review the unmatched starter foods against SR Legacy and add manual rows only where a
   defensible row exists: exact source description, same food form, and macro distance at or
   below the generator's 0.8 ceiling.
2. Three foods gain reviewed rows in this pass:
   - canned sweetcorn → `Corn, sweet, yellow, canned, vacuum pack, regular pack` (macro
     distance 0.55; closest generic canned row);
   - white bread roll → `Rolls, french` (0.24; closest white roll row);
   - baguette → `Bread, french or vienna (includes sourdough)` (0.79, the same row already
     used for sourdough bread, at the macro ceiling).
3. Coverage rises from 311 to **314 of 448** foods. The five blocked foods (bran flakes,
   kefir, pork sausage, sparkling water, mashed sweet potato) stay blocked; `avocado-oil`
   stays absent because its SR Legacy row carries no extra nutrient value. No safety block is
   removed.
4. Every manual row records its source id, exact description, macro distance and a short
   reason in the generator's review output.

### Acceptance criteria

- A generator rerun against the cached SR Legacy dataset reports `Matched 314 of 448 foods`
  and prints the three new rows with their macro distances.
- `tests/micros.test.ts` asserts spot values for the three new rows and keeps the five
  blocked foods absent.

## Card 3 — Recipe import and export

Recipes can only be built by hand, one ingredient at a time, and cannot move between devices
except inside a whole-diary JSON backup. The remaining in-boundary roadmap item is a local
recipe file.

### Requirements

1. **Import.** Settings → Data offers **Import recipes**, which opens a sheet that reads a
   local CSV or JSON file on the device. Nothing is uploaded, fetched or looked up online.
   - CSV columns: `recipe`, `servings` (optional), `ingredient` or `food_id`, `grams`. One row
     per ingredient; rows with the same recipe name (case-insensitive) are grouped. Columns
     use the same readable aliases for servings, food id and grams.
   - JSON: a top-level array or `{ "recipes": [...] }` of
     `{ "name", "servings", "ingredients": [{ "foodId" or "food", "grams" }] }`. `food`,
     `ingredient` and `name` are accepted for the ingredient reference.
   - Servings default to 1 and round to 1–100. Grams must round to 1–5,000. Names are
     trimmed and capped at 80 characters (a longer name is skipped, not truncated).
2. **Matching.** Each ingredient must resolve to a starter food or a custom food, by id
   first and then by exact case-insensitive name. Custom foods win name ties. Recipes never
   contain other recipes. An ingredient that matches nothing is skipped and listed with its
   line (CSV) or item number (JSON); the recipe still imports if another ingredient matched.
   A recipe with no usable ingredients is skipped with a reason.
3. **Duplicates and limits.** A recipe whose name already exists (case-insensitive) is
   skipped as a duplicate. Repeated names inside one file import as separate recipes, so a
   Fuel export with duplicate names round trips. A file may hold up to 2,000 recipes, 200
   ingredient rows per recipe, 5,000 CSV rows and 2 MB — well above anything the app's own
   export can hold within 2 MB. Existing recipes are never changed.
4. **Preview and one commit.** The sheet previews ready recipes (ingredient count, total
   grams, servings), duplicates, skipped recipes and skipped rows before anything is saved.
   Skipped recipe counts and skipped row counts are separate, so a dropped recipe shows every
   one of its rows as skipped. **Import N recipes** adds every ready recipe in one store
   commit. Imported recipes get new ids, merged duplicate ingredient lines, and
   `restrictionTrust: 'unknown'` until the explicit Coach check confirms them, like other
   imported recipes. A toast reports added and skipped counts; a second try of the same file
   finds nothing new.
5. **Export.** Settings → Data offers **Export recipes**, which downloads
   `fuel-recipes-<date>.json` with each recipe's name, servings and ingredients
   (`foodId`, `food` name and grams). Coach trust and other device-local flags are not
   written. The file imports back cleanly on the same device, including repeated names,
   books of hundreds of recipes and recipes with dozens of ingredients; on another device a
   starter food matches by id (or by name if it was renamed), and a missing custom food is
   listed as a skipped ingredient instead of failing the recipe.

### Acceptance criteria

- `tests/recipe-import.test.ts` covers CSV grouping, merging, id and name matching, custom
  foods, aliases and semicolons; JSON array and `{ recipes }` forms; skipped ingredient rows,
  skipped recipes with every row of a dropped recipe counted, duplicates, in-file repeated
  names kept, all limits and error codes; export round trip with and without the custom
  food, plus a 204-recipe export with repeated names and a 60-ingredient recipe that imports
  back whole; the store action (one commit, unknown trust, skips, idempotence, repeated
  names in one batch); and the sheet preview, import, second try, broken JSON and oversized
  file.
- A test renders Settings and checks both recipe buttons, the recipe-file copy, the export
  download name and toast, and the import sheet opening.
- Existing import, recipe, store and shipped tests keep passing.

## Manual-check gate — real-device checks

The development host cannot exercise every browser API. The Real-device checks section in
[docs/guides/development.md](guides/development.md#real-device-checks) must keep the device,
exact steps, pass criteria, fail criteria and what to record for every check (folder picker,
two tabs, iPhone share sheet, Firefox download, progress photos, camera scan and photo
decode, reload persistence, print, and recipe file import and export), including the recipe
file check: export recipes, import them on a second device, and confirm the skipped
custom-food ingredient message when that custom food is absent. Until a person runs a check on that device, its result is **UNVERIFIED**. No
release note may claim a real-device result that is not recorded there.

## Release gate

- `bun test` passes with the new tests; `npx tsc --noEmit` is clean; `npm run build` and
  `bun run bench` pass.
- Measured test counts and build sizes are refreshed in README, parity and the changelog.
- README, changelog, parity, roadmap, user guide, development guide and build story describe
  the three cards, the 25 keys, the 314-food coverage and the recipe file format.
- One independent audit of the release changes is done, and its worthwhile findings are
  fixed and checked.
- Version is **2.5.0** in `package.json` and `src/lib/version.ts`. The change is committed
  on `main`, tagged `v2.5.0`, pushed to `Bindles/fuel`, and a GitHub release is created.

## Deployment (post-release)

The final build was deployed after the release on 19 December 2026 to both Sites environments
(project Fuel, `39485eff-2d47-4eb3-a772-9d763ce50af5`): preview operation
`7d5dc045-2d82-461f-b7cc-c31fc910d6fb` (completed 07:19:42 UTC) and production operation
`5a62cdc5-4b71-4568-815f-f951726eae42` (completed 07:20:13 UTC), replacing the first deploy
pair (`5c3c4783-c32a-4da1-b94b-2f7eb21a2e0c`, `d2d42fbd-0f30-43e6-b413-f9859deca049`).
Production is https://fuel.freebuff.site (the older https://fuel-n81xlm.freebuff.site URL
redirects there with 307); preview is https://fuel-n81xlm-preview.freebuff.site. Both serve
`index-BQYJ0_C_.js`, `settings-Cx7KHvoW.js` and service-worker cache `fuel-b4d781f5e8`.
HTTP checks passed for the new asset names, recipe buttons in the settings chunk, security
headers, `index.html` 200, a missing-asset 404 and SPA fallback. A fresh desktop Chromium
profile then loaded the live app: all five routes rendered, Settings showed v2.5.0, the
micronutrient targets sheet had 25 fields with the new references, the nutrient report
showed 22 of 25 with values, a recipe CSV imported with the expected preview counts and
Export recipes round-tripped without coach trust; only the host's Cloudflare beacon was
blocked by CSP. The `v2.5.0` tag stays at release commit `ef537b0`; the polish copy fix and
this receipt are post-tag commits on `main`. Real-device checks remain **UNVERIFIED**.

## Out of scope for this release (deliberate differences)

- Cloud sync, accounts, hosted food or menu catalogs, wearables/HealthKit, AI features and a
  native store wrapper. These are the roadmap items that conflict with the local-first
  boundary or need a product decision beyond a release.
- Web recipe fetching. Reading a URL would break the no-network default; only a user-chosen
  local file is read.
- Starter-food values for biotin, iodine and chloride. SR Legacy has no rows for them; they
  stay label-only until a reviewed source exists.
