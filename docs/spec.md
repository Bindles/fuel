# Fuel product spec — v2.4.0

> **Status: shipped in v2.4.0 (19 December 2026). Superseded by
> [spec-v2.5.0.md](spec-v2.5.0.md).** All four cards and the release gate are done. The
> real-device checks remain **UNVERIFIED** until a person records a run in the
> [development guide](guides/development.md#real-device-checks).

This spec defines the v2.4.0 Fuel release. It replaces the dated roadmap as the working
document: a card is done only when its requirements and acceptance checks are met in this
repository. The completed 15 December 2026 – 15 March 2027 wave stays in
[roadmap.md](roadmap.md) as a record.

## Product boundary

Fuel is a local-first calorie and training tracker. It has no account, server, analytics,
background network call or wearable connection. Everything in this release stays inside that
boundary: data comes from the local database, a local file the user selects, or a static
dataset shipped with the build.

The release has four feature cards and one manual-check gate. The running version becomes
**2.4.0**.

## Card 1 — Fuller micronutrient coverage

Today Fuel tracks sodium, sugars and saturated fat plus ten extra vitamins and minerals
(calcium, iron, potassium, magnesium, zinc, vitamins A, C, D and B12, and folate). The extra
set covers 295 of 448 starter foods. The report and density score therefore describe only
part of a label.

### Requirements

1. The tracked extra set grows from ten to **twenty** nutrients:
   - minerals: calcium, iron, potassium, magnesium, zinc, **phosphorus, copper, manganese,
     selenium**;
   - vitamins: A, C, D, **E, K, thiamin, riboflavin, niacin, B6**, B12 and folate.
2. Each new nutrient has a stable key, label, unit, input ceiling and daily reference:
   - phosphorus (mg, 700), copper (mg, 0.9), manganese (mg: 2.3 men / 1.8 women),
     selenium (µg, 55);
   - vitamin E (mg, 15), vitamin K (µg: 120 men / 90 women), thiamin (mg: 1.2 men / 1.1
     women), riboflavin (mg: 1.3 men / 1.1 women), niacin (mg: 16 men / 14 women),
     vitamin B6 (mg: 1.7 men / 1.5 women at age 51+, otherwise 1.3).
3. The data stays generated from USDA FoodData Central SR Legacy (2018-04) by
   `scripts/build-micronutrients.ts`. The generator adds the new USDA nutrient ids, keeps its
   name, macro and fingerprint checks, and keeps the reviewed manual-row rule (exact source
   description plus the 0.8 macro ceiling). No safety block is removed unless the food gets
   a reviewed manual row.
4. Add reviewed manual rows for the new label nutrients only where a defensible SR Legacy
   row exists. Apple juice and canned tuna in oil are re-reviewed against their plain rows
   and unblocked. Foods with no defensible row stay absent. The coverage count rises from
   295 to **311 of 448** foods.
5. Every surface that carries extra nutrients uses the twenty keys without a separate list:
   the nutrient report, density score, 30/90-day trend, custom micronutrient targets, the
   custom-food form, product CSV/JSON import, diary CSV import and the CSV journal. New
   nutrient columns have readable aliases in both importers and stable journal column names.
6. Unknown stays unknown and an explicit zero stays a real value. Missing nutrients are
   never counted as zero in averages or the density score.

### Acceptance criteria

- `tests/micros.test.ts` asserts coverage of 311 foods, spot values for several new
  nutrients and new manual rows, and that blocked foods remain absent.
- A generator rerun against the cached SR Legacy dataset produces the same map.
- Report, density, trend, custom targets, food form, product import, diary CSV import and
  journal tests pass with twenty keys, including unit handling (mg vs µg) and explicit zero.
- The pre-existing 580 tests are updated only where they state a count or total that the
  spec changes on purpose.

## Card 2 — Saved weeks (repeating meal plans)

Fuel can plan a single week today. A user who repeats a weekly menu must copy or rebuild it
each week.

### Requirements

1. A saved week stores a name and a list of planned items relative to Monday: weekday
   0–6, meal, recipe or food reference, and servings. It holds no dates.
2. From the Plan view, **Save this week** stores the planned meals of the shown week as a
   named saved week. An empty week is refused with a readable message. Names are trimmed,
   capped at 80 characters, and default to “My week” when blank.
3. A saved week can be applied to any week shown in Plan. Its items land on the same weekday
   in the target week.
   - **Add** appends the items.
   - **Replace** removes the target week's planned meals first, and only after a
     confirmation that states how many planned meals will be replaced.
   - Items whose recipe or food no longer exists are skipped; the rest still apply.
   - Applying touches the saved week's last-used time so recent weeks sort first.
4. Saved weeks can be deleted with an undo toast. The list is capped at 50; adding a new
   week drops the least recently used one.
5. Saved weeks travel in the JSON backup and merge import (dedupe by id; imported items
   must resolve against merged foods/recipes). Old plans and older backups keep loading.
6. The Plan header opens a **Saved weeks** sheet that lists saved weeks, saves the shown
   week, applies a week, and deletes one. The shopping list needs no change: it already
   aggregates whatever is planned in the shown week.

### Acceptance criteria

- Pure store tests cover save, blank name, empty week refusal, apply-add, apply-replace,
  missing reference skipping, deletion order, cap, undo snapshot, migration and merge.
- A DOM test drives the sheet: save a week, apply it to another week, confirm replace, and
  delete with undo.
- Existing plan tests keep passing.

## Card 3 — Training programme builder

Routines save one workout; there is no way to plan several weeks of sessions from them.

### Requirements

1. A programme stores a name, a start date (normalised to Monday), a length of 1–52 weeks,
   and at most one routine per weekday. It is created only when at least one weekday has a
   routine, and only with routines that still exist.
2. One programme can be active at a time. Adding a programme makes it active; another
   saved programme can be made active or stopped. Programmes can be edited (name, start,
   length, days) and deleted; ids and creation time stay on edit.
3. Starting a routine session records `templateId` on the saved strength session. Editing
   a session keeps that link. Deleting a session removes the completion mark.
4. A planned day counts as **done** only when a strength session exists on that exact date
   with the matching `templateId`. Other workouts on that date do not count.
5. The Train view shows a **Programme** card:
   - the active programme's name, `Week X of Y` and a progress bar of completed sessions;
   - this programme week's planned days with routine name, date and done mark;
   - a **Start** button for each not-done day in an active week. A session started for a
     day that is today or in the past is saved on that day; a day later this week is saved
     today;
   - before the start date it says when the programme starts; after the last day it says
     when it ended;
   - when no programme exists, it offers **Build programme**.
6. A **Programmes** sheet lists saved programmes, creates and edits them, sets the active
   one, stops it, and deletes it with confirmation. It explains that a routine must exist
   first when none is saved.
7. Deleting a routine removes its days from every programme; a programme left with no days
   is removed. Programmes travel in the JSON backup and merge import; old backups load
   unchanged.

### Acceptance criteria

- Pure tests cover week index and boundaries (day before start, first day, last day, day
  after end), this-week dates, done detection by date plus `templateId`, and totals.
- Store tests cover validation, Monday normalisation, single active programme, edit,
  stop, delete, routine deletion pruning, migration and merge.
- DOM tests cover the sheet (create, edit, activate, delete) and the Train card (schedule,
  done mark, Start opening the strength sheet with the routine and date).
- Existing training and routine tests keep passing.

## Card 4 — Body and progress depth

Progress shows the latest measurements and a weight trend, but no goal line on the chart,
no goal progress, and no measurement trend.

### Requirements

1. **Goal line and progress.** When a goal weight is set, the weight chart draws a dashed
   goal line with a label. A progress line states the percent of the way from the earliest
   weigh-in on record to the goal, and the kilograms or pounds still to go. When the user
   has reached or passed the goal, the line says so. Without a goal, nothing is invented.
2. **Measurement 30-day change.** Each measurement tile shows the latest value and its
   change over the last 30 days, measured from the earliest reading inside that window to
   the latest reading. With one reading it says so; with none in the window it says so.
3. **Measurement trend chart.** The Measurements card has chips for the measurement fields
   that have data and a line chart of the selected field over the last 90 days, with the
   first and last date on the axis and a plain-language change line. The chart follows the
   light and dark palette and uses the existing canvas chart helper.
4. **Body-fat 30-day change.** The Vitals card adds the body-fat change over 30 days using
   the same rule as the measurement tiles.
5. Weight, measurements and vitals remain local; no new data is stored for these views.

### Acceptance criteria

- Pure tests cover the 30-day window, single-reading and no-reading cases, a reading older
  than the window, and goal progress for lose, gain, reached, passed and invalid inputs.
- Chart tests confirm the goal line is drawn only when a goal is supplied and stays inside
  the plotted range.
- A Progress view test renders the goal progress line, 30-day measurement change text,
  metric chips and the chart canvas; clicking a chip switches the selected metric.
- Existing Progress, adaptive-target and chart tests keep passing.

## Manual-check gate — real-device checks

The development host cannot exercise every browser API. The Real-device checks section in
[docs/guides/development.md](guides/development.md#real-device-checks) must give, for each
check (folder picker, two tabs, iPhone share sheet, Firefox download, progress photos,
camera scan and photo decode, reload persistence, print), the device, exact steps, pass
criteria, fail criteria and what to record. Until a person runs a check on that device, its
result is **UNVERIFIED**. No release note may claim a real-device result that is not
recorded there.

## Release gate

- `bun test` passes with the new tests; `npx tsc --noEmit` is clean; `npm run build` and
  `bun run bench` pass.
- Measured test counts and build sizes are refreshed in README, parity and the changelog.
- README, changelog, parity, user guide, development guide and build story describe the four
  cards and the new counts.
- One independent audit of the release changes is done, and its worthwhile findings are
  fixed and checked.
- Version is **2.4.0** in `package.json` and `src/lib/version.ts`. The change is committed
  on `main`, tagged `v2.4.0`, pushed to `Bindles/fuel`, and a GitHub release is created.

## Out of scope for this release

- Biotin, pantothenic acid, choline, iodine and chloride (data is too sparse in SR Legacy
  for a useful row set).
- Recipe import from a local file, repeating weekly plans beyond saved weeks, hosted
  catalogs, cloud sync, accounts, wearables and AI.
- Live deployment of the new build.
