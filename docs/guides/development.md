# Developing Fuel

This guide is for changing the code. It assumes you have read the
[README](../../README.md) for the product and [Using Fuel](using-fuel.md) for the behaviour.

Fuel is a static Vite app with no backend in the normal path. The interesting parts are the
data model, the pure maths, the persistence layer and the service worker. The UI is vanilla
TypeScript and one CSS file.

---

## Requirements

- **Node.js 20.19 or newer** — Vite 7 requires it. `package.json` declares the floor.
- **npm** — the checked-in lockfile is the source of truth.
- **Bun** — the test runner and benchmark runner (`npm test` and `npm run bench` call it).
  A recent Bun is enough; no Bun-specific runtime APIs are used by the app itself.
- A modern browser for development. Camera scanning needs a secure context or localhost.

No database, API key, Docker container or cloud account is required for local development.

---

## First run

```bash
npm install
npm run dev -- --host 127.0.0.1
```

Open <http://127.0.0.1:5173>. The dev server is deliberately bound to loopback.

| Command | What it does |
| --- | --- |
| `npm run dev` | Vite dev server with hot reload |
| `npm run build` | `tsc --noEmit` then a production build into `dist/` |
| `npm run preview` | Serve the production `dist/` locally |
| `npm test` | Bun test suite |
| `bun scripts/build-micronutrients.ts` | Rebuild the USDA extra-micronutrient map |
| `npm run bench` | Search/target/recipe benchmark with assertions |
| `npm run icons` | Regenerate the PWA PNG icons from code |

The service worker is registered only in production builds. Development never serves stale
cached chunks, which is why `npm run dev` is the normal inner loop.

---

## Project map

```
index.html                  app shell, inline boot styles, PWA meta
public/theme-init.js        pre-paint theme restore, outside the module graph
public/sw.js                offline shell (cache name replaced at build time)
src/main.ts                 boot, shell, tab routing, global actions, update handoff
src/styles.css              tokens, layout, components, light/print overrides
src/ui/routes.ts            route names, validation and intent preloads
src/ui/actions.ts           lazy sheet entry points and one-dialog guard
src/ui/dom.ts               icons, toasts, modal sheet, confirm dialog
src/ui/charts.ts            canvas charts
src/lib/store.ts            state, selectors, mutations, demo data, coach persistence
src/lib/db.ts               IndexedDB + localStorage mirror
src/lib/auto-backup.ts      folder backup schedule, verified writes, safety copies, encryption state
src/lib/backup-folder.ts    File System Access names, read/write/verify, listing and cleanup
src/lib/backup-crypto.ts    PBKDF2-SHA256 + AES-GCM backup envelope
src/lib/backup-health.ts    pure Today warning selector
src/lib/nutrition.ts        BMR/TDEE, macro targets, extra micros, MET burn (pure)
src/lib/nutrients.ts        7/30-day report, density score, 30/90-day trend and references (pure)
src/lib/programme.ts        programme status, week progress and day marks (pure)
src/lib/body-progress.ts    30-day body changes and goal progress (pure)
src/lib/adaptive-target.ts  maintenance-based target suggestion (pure)
src/lib/product-import.ts   product/menu CSV and JSON import, per-serving conversion (pure)
src/lib/health-import.ts    health CSV parsing, validation and merge plan (pure)
src/lib/recipe-import.ts    recipe CSV/JSON parsing, matching, preview plan and limits (pure)
src/lib/recipe-export.ts    portable recipe JSON without coach trust (pure)
src/lib/csv.ts              shared CSV parsing for tracker, product, health and recipe imports (pure)
src/lib/goal-presets.ts     maintain/cut/bulk/high-protein target presets (pure)
src/lib/streaks.ts          current, best and monthly logging streaks (pure)
src/lib/multi-day.ts        next-seven-days window and multi-select helpers (pure)
src/lib/vital-format.ts     labels, units and formatting for all seven vitals
src/lib/recipes.ts          ingredient maths and per-serving Food derivation (pure)
src/lib/search.ts           pair index, scoring, widening, edits, synonyms (pure)
src/lib/coach/*.ts          restrictions, safety, What fits, weekly review (pure)
src/data/foods.ts           448 curated foods and household portions
src/data/micronutrients.ts  generated USDA extra micros for 314 foods
src/data/activities.ts      MET table
src/data/exercises.ts       strength library, volume and PRs (pure)
src/views/*.ts              Today (eager), Plan, Train, Progress, Settings (lazy)
src/ui/sheets/*.ts          food, recipe, activity, strength, weight, plan-weeks, programme, recipe-import, notes, onboarding…
tests/*.test.ts             unit, integration and built-output tests
scripts/bench.ts            benchmark and assertions
scripts/build-micronutrients.ts USDA SR Legacy matcher and generated map
scripts/sw-version.mjs      build-derived service-worker cache name
scripts/make-icons.mjs      dependency-free PNG icon generator
```

The full data model is in the [README](../../README.md#data-model).

---

## How a render works

1. `main.ts` boots, applies the saved theme and reads the synchronous mirror.
2. `hydrateMirror()` fills the store immediately; `load()` reconciles IndexedDB just after.
3. `startUi()` paints the shell and calls `renderApp()` for the current hash route.
4. Today is imported eagerly. The other routes are dynamic imports; the nav preloads them on
   pointer/focus intent.
5. A mutation calls a store function, which updates state and notifies subscribers. `main.ts`
   re-renders the current view.
6. Persistence is debounced; `pagehide` and `visibilitychange` flush it.

There is one view render at a time. A render token prevents an older lazy import from
overwriting a newer route after a fast navigation. Charts are released before a re-render and
recreated by the new view.

### State and persistence

`src/lib/store.ts` owns the state shape and selectors. Keep derived values in pure functions
where possible:

- targets and macro maths → `nutrition.ts`,
- recipe nutrition → `recipes.ts`,
- coach rules → `coach/`,
- date keys → `date.ts`,
- trends → `trend.ts`.

`src/lib/db.ts` writes to IndexedDB and mirrors to `localStorage`. The mirror is read
synchronously at boot; IndexedDB wins only when its `savedAt` is newer. Do not add a second
storage path without a migration story.

### Backup and encryption

`src/lib/auto-backup.ts` owns the folder schedule, verified writes, safety copies, restore,
cleanup and encryption state. `src/lib/backup-folder.ts` owns the File System Access helpers
and has no scheduling; keep it that way. `src/lib/backup-crypto.ts` owns the
PBKDF2-SHA256 + AES-GCM envelope. `src/lib/backup-health.ts` is the pure warning selector
for Today. The folder handle is stored in IndexedDB under `backup-folder`; the encryption
passphrase is never written to IndexedDB or `localStorage`.

### Sheets

Sheets are native `<dialog>` elements. Use `src/ui/actions.ts` for lazy loading and the
one-dialog guard. Every sheet must:

- close cleanly on Escape and its close button,
- restore focus to the control that opened it,
- release chart/video/interval resources synchronously,
- tolerate a missing `close` event (some embedded Chromium builds do not dispatch it).

The mobile sheet is full height with a backdrop; the desktop panel is centered. Test both.

---

## Extending the app

### Add a food

1. Add an entry to `src/data/foods.ts` with a unique `id`, per-100 g kcal/protein/carb/fat,
   fibre and any known sodium/sugar/sat-fat values.
2. Add household portions where they are meaningful.
3. Add diet/allergen tags in `src/data/foodRestrictions.ts` if the food is a plain ingredient
   with predictable tags. Do not guess: unknown is safer than a wrong tag.
4. Run `npm test`; the starter-table tests assert unique ids and portions.

### Add an activity

Add a MET entry to `src/data/activities.ts` and a test for the burn calculation if the
activity exercises a new path. Use the existing `kcal = MET × 3.5 × kg / 200 × minutes`
formula; do not special-case a duration.

### Add an exercise

Add the name and muscle group to `src/data/exercises.ts`. Volume and personal-best maths is
generic; a new exercise should not need new UI. If it needs a different load convention, add
that to the data model and tests first.

### Add a route

1. Add the name to `src/ui/routes.ts` and its preload.
2. Add the branch in `renderApp()` in `src/main.ts` with a dynamic import.
3. Add the view module under `src/views/` using the existing head/card patterns.
4. Add the nav link to the rail and tab bar in `shellMarkup()`.
5. Add the route to the tests that assert the route list; the service worker discovers chunks
   from the build manifest, so no manual cache list is needed.

### Add a sheet

1. Add an `open…` action in `src/ui/actions.ts`.
2. Keep the sheet module lazy; import it only inside the action.
3. Use `openSheet()` from `dom.ts` for focus, backdrop and cleanup.
4. Add a test for the action guard and any pure logic the sheet owns.

### Change stored data

Changing `State` is a migration, not a field addition:

1. Update the type and the default state.
2. Add a migration path for older mirrors/IndexedDB snapshots.
3. Update backup import validation and merge rules.
4. Add tests for old data, missing fields and malformed values.
5. Update the data model table in the README.

Never trust an imported backup. Validate types, bound numbers and reject before writing.

### Add CSS

- Prefer a token in `:root` and a light override in the existing light block.
- The app supports explicit `data-theme="light"` and the system preference; update **both**
  the explicit and `@media (prefers-color-scheme: light)` blocks.
- Do not hardcode a dark surface in a component. If a component must stay dark in both themes
  (the camera stage, the toast), say why in a comment.
- Check 320 px, 390 px and desktop; check focus-visible, reduced motion and print.
- A screenshot in both themes is part of the release check for a visual change.

---

## Testing

```bash
npm test
npm test -- tests/core.test.ts        # one file, if your Bun version supports the filter
npm run build                         # includes the strict type check
npm run bench
```

The suite uses Bun's test runner and happy-dom. It currently has **663 tests across 54 files**.
Test files are grouped by behaviour, not by file:

| File | Focus |
| --- | --- |
| `core.test.ts` | dates, targets, units, trends, recipes, search, import safety |
| `complete.test.ts` | v2 migration, water/fast/notes/vitals, copy, plans, strength, custom foods |
| `coach.test.ts` | coverage, fail-closed rules, safety, What fits |
| `coach-phase-two.test.ts` | weekly review, decisions, recipe rebuild |
| `insights.test.ts` | eight rules and their sample guards |
| `mirror.test.ts` | clean mirror fast path, migration, upgrade |
| `actions.test.ts` | lazy sheets, one-dialog guard, onboarding race |
| `routes.test.ts` | tab validation and no-op preloads |
| `scan.test.ts` | scan-to-label capture, barcode linking, online prefill, scanner fallback and media mocks |
| `product-lookup.test.ts` | Open Food Facts mapping, serving maths, request errors |
| `backup-import.test.ts` | wrapped/bare files, malformed data, size ceiling |
| `backup-folder.test.ts` | names, verification, listing, cleanup plan, filename-date fallback, newer check, lock |
| `backup-crypto.test.ts` | encryption round trip, wrong passphrase, tamper, envelope |
| `backup-health.test.ts` | failed, paused, stale and locked warning selection |
| `auto-backup.test.ts` | dated names, exact read-back, aborts, encryption failure, stale-tab conflict, safety copies, folder restore, cleanup deletion |
| `today-backup-warning.test.ts` | warning kinds, nudge suppression, links |
| `service-worker.test.ts` | built-output shell, cache version, offline list |
| `built-output.test.ts` | built assets and service worker |
| `sites-worker.test.ts` | security headers and 404 behaviour |
| `sw-version.test.ts` | cache-name derivation |
| `shipped.test.ts` | shipped source/version consistency |
| `production-assets.test.ts` | manifest, icons and inline-script policy |
| `product-import.test.ts` | product/menu CSV and JSON, per-serving conversion, kJ, explicit zeros, validation, duplicates, barcode links, one-commit save |
| `recipe-import.test.ts` | recipe CSV/JSON grouping, id and name matching, custom foods, limits and errors, export round trip, store action, sheet preview and import |
| `plan-any-food.test.ts` | single-food plans, migration, logging, shopping list, missing foods, typo search |
| `adaptive-target.test.ts` | thresholds, floors, goal directions, apply-to-manual-targets |
| `health-import.test.ts` | health CSV columns, units, ranges, existing data, preview plan, one-commit save |
| `food-form.test.ts` | custom-food form blank versus explicit-zero fields and edit round-trip |
| `plan-weeks.test.ts` | saved weeks: save, apply, replace, skip, undo, cap, migration, merge and sheet flows |
| `programme.test.ts` | programme status, builder store, migration, merge, sheet and the Train programme card |
| `body-progress.test.ts` | 30-day body-change windows, goal progress, goal-line chart and the Progress body cards |

### What to test

- Pure maths and rules: direct unit tests, including bounds and “unknown”.
- Store mutations: idempotency, snapshots, undo and merge behaviour.
- Built output: the service worker manifest, cache name and asset list.
- Browser-only behaviour: a short manual pass; automation cannot replace a real camera or
  install prompt.

### What not to do

Do not weaken an assertion to make a build pass. If a test is wrong, fix the test with a
reason. Do not skip the built-output tests when changing `vite.config.ts`, `public/sw.js`,
`index.html` or the asset manifest; those are where offline bugs live.

---

## Performance budget

The current measured numbers are:

| Item | Current |
| --- | --- |
| Startup JS | 262.00 KB (75.81 KB gzip) |
| CSS | 76.79 KB (14.27 KB gzip) |
| First-screen JS + CSS | 338.8 KB (90.1 KB gzip) |
| Installed offline core | 791.6 KB |
| Whole build | 1,245.9 KB |
| Lazy barcode decoder | 454 KB (117 KB gzip), not installed |

Treat these as a budget, not a target to fill. A change that adds a dependency to the eager
path needs a reason. Re-run `npm run bench` and inspect `dist/asset-manifest.json` after a
change that affects the build; the service worker cache name is derived from the assets, so a
new chunk should not require a manual version bump.

The benchmark is not a substitute for a browser measurement. If you add a chart or a new
eager module, measure the first screen in a production build, not the dev server.

---

## Deployment

### Static output

`npm run build` writes a self-contained `dist/`:

- `index.html`, `theme-init.js`, `manifest.webmanifest`, `sw.js`,
- hashed JS/CSS chunks,
- icons and the optional barcode decoder.

Serve `dist/` from any static host that supports SPA fallback and HTTPS. The app uses a
history hash (`#today`, `#plan`, …), so the server does not need special route rewrites for
the five routes; a missing file-like asset should still return a real 404, not the app shell.

### Sites

`sites.manifest.json` points at `sites.worker.js` and `./dist`, with `spa: true`. The worker
serves static assets and falls back to `index.html` for app routes, while returning 404 for a
missing file-like path. It also sets the security headers used by the live deployment. After
changing the worker or the build, deploy the new `dist/` through the Sites manifest; the
service worker cache name changes with the build.

Do not upload `node_modules`, source maps or secrets. The build output contains no API keys;
there is no server key in the app.

Deployment receipts:

- **v2.5.0, 19 December 2026** — Sites project Fuel (`39485eff-2d47-4eb3-a772-9d763ce50af5`).
  The final polish build: preview deploy operation
  `7d5dc045-2d82-461f-b7cc-c31fc910d6fb` (07:19:40–07:19:42 UTC,
  https://fuel-n81xlm-preview.freebuff.site) and production deploy operation
  `5a62cdc5-4b71-4568-815f-f951726eae42` (07:20:10–07:20:13 UTC,
  https://fuel.freebuff.site; the older https://fuel-n81xlm.freebuff.site URL redirects with
  307), after the first pair `5c3c4783-c32a-4da1-b94b-2f7eb21a2e0c` and
  `d2d42fbd-0f30-43e6-b413-f9859deca049`. Both environments serve `index-BQYJ0_C_.js`
  (262,004 bytes), `settings-Cx7KHvoW.js` (101,076 bytes) and service-worker cache
  `fuel-b4d781f5e8`. HTTP checks passed for the security headers, `index.html` 200,
  missing-asset 404 and SPA fallback. A fresh desktop Chromium profile loaded the live app,
  rendered all five routes, showed v2.5.0 and 25 micronutrient fields, and completed a recipe
  CSV import plus export/re-import round trip with no app console errors. The `v2.5.0` tag
  stays at release commit `ef537b0`; the polish copy fix and receipts are post-tag commits on
  `main`. Real-device checks remain **UNVERIFIED**.

### GitHub

The repository's GitHub Actions workflow runs the install, build and tests on push and pull
request. Keep the lockfile in sync. Do not commit `dist/` unless the deployment process for
that host specifically requires checked-in output; the normal path is to build in CI or at
release time.

---

## Release checklist

Run this before publishing a build:

1. **Version** — bump `package.json` and `src/lib/version.ts` together. They are asserted to
   match. Tag the commit with the same version.
2. **Types** — `npm run build` must pass `tsc --noEmit`.
3. **Tests** — `npm test` must be green; note the exact count in the release notes.
4. **Bench** — `npm run bench` for the engine assertions and latency baseline.
5. **Build** — inspect the emitted sizes and the asset manifest. Confirm the barcode decoder
   is outside the install list.
6. **Routes** — open Today, Plan, Train, Progress and Settings at 320 px and desktop. Check
   dark and light, keyboard focus and no horizontal overflow.
7. **Offline** — serve `dist/`, let the worker install, stop the server, then reload every
   route and the food sheet. A deep link (`/#plan`) falls back to the cached shell; the hash
   still routes after boot.
8. **Update** — with two tabs open, confirm the update waits for the last tab and that the
   Reload button does not strand the other tab.
9. **Data** — export JSON, import it into a clean profile, merge a second file and confirm no
   duplicate ids. Exercise a malformed file and confirm refusal. Preview a small product CSV,
   health CSV and recipe CSV/JSON in **Settings → Data**, confirm the counts, and import;
   confirm duplicate or existing rows are kept, and export and re-import the recipes.
10. **Camera fallback** — type a barcode, link it to a food, scan it again. Try an unknown
    code: the label form must open with the barcode attached. Check **Find it online**, **Link
    a food** and that saving links the code. Live camera is a manual check on a real device.
11. **Screenshots** — capture the changed screens in both themes. A visual change is not
    verified by a type check.
12. **Deploy** — preview first, verify the built asset names, headers and a missing-asset 404,
    then publish production if that is the intent. Record the deployment receipt.

Do not mark a release verified from a successful upload alone. Open the deployed app in a
browser and check that it renders, the console is clean and the data paths still work.

## Real-device checks

These checks cover browser APIs that a desktop mock cannot prove. Run them on the live site
(https://fuel.freebuff.site, v2.5.0), the preview build
(https://fuel-n81xlm-preview.freebuff.site) or a local production build (`npm run build`, then
serve `dist/`).
Each check below states the device, the exact steps, the pass criteria, the fail criteria and
what to record. Record the tester, date, device, OS and browser version next to each result.
Until a person runs a check on that device, its result is **UNVERIFIED**, and no release note
may claim a real-device result that is not recorded here.

| Check | Device and browser | Tester / date | Result |
| --- | --- | --- | --- |
| Folder picker | Chrome Android 132+ or desktop Chromium | — | **UNVERIFIED** |
| Two tabs | Desktop Chromium, two tabs of one build | — | **UNVERIFIED** |
| iPhone share sheet | iPhone Safari, current iOS | — | **UNVERIFIED** |
| Firefox download | Desktop Firefox, current release | — | **UNVERIFIED** |
| Progress photos | Desktop Chromium and iPhone Safari | — | **UNVERIFIED** |
| Camera scan and photo decode | Android Chrome with BarcodeDetector; iOS Safari or desktop without it for the fallback decoder | — | **UNVERIFIED** |
| Reload persistence | Desktop Chromium and iPhone Safari | — | **UNVERIFIED** |
| Print | Desktop Chromium and Firefox, A4 and Letter preview | — | **UNVERIFIED** |
| Recipe file import/export | Two browsers or devices, one without a custom food used by the exported recipe | — | **UNVERIFIED** |

### Folder picker

**Device:** Chrome Android 132+ or desktop Chromium, served over HTTPS or localhost.

1. Open **Settings → Data** and choose **Choose backup folder**.
2. Pick an empty local folder and allow write access.
3. Log one food. Wait for the card to say **Verified**. Confirm the folder contains
   `fuel-YYYY-MM-DD.json`.
4. Reload the app. Reconnect the folder if the browser asks. Choose **Back up now** and
   confirm the file is replaced and still verifies.
5. Choose **Restore from folder**. Confirm the file is listed and the preview shows the entry.

**Pass:** the picker opens, the card verifies the file, the file exists in the folder, a reload
can reconnect, **Back up now** replaces it, and restore lists it.

**Fail:** the picker does not open, write access is denied, the file is missing, a reload cannot
reconnect, the card does not verify, or restore does not list the file.

**Record:** device, OS, browser version, whether the picker opened, the backup filename
shown, and the exact step if it failed.

Result: **UNVERIFIED** — no real folder-picker run recorded.

### Progress photos

**Device:** Desktop Chromium and iPhone Safari, current versions.

1. Open **Progress → Open photos**. Add a JPEG, PNG and WebP at different sizes; a photo
   larger than 15 MB must be refused with a readable message.
2. Confirm the stored image is downscaled to at most 1200 px on its long edge.
3. Reload the app. Confirm the photos are still there and that the dates and notes survived.
4. Delete one photo and confirm the browser prompt; confirm it is gone after a reload.
5. Export JSON. Confirm the file contains no photo data and that restoring the JSON does not
   remove the local photos.
6. In a private window or with IndexedDB blocked, confirm the sheet shows the unavailable
   message instead of failing silently.

**Pass:** each supported type is stored, reloaded, deleted and excluded from JSON, and the
blocked case is explained.

**Fail:** a photo is uploaded, lost on reload, included in JSON, or the sheet fails without a
message.

**Record:** device, OS, browser version, each file type and size tried, the stored pixel size,
whether the photos survived reload, and the exact step if it failed.

Result: **UNVERIFIED** — no real browser photo run recorded.

### Two tabs

**Device:** Desktop Chromium, two tabs of the same build, one connected backup folder.

1. Connect a backup folder in the first tab and log one food. Wait for **Verified**.
2. Open a second tab of the same build. Log a different food there and wait for **Verified**.
3. Log one food in the first tab. It must stop with **Another tab changed the backup file
   after this tab last checked**. The file must still contain the second tab's entry.
4. In the second tab, log one food and wait for **Verified**.
5. In the browser settings, remove this site's folder permission (Chrome:
   `chrome://settings/content/filesystem`). Reload the first tab, then reconnect. It must stop
   again with the same message, and the file must not change.
6. Reload the first tab again. Access is now granted, so choose **Back up now**. Confirm it
   verifies and replaces the file with this tab's data.

**Pass:** no write replaces the other tab's file until this tab reloads with access, and that
reload writes again.

**Fail:** a write replaces the other tab's file, or the card reports success when the file did
not change.

**Record:** browser version, the messages shown in both tabs, whether the file changed when it
should not have, and the exact step if it failed.

Result: **UNVERIFIED** — no real two-tab run recorded.

### iPhone share sheet

**Device:** iPhone Safari, current iOS, build served over HTTPS.

1. Open **Settings → Data** on iPhone Safari and tap **Save backup**.
2. Confirm the iOS share sheet opens with a JSON file.
3. Save it to **Files**. Open that file through **Import backup** and confirm the food entries
   and settings arrive.

**Pass:** the share sheet opens with a JSON file, the file saves to Files, and Import backup
reads it.

**Fallback:** if this iOS Safari reports that file sharing is not supported, the download is
the intended path. Save and import that file, and record “fallback” rather than a failure.

**Fail:** the button does nothing, the file is missing or unreadable, or the share sheet opens
without a file on a version that supports file sharing.

**Record:** iPhone model, iOS version, whether the share sheet opened with a file or fell back
to download, the file name, and the exact step if it failed.

Result: **UNVERIFIED** — no real iPhone run recorded.

### Firefox download

**Device:** Desktop Firefox, current release.

1. Open **Settings → Data** in desktop Firefox and choose **Save backup**.
2. Confirm `fuel-YYYY-MM-DD.json` downloads.
3. Import that file through **Import backup** and confirm the food entries and settings arrive.

**Pass:** the JSON downloads and Import backup reads it.

**Fail:** no download starts, the file opens in a tab instead of downloading, or Import backup
rejects it.

**Record:** OS, Firefox version, the downloaded file name, and the exact step if it failed.

Result: **UNVERIFIED** — no real Firefox run recorded.

### Recipe file import and export

**Device:** Two browser profiles or devices (for example desktop Chromium and iPhone Safari),
with one recipe that uses a custom food; the second profile does not have that custom food.

1. On the first device, create or import a recipe with a starter food and a custom food, then
   choose **Settings → Data → Export recipes**. Confirm `fuel-recipes-YYYY-MM-DD.json`
   downloads (or opens the share sheet where the browser offers one).
2. On the second device or profile, open **Settings → Data → Import recipes** and pick the
   exported file with the real file picker. Confirm the preview lists the recipe as ready and
   the custom-food ingredient as skipped with the message `No local food matches`.
3. Choose **Import recipes**. Confirm the recipe appears under Recipes with the starter
   ingredient, correct servings and derived nutrition, and is marked as not coach-checked.
4. Import the same file again. Confirm it reports no new recipes and keeps the import button
   disabled. Choose a non-CSV/JSON file and confirm a readable error.

**Pass:** the export file downloads or shares; the second device previews it before writing;
the missing custom food is listed as a skipped ingredient instead of failing the recipe; the
imported recipe is loggable with the remaining ingredients; a second try has nothing new.

**Fail:** no file is produced, the picker cannot select it, the preview crashes or hides the
skipped ingredient, the recipe is not saved, or the second try duplicates it.

**Record:** devices, OS and browser versions, file name, ready and skipped counts, and the
message shown for the missing custom food.

Result: **UNVERIFIED** — no two-device recipe file run recorded.

### Camera scan and photo decode

**Device:** Android Chrome with native `BarcodeDetector` for the live scan; iOS Safari or a
desktop browser without `BarcodeDetector` for the fallback decoder and photo decode.

1. Open **Scan** on a phone with a known product barcode and allow camera access. Point at
the barcode until it is read; confirm the food or link sheet opens.
2. Deny camera permission (or open in a browser with no camera) and confirm a readable
   message plus the manual digit path. Enter the digits and confirm the same result.
3. Scan an unknown code. Confirm the custom-food form opens with the barcode attached. Save
   it, scan again and confirm the new link is found locally.
4. On a browser with `BarcodeDetector`, use photo import on a clear barcode image and confirm
   the code is decoded. On iOS Safari (or a browser without `BarcodeDetector`), confirm photo
   import is hidden or explained and the lazy fallback decoder downloads on first camera use.
   Repeat once after the server is stopped to confirm the decoder chunk is cached.

**Pass:** live scan reads a clear barcode, the denied/no-camera path explains itself and digit
entry still works, an unknown scan keeps the barcode, a saved link is found offline, and
photo decode works where supported or is clearly unavailable.

**Fail:** camera denial has no readable fallback, an unknown scan loses the barcode, the
fallback decoder is not cached or no offline result is shown, or decode crashes or hangs.

**Record:** device, OS, browser version, whether `BarcodeDetector` was present, the barcode
used, and the exact step if it failed.

Result: **UNVERIFIED** — no real camera scan or photo-decode run recorded.

### Reload persistence

**Device:** Desktop Chromium and iPhone Safari, current versions.

1. On a local production build, log one food and add a weight, a measurement, a vital, a
   saved week and an active programme. Note the count of each.
2. Reload the page. Confirm every count, the saved week's meals, the active programme's week
   and the goal progress line survive.
3. Close the tab or app completely, reopen it and confirm the same data is present.
4. Open **Settings → Data** and confirm the version reads **2.4.0**. Export a JSON backup and
   confirm it contains `planWeeks`, `programmes` and `"version": 3`.
5. On iPhone, add the app to the Home Screen, launch it from the icon and confirm the data
   survives.

**Pass:** the logged data, saved week, programme, goal progress and version survive a reload,
a cold reopen and an installed launch, and the export carries the new fields with version 3.

**Fail:** any new item disappears after reload, the app opens with an empty state, or the
export lacks the new fields.

**Record:** device, OS, browser version, each item lost, and the exact step if it failed.

Result: **UNVERIFIED** — no real reload-persistence run recorded.

### Print

**Device:** Desktop Chromium and Firefox, print preview at A4 and Letter (real paper if
available).

1. Open **Progress** and scroll to **Weekly report**.
2. Choose **Print**. Confirm the browser print dialog opens with only the weekly report
   visible: navigation, sheets, `.print-hide` buttons and the other cards are hidden.
3. Switch between dark and light, preview again and confirm the report is readable in both.
4. Save as PDF for A4 and Letter. Confirm the header shows `Fuel · weekly report` with the
   date range, the stats table and notes are complete, and nothing is clipped.

**Pass:** the dialog opens, only the report prints, both themes are readable, and the A4 and
Letter PDFs are not clipped.

**Fail:** other cards print, the report is blank or unreadable in one theme, or the page is
clipped.

**Record:** OS, browser version, theme, paper size, whether a real printer was used, and the
exact step if it failed.

Result: **UNVERIFIED** — no real print preview or paper output recorded.

---

## Debugging notes

### Service worker

- In production, a navigation goes to the network first and falls back to the cached shell. A
  hard reload does not necessarily replace an active worker; use the app's update flow or
  unregister it in DevTools → Application.
- If a deployed origin shows the browser's own network-error page while `curl` gets a 200, the
  installed worker is answering with an unusable cached shell. Unregister it in DevTools →
  Application → Service Workers and reload; the fix belongs in `public/sw.js`.
- The cache name is derived from the emitted assets and shell files. If the name is unchanged
  after a code change, the build did not change the relevant files.
- Vite preview and module imports disagree about `Vary: Origin`; the worker matches same-origin
  assets with `ignoreVary`.

### Persistence

- The synchronous mirror is `localStorage['fuel.state.v1']`; the primary copy is IndexedDB.
  If a page looks stale, compare `savedAt` on both before deleting anything.
- A killed tab may leave IndexedDB slightly behind the mirror. The boot path reconciles only
  when IndexedDB is newer.
- Do not clear site data while testing unless you have an export; there is no server copy.

### Scanner

- `BarcodeDetector` is not available everywhere. The fallback chunk is lazy and large; test
  the no-camera and permission-denied paths without a real camera.
- The manual digit path is the reliable test path in a desktop browser.

### Light theme

- Check the explicit `data-theme="light"` and the system preference. They are separate CSS
  blocks by design.
- Hardcoded dark surfaces are the usual culprit. Search for `background: #0` / `#1` and give
  the component a token or an explicit light override.
- The hero has its own gradient; changing it to `background-color` alone will leave the dark
  gradient in place. Override the full `background`.

### Print

The weekly report is the only printable surface. Other cards are hidden in `@media print`;
the browser print dialog is the PDF path. Test with a real print preview when changing layout.

---

## Code style

- TypeScript strict mode; no `any` unless the boundary genuinely requires it.
- Prefer pure functions for maths and rules; keep them out of DOM code.
- Keep route/view modules focused. A new feature that needs a new dialog belongs in
  `src/ui/sheets/`, not in a view's render function.
- Use the existing tokens and components before adding a new visual primitive.
- Comments should explain a decision or a trap, not restate the code.
- No background network calls in the app path. A network feature must be user-started,
  disclose what leaves the device, fail offline with a local fallback, and be covered by the
  CSP and tests. The Open Food Facts lookup is the current example.

---

## Still unverified

The development host cannot verify every platform. These remain manual checks:

- the folder picker, two tabs, iPhone share sheet, Firefox download and recipe file
  import/export — see [Real-device checks](#real-device-checks),
- progress photos: capture, downscale, reload and local-only backup exclusion,
- camera scan and photo decode: live detection, the real ZXing fallback decoder, torch and
  photo decoding,
- reload persistence, including an installed iPhone launch,
- print: the system print dialog, paper output and A4/Letter PDF previews,
- iOS Safari install and standalone launch,
- an import through a real file picker from an externally edited file, including product
  CSV/JSON, recipe CSV/JSON and health CSV files (the import buttons were clicked in
  Chromium with programmatic file selection and the seeded state was restored; the real OS
  picker with an external file remains manual),
- screen-reader traversal,
- live deployment behaviour on a phone with a flaky connection.

Report those as unverified rather than inferring success from a desktop mock.

---

## Related

- [Using Fuel](using-fuel.md) — the user manual.
- [How Fuel was built](how-fuel-was-built.md) — the product and engineering story.
- [README](../../README.md) — features, measurements and data model.
