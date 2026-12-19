# Using Fuel

Fuel is a local-first calorie and training tracker. It is designed for the ordinary
question a food diary has to answer every day: **what is left, and what should I eat next?**
Everything below runs on your device. There is no account, no sync service and no analytics.

If you only read one section, read [A day with Fuel](#a-day-with-fuel). The rest is a
reference for the parts you use less often.

> **Demo data is optional.** The first-run sheet can load a sample day so you can explore the
> interface before entering your own numbers. Settings also has **Load sample day** later.

---

## Contents

- [Install it](#install-it)
- [First run](#first-run)
- [The screens](#the-screens)
- [A day with Fuel](#a-day-with-fuel)
- [Logging food](#logging-food)
- [Portions, custom foods and barcodes](#portions-custom-foods-and-barcodes)
- [Recipes, plates and repeat logging](#recipes-plates-and-repeat-logging)
- [Planning a week](#planning-a-week)
- [Training](#training)
- [Progress](#progress)
- [Settings and targets](#settings-and-targets)
- [The food coach](#the-food-coach)
- [Data, backups and privacy](#data-backups-and-privacy)
- [Keyboard and accessibility](#keyboard-and-accessibility)
- [Troubleshooting](#troubleshooting)
- [Known limits](#known-limits)

---

## Install it

Fuel is a Progressive Web App (PWA). It installs from the browser, runs full screen and
opens from its own cache after the first visit. There is no App Store or Play Store step.

### Android / Chrome

1. Open the live app or your own deployed copy in Chrome.
2. Use the browser menu (**⋮**) and choose **Add to Home screen** / **Install app**.
3. Chrome may offer its own install prompt; accept it if you want the standalone icon.

### iPhone / iPad / Safari

1. Open the app in Safari.
2. Tap **Share**.
3. Choose **Add to Home Screen**, then **Add**.

### Desktop

Chrome, Edge and other Chromium browsers can install the app from the address bar or the
browser menu. Firefox can use it as a normal tab; installation is optional.

Once installed, the app starts from its cached shell. You can put the phone in airplane mode
after the first successful load and all the core screens still open. The first camera scan in
a browser without `BarcodeDetector` downloads the optional decoder once.

---

## First run

The first-run sheet asks only for the details needed to calculate a starting target:

- **Sex** and **age** — used by the Mifflin–St Jeor equation.
- **Height** and **weight** — metric or imperial.
- **Activity level** — from mostly sitting to very active.
- **Goal** — lose fat, maintain, or build muscle.
- **Rate** — how fast you want to gain or lose, within sensible bounds.

You can load a **sample day** instead of entering details, or skip onboarding and fill in the
profile later. The target is a starting point. It is not a prescription, and it will move
when your profile or logged weight changes.

The app also asks the browser for persistent storage. This is a request, not a guarantee;
keep JSON backups for anything you would hate to lose.

---

## The screens

Fuel has five routes. On a phone they live in the bottom tab bar; on a wide screen they move
to the left rail.

| Screen | The question it answers |
| --- | --- |
| **Today** | What is left today, and what should I log next? |
| **Plan** | What am I going to eat this week? |
| **Train** | What did I lift or run, and what is next? |
| **Progress** | Is the week working, and what should I change? |
| **Settings** | What are my targets, rules, data and app preferences? |

**Today** is the only screen loaded eagerly. The others load when you first open them and are
then kept in the app's cache. The first tap on a route can be a fraction slower; after that it
is local.

---

## A day with Fuel

A typical day looks like this:

1. **Open Today.** The ring shows calories left. `FOOD` is what you have logged, `TARGET` is
   the daily budget, and `TRAINING` is the exercise credit. The line underneath spells out
   the arithmetic: target + training − food.
2. **Log breakfast.** Use the meal's **Add to Breakfast** control, search for a food, choose a
   portion and add it. The ring and macro bars move immediately.
3. **Check the coach.** **What fits?** offers up to three realistic servings that fit the
   remaining budget and the current meal share. They are suggestions, not a target change.
4. **Drink water.** Use **+250 ml** or **+500 ml** in **Daily habits**. The bar is a log, not
   a reminder; it does not nag you.
5. **Train.** Add cardio from Today or open **Train** for a strength session. Training credit
   appears in the budget only if **Credit exercise** is enabled in Settings.
6. **Close the day.** Add a short **Note** if you want context for later. The note is saved
   with the diary and included in JSON and CSV exports.
7. **Review on Sunday or Monday.** Progress shows the last completed Monday–Sunday week and
   offers one change. Accept it, dismiss it, or change your mind later.

You do not have to use every card every day. A food diary that is quick to abandon is worse
than one with fewer features.

---

## Logging food

### Search

Open the food sheet from a meal, the desktop **Log food** button, or `Cmd/Ctrl-K`. Type what
you ate. The search is local and tolerates:

- partial words (`ana` finds **Banana**),
- common typos (`chikn` finds **Chicken**),
- synonyms and regional spellings (`yoghurt`, `coke`),
- household portions (`1 medium`, `1 breast`, `1 cup`).

Results show the food, its default portion, protein and calories. The `+` button adds it to
the selected meal. Use the **Breakfast / Lunch / Dinner / Snacks** chips to change the target
meal without closing the sheet.

### Quick calories

**Quick add** is for a meal you cannot or do not want to break down: a restaurant dish, a
label with only calories, or a one-off. Enter a name and calories; optional protein,
carbohydrate, fat and fibre make the macro averages more useful. The entry is stored like any
other and can be edited later.

### Editing a logged entry

Tap a logged food row to reopen its portion sheet. You can change the portion, move the entry
to another meal, or delete it. Deletions are undoable from the toast. Editing an entry does
not rewrite older entries: nutrition is snapshotted when the food is logged.

### Favourites, recents and usual foods

The food sheet remembers what you log and the portion you used. **Recently logged** is one
tap away. Today's **Usual breakfast** strip shows the foods you repeat for that meal, at their
remembered portions. Logging one is a single tap with Undo.

### Multi-select

In the recent list you can select several foods and add them together. They keep the
nutrition snapshot they had when you added them, and the whole batch is one undoable action.

---

## Portions, custom foods and barcodes

### Portions

Every food has a default household portion and a per-100 g basis. The portion sheet lets you
switch between:

- the household portion (for example, one medium banana),
- grams,
- ounces, if you use imperial units.

The calories and macros scale linearly. The sheet remembers the last portion you used for
that food, so the next log is faster. You can always type an exact gram weight.

### Logging to several days

The portion sheet has a **Log to** row: today plus the next six days. Select one or more
chips and the button becomes **Log to 3 days**. Each selected day gets its own entry snapshot,
so a later edit does not rewrite the others. **Reset** returns the choice to one day. The action
is undoable. Future days count in the diary and budgets, which is useful for planned meals.

### Custom foods

Use **New custom food** when a label does not match the starter table. Enter per-serving or
per-100 g values; Fuel converts between them and keeps the result on the device. Custom foods
appear in search, can be used in recipes and plates, and are included in JSON backups.

The custom-food editor can also store sodium, total sugars, saturated fat and 25 label
nutrients: calcium, iron, potassium, magnesium, zinc, phosphorus, copper, manganese,
selenium, vitamins A, C, D, E, K, thiamin, riboflavin, niacin, vitamin B6 and B12, folate,
pantothenic acid, biotin, choline, iodine and chloride. Values are entered per serving and
converted to per 100 g. A blank field stays unknown; a typed 0 is kept as a real zero.

To add several packaged foods or menu items at once, use **Settings → Data → Import
products**. It reads a local CSV or JSON file (up to 500 rows and 2 MB). Required columns are
`name`, `kcal`, `protein`, `carbs` and `fat`; optional columns are `brand`, `barcode`,
`serving_grams` (default 100), `serving_label`, `fiber` (default 0), `sugar`, `sat_fat`,
`sodium` and the 25 extra micronutrients. Values are per serving and are saved per 100 g;
weights are in g; sodium, calcium, iron, potassium, magnesium, zinc, phosphorus, copper,
manganese, vitamin C, vitamin E, thiamin, riboflavin, niacin, vitamin B6, pantothenic acid,
choline and chloride are in mg; and selenium, vitamins A, D, K and B12, folate, biotin and
iodine are in µg. A kJ energy value is converted to kcal. A blank optional value stays unknown and a typed
0 stays a real zero. A barcode must pass its GTIN check digit. The sheet previews ready rows,
duplicates and skipped rows before writing. Duplicate barcodes and custom foods with the
same name and serving size are skipped; starter foods are never overwritten. The file stays
on the device.

### Barcodes

The camera supports three input paths:

1. **Native BarcodeDetector** in a supporting browser. This is the fastest path.
2. **Bundled ZXing decoder** for browsers without the native detector. It is loaded lazily
   on the first scan and is not part of the offline install until then.
3. **Typed digits** when the camera is unavailable or permission is denied.

When a code is not in your local links, the camera stops and the custom-food form opens with
the barcode attached and marked **Linked on save**. Enter the values from the label. **Create
food** saves a normal custom food, links the code and opens the portion sheet. The next scan
is local and works offline.

When online, the form offers **Find it online**. It sends only the barcode to Open Food Facts,
a public database with millions of packaged products. A complete match fills the name, serving
and label values for you to check. It does not save anything; submit the form to save the food
and link the code. The form also offers **Link a food** to use an existing food instead of
creating a new one.

Open Food Facts may have no match, incomplete nutrition values, or values that differ from the
package. The form says which case applies, links to the source page, and stays open for manual
entry. An incomplete match fills only the name; it never fills false zeros. The lookup is one
request at a time and stops when you close the form or choose **Link a food**. It does not send
your diary, profile or camera frame.

A wrong checksum is rejected before the form opens. Links are stored locally and included in
JSON backups. The **Find it online** step is optional; normal scanning, local food search and
the rest of the app keep working without a connection.

---

## Recipes, plates and repeat logging

### Recipes

A recipe is a named list of ingredients and a serving count. Fuel derives nutrition per
serving from the ingredients, so you never add macros by hand. Recipes can be:

- created from **Plan → New recipe** or from the food sheet's **New recipe**,
- logged from a meal in one tap,
- planned across a week,
- used in the shopping list.

Editing a recipe changes future portions; entries already logged keep the snapshot they had.
An imported recipe with a missing ingredient is marked **Needs repair** rather than silently
losing a row.

### Recipe files

**Settings → Data → Import recipes** adds recipes from a local CSV or JSON file. Fuel reads
the file on this device and never fetches a web page. Each ingredient must match a starter
food or one of your custom foods by id or exact name; recipes cannot contain other recipes.

- **CSV:** columns `recipe`, `servings` (optional), `ingredient` or `food_id`, and `grams`,
  with one row per ingredient. Rows with the same recipe name are grouped. Servings default
  to 1.
- **JSON:** an array or `{ "recipes": [...] }` of
  `{ "name", "servings", "ingredients": [{ "foodId" or "food", "grams" }] }`.

Grams must round to 1–5,000, servings to 1–100, and names are capped at 80 characters. A file
can hold up to 2,000 recipes, 200 ingredients each, 5,000 CSV rows and 2 MB. The sheet
previews ready recipes (ingredients, total grams and servings), duplicate names, skipped
recipes and skipped rows before anything is saved; a dropped recipe counts all of its rows
as skipped. An ingredient that matches no local food is listed and skipped; the rest of its
recipe still imports. Recipe names already in your recipe book are skipped, repeated names
inside one file import as separate recipes, and existing recipes are never changed. Ready
recipes save in one commit and start as not coach-checked until you confirm them.

**Export recipes** downloads `fuel-recipes-<date>.json` with each recipe's name, servings and
ingredients (food id, food name and grams). Coach checks stay on this device. On another
device, starter foods match by id or name; if a custom food is missing, that ingredient is
listed as skipped and the rest of the recipe still imports.

### Plates

A plate is a saved combination of foods or a whole day, stored with the nutrition it had when
you saved it. Use a plate when the meal is stable and you do not want to re-add every row.
Saving a breakfast as a plate and logging it into lunch is a two-tap operation. Plate logs
are undoable.

### Repeat and copy

- **Repeat breakfast / lunch / dinner / snacks** copies a meal from another date into the
  same meal on the current date.
- **Copy day** copies every food entry from one date to another.
- **Duplicate** on a single row copies that row in place.

All three append rows; none overwrite what is already there. Every action has an Undo. The
copied row keeps the nutrition snapshot from the original.

---

## Planning a week

**Plan** is a seven-day strip of meals that can hold a recipe or a single food. Recipes feed
the shopping list ingredient by ingredient; a planned food adds its serving grams.

1. Choose a day in the strip.
2. Add a recipe or a food to breakfast, lunch, dinner or snacks. The picker has **Recipes**
   and **Foods** tabs. **Foods** uses the same typo- and synonym-tolerant search as Log food
   and shows each food's usual portion.
3. Set servings. A planned recipe stores the recipe and serving count; a planned food stores
   the food and serving count.
4. Open **Shopping list** to see every ingredient and planned food in the week, aggregated
   and scaled.
5. Use **Log day** to append the planned meals to Today. A planned food writes a normal
   snapshot entry.

A planned meal can be removed or changed. If a recipe is deleted, dangling plan rows are
cleaned up rather than left pointing at nothing; a missing planned food is skipped safely.
Plans saved before single-food planning still load.

### Saved weeks

**Saved weeks** (beside the week strip in Plan) keeps named copies of a planned week:

1. Pick a week and add meals as usual.
2. Open **Saved weeks**, name it and choose **Save this week**. The week is stored by
   weekday, Monday to Sunday, and is refused when the shown week has no planned meals.
3. Go to another week and choose **Apply** on a saved week. Its meals land on the same
   weekdays. Apply adds to an empty week; when the target week already has planned meals,
   Fuel asks whether to **Add to week** or **Replace week**. Replace clears only that week's
   plan. Diary entries already logged are never touched.

A saved week is a copy, not a live link: editing the plan or the saved week later does not
change the other. Items whose recipe or food has been deleted are skipped on apply. Deleting
a saved week asks first and can be undone from the toast. The list keeps the 50 most
recently used weeks, newest first.

---

## Training

**Train** combines cardio and strength. Both contribute to the day's training credit when
**Credit exercise** is on in Settings.

### Cardio

Add an activity, duration and (where relevant) intensity. Fuel uses the MET formula
`kcal = MET × 3.5 × kg / 200 × minutes` and snapshots the burn when you save. Common
activities are in a local MET table; walking, running, cycling and swimming are the usual
starting points.

### Strength

The strength builder has a 26-exercise library, sets, reps and load. Every exercise carries
its equipment. **Plates & warm-up** appears only for barbell exercises. Dumbbell loads are
labelled **kg total** and use the total weight in your hands; two 20 kg dumbbells are 40 kg.
Bodyweight exercises use **added kg**; leave 0 when you add no load. Cable and machine moves
use the stack load and have no plate panel. A custom move hides the plate panel until its
name matches a library exercise.

A session records:

- exercise names,
- each set's reps and kilograms,
- session minutes,
- total volume,
- estimated burn.

**Repeat last workout** opens a new session on today's date with the same exercises and sets.
**Rest** starts a countdown that survives tab changes and reloads; it can run without sound or
vibration. Personal bests use the Epley estimate (`kg × (1 + reps/30)`) from the top set, with
a single rep returned as the weight itself. History uses the best estimate from any set in the
session, so the two numbers can differ.

To see one lift move, tap it in **Personal bests**, or tap **Lift history** in the Strength card
and choose any logged exercise. The history shows the last 10 sessions. Each row has the top
set (the heaviest completed set), the best estimated 1RM in that session, and the exercise's
volume. The summary compares the oldest and newest weighted sessions in that window and draws
a small trend line. Bodyweight moves appear too; they have no load estimate or volume.

### Editing and deleting

Open a saved session from Train to edit or delete it. Deleting a strength session removes its
training burn from the relevant day; food entries are not affected.

To edit a routine, open it from Train. You can change its exercises, order and target sets.
The routine keeps its id and last-used time.

### Programmes

A programme puts your saved routines on chosen weekdays for a set number of weeks.

1. In Train, open **Programme → Build programme** (or **Manage programmes**).
2. Name it, choose a start week and a length from 1 to 52 weeks, then pick a routine for
   each weekday you train. At least one routine day is required.
3. Save it. A new programme becomes the active one and the start date snaps back to the
   Monday of its week.

The Train card then shows the active programme's week, sessions done out of the total, a
progress bar and this week's planned days. Each planned day has **Start**, which opens that
day's routine; a planned day later in the week starts today, and a past day keeps its date.
A day is marked done only when a workout saved on that exact date came from the planned
routine. Free workouts, a different routine, or a session logged on another date do not
count. Sessions logged before the programme starts do not count either.

Only one programme is active at a time. **Manage programmes** lets you edit one, stop it,
make another active, or delete it after a confirmation. Deleting a routine removes its
planned days from every programme, and a programme left with no days is removed.

---

## Progress

Progress is available in **7 days** and **30 days** ranges. The range affects the charts and
the averages, not the weekly review window: the coach always reviews the last completed
Monday–Sunday week.

### The top numbers

- **Average intake** — food only, averaged over logged days.
- **Days logged** — days with at least one food entry, and how many were within 10% of target.
- **Average protein** — against the current protein target.
- **Streak** — the current logging run, with today as a grace day until midnight.

### Week in review

The review covers adherence, training, water and completed fasts. It is descriptive, not a
score. **One change this week** appears below it when there is enough evidence. You can choose
the change, dismiss it, or change your mind; the decision is stored so the same suggestion is
not repeated. The coach never edits a target, diary row or habit.

### Insights

Eight local rules read only your own log:

- calorie adherence,
- protein,
- fibre,
- weekend drift,
- logging consistency,
- a flat weight against intake,
- training frequency,
- resting heart rate.

Each rule states its numbers, stays silent until it has enough evidence, and runs as pure
arithmetic. There is no model and no upload.

### Energy, weight and body

The energy chart shows food-only bars against the target line. The weight card shows the trend
line and weekly rate; a single weigh-in is not enough to claim a trend. With a goal weight
set in your profile, the chart adds a dashed goal line with its label, and a progress line
says what percent of the way you are from your earliest weigh-in on record to the goal and
how much weight is still to go. At or past the goal, it says the goal is reached or passed.
Without a goal weight, no progress line appears.

Measurements and vitals are optional check-ins for waist, hips, chest, arm, thigh, body fat,
resting heart rate, blood pressure, sleep, blood glucose and blood ketones. Each measurement
tile shows its latest value and the change over the last 30 days, from the earliest reading
inside that window to the latest; with one reading it says so, and with none in the window it
says so. Chips pick a measurement field that has data, and a line chart shows it over the
last 90 days with the first and last date and a plain-language change line. The body-fat
tile in Vitals shows the same 30-day change. A ketone reading of 0.0 is kept as a real value.
Glucose and ketones are typed values or come from a health CSV import, not a meter or
wearable connection.

### Nutrients

**Full report** opens the 7- or 30-day nutrient report. It shows energy, macros, sodium,
sugars, saturated fat and 25 extra vitamins and minerals, each as an average over the days that
carry that value. A reference intake, a coverage count and top food sources sit beside the
number. A reference intake or your own custom target sits in that line. Sources are vitamins and
minerals, ranked by their total share of a target day across the report. A blank row means no
logged food carried the value; it is not zero. Total sugars are shown without a daily
reference, because the common 50 g figure is for added sugar. The 25 extra nutrients cover 314
of the 448 starter foods (pantothenic acid and choline from USDA data; biotin, iodine and
chloride come only from labels and imports), and the sheet says so. **Set micronutrient targets**
opens the same editor from the report.

The report also shows a **micronutrient density** score out of 100 when the range has at least
3 logged days and at least 3 of the 25 vitamins and minerals have values. For each nutrient
with a value, it averages the days carrying that nutrient, divides by the target (custom or
reference), scales to a 2,000 kcal day, caps at 100%, and averages the results. Missing
nutrients are excluded, never counted as zero. Sodium, sugars and saturated fat are not
scored, and the score stays hidden when the data is too thin.

**Trend** shows one nutrient over 30 or 90 days. Choose a nutrient and range; the summary shows
its average, target or upper limit, and coverage. The chart joins only adjacent days that carry
a value, so a missing day is a gap, not zero; points above a goal by more than 20% (or above an
upper limit) are amber. Coverage counts days with a value out of the full window, logged days,
and entries that carried the nutrient. A nutrient with no values says so instead of drawing a
flat line. The micronutrient target editor is available in this view too.

### Streak and photos

The streak card shows the current run, the best run and logged days in the last 70. Today is
a grace day until midnight, so not logging yet does not break yesterday's run. **Progress
photos** stores downscaled photos in this browser only, with a date and note; open a photo to
view it at full size. They are not in JSON or automatic backups.

### Consistency

The ten-week grid marks days with any food entry. It is a logging-consistency view, not a
judgement about how well you ate.

### Printable report

**Weekly report** is a printable summary with dates, adherence, training, weight change and
notes. **Print** opens the browser's print dialog; Fuel does not generate a PDF on a server.
The report is also readable on screen.

### Maintenance estimate

The maintenance estimate appears only after at least 10 logged days and two weigh-ins spanning
a week in the last 28 days. It is average intake minus the energy implied by the weight trend,
shown with the caveat that weight moves for reasons no app can see.

When that estimate exists, Progress compares it with the current calorie target plus the goal
adjustment (for example, the deficit for losing fat). If the difference is at least 150 kcal,
a **Suggested target** notice shows the suggested calories, macros and fibre, the observed
maintenance and the reason. The 1,500 kcal male and 1,200 kcal female floors and the
6,000 kcal ceiling apply. Nothing changes until you choose **Use suggested target**; that
saves the suggestion as manual targets and leaves your profile alone.

---

## Settings and targets

### Profile and daily target

Settings shows the inputs and the calculated target side by side:

- resting energy (Mifflin–St Jeor),
- maintenance estimate,
- goal and rate,
- BMI and its range,
- protein, carbohydrate, fat and fibre targets,
- the activity factor and protein basis used.

**Manual** lets you set all five targets yourself: calories, protein, carbs, fat and fibre.
Manual targets still show the calculated context, so you can see what you are overriding. The
intake floors (1,500 kcal male, 1,200 kcal female) are enforced for calculated targets and
flagged for manual ones.

**Goal presets** is the faster path: maintain, cut 15%, lean bulk 10%, high protein or custom.
Each preset shows its calorie and macro effect before you apply it. Custom targets set calories,
protein, carbs, fat and fibre together, and numbers you type stay in place while you compare
presets. A blank field is rejected; it never becomes zero. If your saved targets match no
preset, none is selected until you choose one. It is a starting point, not a prescription; the
manual fields remain editable.

### Micronutrient targets

**Micronutrient targets** sets an optional daily goal for each of the 25 extra vitamins
and minerals: calcium, iron, potassium, magnesium, zinc, phosphorus, copper, manganese,
selenium, vitamins A, C, D, E, K, thiamin, riboflavin, niacin, vitamin B6 and B12, folate,
pantothenic acid, biotin, choline, iodine and chloride. Leave a field blank to use the
reference for your age and sex (choline uses 425 mg for women and 550 mg for men); the form
shows that reference as a
placeholder and hint. A saved custom target replaces only its own reference. The nutrient
report labels it **custom target** and uses it for the percentage, tone and top-source ranking.
**Use all reference values** clears every custom target. These are daily goals, not medical
advice.

### Habits and budget

- **Water goal** in litres.
- **Fasting goal** in hours (16:8 or 18:6).
- **Net carbs** subtracts fibre from carbohydrate.
- **Credit exercise** adds training burn to the calorie budget.
- **Meal split** edits the share of the daily budget for each meal (default 25/30/35/10).
- **Weekly budget** adds a rolling seven-day balance. The window is capped at one week, so a
  deficit cannot be carried forward indefinitely.

### Appearance and units

**System / Dark / Light** changes the palette. System follows the operating system. Metric and
imperial units can be switched independently of the stored data, because weights are stored
in kilograms and converted for display.

### Data safety

- **Export JSON** — full backup, including foods, recipes, plates, plan, barcodes, settings and
  logged history. Progress photos are the exception: they stay in IndexedDB and are not in
  JSON. This is the manual fallback and works in every browser. It stays readable JSON, even
  when automatic backups are encrypted.
- **Save backup** — uses the phone share sheet where the browser can share a file (notably
  iPhone Safari), and downloads otherwise. Use this on iPhone Safari and Firefox, which
  cannot write to a folder.
- **Automatic backup** — choose a folder once. After a change, Fuel writes or replaces a dated
  JSON file (`fuel-YYYY-MM-DD.json`) in that folder, reads the exact file back, and compares it
  with the snapshot it wrote; encrypted files are decrypted and compared. Settings shows
  **Verified** with the time, size and entry count. It keeps
  one file per day and does not upload the file. The folder handle stays in this browser.
- **Restore from folder** — list the newest 10 backup files in the connected folder, preview
  the merge or replace counts, and restore. Encrypted files ask for their passphrase.
- **Clean old backups** — opt-in and confirmed. It keeps the last 30 days, the newest file
  from each older month, the newest file overall, and every safety copy.
- **Encrypt backups** — optional. A passphrase of at least 8 characters encrypts automatic
  backups. It stays in memory for this visit only; after a reload the folder is locked until
  **Unlock**. A lost passphrase means the encrypted files cannot be read. **Turn off
  encryption** writes a plain backup. Manual **Save backup** and **Export JSON** stay plain.
- **Export CSV** — one journal for food, weight, water, measurements, vitals, notes, strength,
  cardio and fasts. Useful for a spreadsheet or a clinician.
- **Import backup** — replace or merge. Merge adds new records, keeps the newest copy of a
  conflicting id and does not duplicate. Malformed files are rejected before writing.
  Encrypted files ask for the passphrase.
- **Import tracker CSV** — MyFitnessPal, Cronometer or generic tracker CSV. Previews rows,
  dates and calories, then writes snapshot meals without a catalog lookup. A repeated file is
  skipped on date, meal, name and calories; two identical items in one file are kept.
- **Import products** — local CSV or JSON of packaged foods or menu items. Values are per
  serving and saved per 100 g; optional barcodes link for offline scanning. Preview first;
  duplicate barcodes and matching custom foods are skipped; starter foods are not changed.
- **Import recipes** — local CSV or JSON of recipes made from your local foods. The preview
  lists ready recipes, duplicates, skipped recipes and skipped rows; unknown ingredients are
  skipped and listed, names already in your recipe book are skipped, and imported recipes
  are not coach-checked until you confirm them.
- **Export recipes** — a portable JSON file of recipes with ingredient food ids and names,
  for another device. Coach checks are not included.
- **Import health CSV** — local CSV of weight and vitals. Existing weigh-ins are skipped, and
  an imported vital fills only an empty field on that date. Preview shows ready dates and
  kept values; zero ketones stay real. No wearable is connected.
- **Load sample day** — adds demo content for exploring the UI.
- **Erase entries** — removes diary history after confirmation. When a folder is connected,
  Fuel writes a verified safety copy first; if that copy fails, the erase stops. You can also
  **Download copy** from the confirmation. Read the confirmation; it is deliberately specific
  about what is removed.

The app reports how much storage it uses and asks the browser for persistent storage. That
does not replace a backup. Automatic folder backup is optional; **Save backup** or **Export
JSON** is the fallback when folder access is unavailable or stops working.

---

## The food coach

The coach is optional. In Settings, choose a diet rule (none, vegetarian, vegan or
pescatarian) and any of nine allergens to exclude. You can also mark a medical caution; this
blocks suggestions rather than trying to work around a condition.

**What fits?** then offers up to three realistic servings that:

- fit the remaining calorie budget for the current meal,
- pass every active diet and allergen rule,
- come from a food or recipe whose ingredients are complete and confirmed.

The rules are fail-closed. Unknown ingredients, “may contain” labels, unchecked imported
recipes and plates built from them never become suggestions. Legacy recipes can be audited
with **Coach check**, which lists every ingredient and lets you tag an unknown food locally
before confirming. A safety gate blocks under-18s, medical-caution profiles, underweight
fat-loss goals and targets below the intake floor.

The coach is a suggestion tool, not medical advice. It never changes your target or diary.
See [Privacy](#data-backups-and-privacy) for what is and is not included in backups.

---

## Data, backups and privacy

Fuel stores the diary in **IndexedDB**, with a synchronous **localStorage mirror** for fast
starts and crash recovery. The app makes no API calls for normal use. The only network
requests are loading the app, the bundled decoder chunk on first scanner use in a browser
without a native detector, and an Open Food Facts lookup you start from an unknown barcode.
That lookup sends only the barcode. Camera frames and diary data stay on the device.

Automatic backup is a folder you choose in Settings. The browser keeps that folder handle in
IndexedDB, and Fuel writes the same JSON backup shape there after a change. The file is
written on this device only; it is not uploaded. A browser restart can ask you to reconnect
the folder. If automatic backup is off or cannot write, **Save backup** or **Export JSON** is
the manual fallback.

### When automatic backup needs attention

Today shows one quiet notice when the backup is not doing its job:

- **Failed** — the write, read-back or verification failed. The reason is in the notice.
- **Paused** — the browser needs you to reconnect the folder in Settings.
- **Locked** — encrypted backups are on and the passphrase is not in memory. Unlock in
  Settings.
- **Stale** — no file has been written for three days, or no file has been written yet.

The notice has **Export JSON** and **Settings** links. It replaces the 30-day nudge while it
is visible. A successful verified write clears it.

### Verified writes and safety copies

Fuel reads each automatic file back after writing it and compares it with the exact snapshot
it wrote. A plain file must match byte for byte; an encrypted file is decrypted and compared.
Settings shows **Verified** with the time, size and entry count. A file that cannot be read
back, or does not match, is treated as a failure.

When a backup folder is connected, **Erase entries** and **Replace everything** write a safety
copy first: `fuel-YYYY-MM-DD-HHMMSS-before-erase.json` or `-before-replace.json`. The action
stops if that copy fails. Both confirmations also offer **Download copy**; **Replace everything** shows the
local counts it will delete.

### Restore and cleanup

**Restore from folder** lists the newest 10 backup files in the connected folder, with date
and size. Choose one to see its merge/replace counts before anything changes. Encrypted files
ask for the passphrase.

**Clean old backups** only runs after a confirmation. It keeps the last 30 days, the newest
file from each older month, the newest file overall, and every before-erase or before-replace
copy. The Settings card shows the folder file count and size.

### Encryption

Encryption is optional and applies to automatic folder backups. A passphrase of at least 8
characters is kept in memory for the visit only. Fuel derives a key with PBKDF2-SHA256 and
encrypts the file with AES-GCM; the envelope still says it is an encrypted Fuel backup.
**Lock now** drops the passphrase; after a reload the folder is locked until **Unlock**.
**Turn off encryption** writes a plain backup. Fuel keeps its last check of the file across a
reload, including a reload that waits at the browser permission prompt. If another tab writes
the file after that check, Fuel stops and reports it instead of claiming the change was
written. **Save backup** and **Export JSON** stay readable and plain, so keep a manual export
if you need a copy that opens without Fuel.

A lost passphrase means the encrypted files cannot be read. Fuel does not store the passphrase
and cannot recover it. Delete old encrypted files or keep a plain manual export if that risk
matters.

What is included in JSON:

- entries, workouts, strength sessions, weights, water, fasts,
- measurements, vitals, notes, plan, plates, recipes,
- custom foods, barcodes, favourites, portions,
- profile, targets and settings.

What is deliberately **not** included:

- coach restrictions, local ingredient tags, recipe coach confirmations and the
  medical-caution flag,
- weekly review decisions,
- any data that is not part of the diary.

The CSV journal also omits those coach fields. If you move a backup to another device, the
diary follows; the coach rules are re-entered locally. An imported recipe starts unconfirmed
until you check its ingredient list again.

### Clearing data

Clearing site data or using **Erase entries** deletes the local diary. There is no server copy
to restore. Export first if the data matters. Files already written to an automatic backup
folder stay there; clearing site data only removes this browser's copy and folder access.

---

## Keyboard and accessibility

- `Cmd/Ctrl-K` opens the food sheet from anywhere.
- `Escape` closes a sheet or dialog.
- `Tab` / `Shift-Tab` move through focusable controls; native dialogs trap focus.
- The skip link at the start of the page jumps to the main content.
- The layout is checked at 320 px and at desktop widths. The palette follows the system
  preference by default.

The app uses semantic buttons, labels, a live region for toasts and reduced-motion-friendly
CSS. Screen-reader traversal has not been exhaustively tested on every platform; if you rely
on one, try the main flows and report what is missing.

---

## Troubleshooting

| Symptom | What to try |
| --- | --- |
| **“A new version of Fuel is ready”** | Close any other Fuel tabs, then choose **Reload**. The app will not swap the worker while another tab may still need old chunks. |
| **The update says “Close other Fuel tabs, then retry”** | Close the other windows and choose **Retry**. One tab is enough; do not force-quit the app. |
| **The app will not open offline** | It needs one successful online load first. Reconnect, open it, then try again. Installed PWAs cache the shell; a private window may not. |
| **Camera does not start** | Check the browser's camera permission for the site. Use **Scan → Enter digits**, or **Quick add**. The typed path does not need a camera. |
| **A barcode is not found** | The label form opens with the barcode attached. Enter the values yourself, or choose **Find it online**; choose **Link a food** to use an existing food. Saving links the code, then scan again. If online lookup is offline, enter the label yourself. |
| **Search misses a food** | Try a shorter word, a synonym, or a common misspelling. If the food is branded or unusual, create a custom food. |
| **Import fails** | For **Import backup**, use a JSON file exported by Fuel; encrypted files ask for the passphrase used when they were written. For tracker, product or health CSV imports, check the required columns shown on the sheet and the 2 MB size limit. Very large backup files are rejected by a size ceiling. |
| **Automatic backup says paused** | Open Settings → Data and choose **Reconnect folder**. The browser needs fresh permission after a restart. If that fails, use **Save backup** or **Export JSON**. |
| **Automatic backup says locked** | Enter the backup passphrase in Settings → Data and choose **Unlock**. If you lost it, the encrypted files cannot be read; **Turn off encryption** writes a new plain backup of the current diary. |
| **Automatic backup is behind** | Check that the folder still exists and the browser can write to it. Choose **Back up now**, or reconnect the folder. |
| **I lost my backup passphrase** | Fuel cannot recover it. The encrypted files stay unreadable. **Turn off encryption** writes a plain backup of the current diary; export it and keep it somewhere safe. |
| **The backup folder is full** | Use **Save backup** or **Export JSON**, then clean old files or choose another folder. |
| **Targets look wrong** | Check profile weight, height, age, activity and goal. A logged weigh-in changes the target; the Settings context shows which inputs were used. |
| **The weekly rate says “not enough data”** | Two weigh-ins spanning at least a week are required. Daily weight is noisy; the app refuses to invent a trend from one point. |
| **Printing is blank** | Use the **Print** button in the weekly report card and choose a paper size in the browser dialog. The report is designed for paper; other cards are hidden when printing. |
| **I cleared site data** | There is no server copy. Restore the last JSON export through **Settings → Import backup**. |

---

## Known limits

- The starter food table is 448 curated whole foods, not a branded catalog. An unknown
  barcode can search Open Food Facts; custom foods and quick calories cover labels.
- There is no cloud sync or multi-device account. JSON export/import is the bridge.
- Automatic folder backup needs `showDirectoryPicker` (Chromium). iPhone Safari and Firefox
  use **Save backup** instead. The folder picker, two tabs, iPhone share sheet, Firefox
  download, progress photos, camera scan and photo decode, reload persistence, print and
  recipe file import/export are **UNVERIFIED** on real devices; see the
  [real-device check plan](development.md#real-device-checks).
- Encrypted backups cannot be recovered without the passphrase. Manual **Save backup** and
  **Export JSON** are not encrypted.
- Automatic backup keeps one file per day. **Clean old backups** keeps 30 days plus monthly
  copies; it never removes safety copies.
- Meal planning is a week at a time; recipes and single foods can be planned, logged by day
  and added to the shopping list, and a saved week can be applied to another week. Nothing
  repeats automatically and there are no reminders.
- Sodium, sugars and saturated fat cover 337 of the 448 starter foods. The 25 extra
  vitamins and minerals cover 314; 134 starter foods have no extra values. Pantothenic acid
  and choline come from USDA data (274 and 266 foods); SR Legacy has no biotin, iodine or
  chloride rows, so those three keys come only from labels, custom foods and imports.
  Unknown is shown as unknown, never zero; the starter table is not a full label database.
- Product import is local file import, not a hosted branded or restaurant-menu catalog.
- Recipe import is a local file only: ingredients must match a starter or custom food,
  recipes never contain other recipes, and Fuel does not fetch a recipe from a web page.
- Health import reads a local CSV only; there is no wearable, meter or HealthKit connection.
- Progress photos are local only. They are not in JSON or automatic backups and are deleted
  when site data is cleared.
- Blood glucose and ketones are manual values or come from a health CSV import. There is no
  meter, CGM, wearable or HealthKit connection.
- Strength is sets, reps and load. A programme schedules saved routines on weekdays for 1–52
  weeks; there are no per-set progression tables and no exercise media.
- Vitals are manual; there is no wearable or HealthKit sync.
- The food coach is deliberately conservative and is not medical advice.
- Fuel is a PWA, not a native binary. Install works from Chrome and Safari; there is no App
  Store or Play Store wrapper.
- Imported or v1 weigh-ins have no saved pre-history baseline. Deleting the only such weigh-in
  keeps the profile weight and says so in the confirmation.

The [README](../../README.md) has the measured performance numbers and the full architecture.
For the build story, see [How Fuel was built](how-fuel-was-built.md).
