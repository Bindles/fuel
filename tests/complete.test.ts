import { describe, expect, test } from 'bun:test';
import { personalBests, sessionSets, sessionVolume } from '../src/data/exercises';
import { FOODS, PORTION_IDS } from '../src/data/foods';
import { backupAge } from '../src/lib/backup';
import { DAY_MS, addDays, todayKey } from '../src/lib/date';
import { goalProjection } from '../src/lib/trend';
import { flush } from '../src/lib/db';
import { exerciseBurn, estimatedMaintenance } from '../src/lib/nutrition';
import { normalizeBarcode } from '../src/lib/barcode';
import { journalCsv } from '../src/lib/journal';
import {
  activeFast,
  addCustomFood,
  addEntryFromFood,
  addFoodsToDiary,
  addPlannedMeal,
  addStrengthSession,
  addWater,
  barcodeLinks,
  burnedFor,
  clearEntries,
  copyDay,
  copyMeal,
  duplicateEntry,
  endFast,
  fastsSorted,
  getState,
  hydrate,
  linkBarcode,
  logPlannedDay,
  lookupBarcode,
  migrate,
  noteFor,
  plannedFor,
  portionFor,
  removeCustomFood,
  removeEntries,
  removeRecipe,
  removeWeight,
  repeatMeal,
  saveMeasurement,
  saveNote,
  saveVitals,
  setWeight,
  shoppingList,
  updateCustomFood,
  updateEntry,
  weeklyWeightChange,
  startFast,
  strengthFor,
  unlinkBarcode,
  usualFoods,
  vitalsFor,
  waterFor,
} from '../src/lib/store';

describe('v2 migration', () => {
  test('old backups gain safe habit defaults and empty logs', () => {
    const state = migrate({ version: 1, entries: [], settings: { manual: false } });
    expect(state.water).toEqual([]);
    expect(state.fasts).toEqual([]);
    expect(state.strength).toEqual([]);
    expect(state.measurements).toEqual([]);
    expect(state.vitals).toEqual([]);
    expect(state.notes).toEqual([]);
    expect(state.plan).toEqual([]);
    expect(state.barcodes).toEqual([]);
    expect(state.settings.habits).toEqual({
      waterMl: 2500,
      fastHours: 16,
      netCarbs: false,
      exerciseCredit: true,
      mealSplit: [25, 30, 35, 10],
      budgetMode: 'daily',
    });
  });

  test('hostile wellness values are clamped, deduped and dropped', () => {
    const state = migrate({
      water: [
        { date: '2026-12-01', ml: 500 },
        { date: '2026-12-01', ml: 300 },
        { date: 'bad', ml: 900 },
      ],
      fasts: [{ id: 'f', start: 100, end: 50, goalHours: 99 }],
      measurements: [
        { date: '2026-12-01', waist: 80 },
        { date: '2026-12-01', waist: 82 },
        { date: 'bad', waist: 80 },
      ],
      plan: [{ id: 'p', date: '2026-12-01', meal: 'lunch', recipeId: 'missing', servings: 1 }],
      vitals: [
        { date: '2026-12-01', bodyFat: 18.4, restingHr: 58, systolic: 118, diastolic: 76 },
        { date: '2026-12-01', bodyFat: 80, sleepHours: 30 },
        { date: 'bad', restingHr: 60 },
      ],
      notes: [
        { date: '2026-12-01', text: ' earlier ', at: 1 },
        { date: '2026-12-01', text: ' latest ', at: 2 },
        { date: 'bad', text: 'nope' },
      ],
      settings: { habits: { waterMl: 99_999, fastHours: 2 } },
    });
    expect(state.water).toEqual([{ date: '2026-12-01', ml: 800 }]);
    expect(state.fasts[0].goalHours).toBe(48);
    expect(state.measurements).toEqual([{ date: '2026-12-01', waist: 82 }]);
    expect(state.vitals).toEqual([{ date: '2026-12-01', bodyFat: 75, sleepHours: 24 }]);
    expect(state.notes).toEqual([{ date: '2026-12-01', text: 'latest', at: 2 }]);
    expect(state.plan).toEqual([]);
    expect(state.settings.habits).toEqual({
      waterMl: 6000,
      fastHours: 10,
      netCarbs: false,
      exerciseCredit: true,
      mealSplit: [25, 30, 35, 10],
      budgetMode: 'daily',
    });
  });
});

describe('water and fasting', () => {
  test('water clamps to the daily range and removes an empty day', () => {
    hydrate({ entries: [] });
    addWater('2026-12-01', 500);
    addWater('2026-12-01', 250);
    expect(waterFor('2026-12-01')).toBe(750);
    addWater('2026-12-01', -250);
    expect(waterFor('2026-12-01')).toBe(500);
    addWater('2026-12-01', -1000);
    expect(waterFor('2026-12-01')).toBe(0);
    addWater('2026-12-01', 99_999);
    expect(waterFor('2026-12-01')).toBe(10_000);
  });

  test('a fast runs once and closes with a minimum duration', () => {
    hydrate({ entries: [] });
    const fast = startFast(16);
    expect(activeFast()?.id).toBe(fast.id);
    expect(startFast(18).id).toBe(fast.id);
    endFast();
    expect(activeFast()).toBeUndefined();
    expect(fastsSorted()[0].end! - fast.start).toBeGreaterThanOrEqual(60_000);
  });
});

describe('daily notes and vitals', () => {
  test('a note trims, replaces and clears', () => {
    hydrate({ entries: [] });
    saveNote('2026-12-01', '  Focused day  ');
    expect(noteFor('2026-12-01')).toBe('Focused day');
    saveNote('2026-12-01', 'Updated note');
    expect(noteFor('2026-12-01')).toBe('Updated note');
    saveNote('2026-12-01', '   ');
    expect(noteFor('2026-12-01')).toBe('');
  });

  test('vitals replace the day, clamp values and reject an empty check-in', () => {
    hydrate({ entries: [] });
    saveVitals('2026-12-01', {
      bodyFat: 18.45,
      restingHr: 58,
      systolic: 118,
      diastolic: 76,
      sleepHours: 7.5,
    });
    expect(vitalsFor('2026-12-01')).toEqual({
      date: '2026-12-01',
      bodyFat: 18.5,
      restingHr: 58,
      systolic: 118,
      diastolic: 76,
      sleepHours: 7.5,
    });
    saveVitals('2026-12-01', { sleepHours: 8 });
    expect(vitalsFor('2026-12-01')).toEqual({ date: '2026-12-01', sleepHours: 8 });
    saveVitals('2026-12-02', {});
    expect(vitalsFor('2026-12-02')).toBeUndefined();
  });

  test('the CSV journal carries notes and vitals', () => {
    hydrate({ entries: [] });
    saveNote('2026-12-01', 'Good energy');
    saveVitals('2026-12-01', { bodyFat: 18.4, systolic: 118, diastolic: 76, sleepHours: 7.5 });
    const csv = journalCsv(getState());
    expect(csv).toContain('note,2026-12-01,Note,Good energy');
    expect(csv).toContain('vital,2026-12-01,Body fat');
    expect(csv).toContain('vital,2026-12-01,Blood pressure,118/76');
    expect(csv).toContain('vital,2026-12-01,Sleep');
  });

  test('glucose and ketones clamp and appear in the journal', () => {
    hydrate({ entries: [] });
    saveVitals('2026-12-01', { glucose: 98.6, ketones: 0.84 });
    expect(vitalsFor('2026-12-01')).toEqual({
      date: '2026-12-01',
      glucose: 99,
      ketones: 0.8,
    });
    saveVitals('2026-12-02', { glucose: 700, ketones: 0 });
    expect(vitalsFor('2026-12-02')).toEqual({
      date: '2026-12-02',
      glucose: 600,
      ketones: 0,
    });
    saveVitals('2026-12-03', { glucose: 0, ketones: -1 });
    expect(vitalsFor('2026-12-03')).toBeUndefined();
    const csv = journalCsv(getState());
    expect(csv).toContain('vital,2026-12-01,Blood glucose');
    expect(csv).toContain('vital,2026-12-01,Blood ketones');
  });
});

describe('copied meals', () => {
  test('copy keeps the logged snapshot and gives every entry a new id', () => {
    hydrate({
      entries: [
        {
          id: 'old',
          date: '2026-11-30',
          meal: 'lunch',
          name: 'Chicken bowl',
          kcal: 520,
          p: 40,
          c: 50,
          f: 15,
          fiber: 6,
          grams: 300,
          at: 1,
        },
      ],
    });
    expect(copyMeal('2026-11-30', '2026-12-01', 'lunch')).toBe(1);
    const copied = getState().entries.find((entry) => entry.date === '2026-12-01')!;
    expect(copied.id).not.toBe('old');
    expect(copied.kcal).toBe(520);
    expect(copied.grams).toBe(300);
  });
});

describe('repeat and multi-add logging', () => {
  const sourceEntry = {
    id: 'source',
    date: '2026-12-01',
    meal: 'lunch' as const,
    name: 'Recorded bowl',
    foodId: 'oats-dry',
    grams: 40,
    kcal: 999,
    p: 77,
    c: 88,
    f: 66,
    fiber: 55,
    at: 1,
  };

  test('repeat keeps the source snapshot even after the original is repriced', () => {
    hydrate({ entries: [sourceEntry] });
    const [copy] = repeatMeal('2026-12-01', '2026-12-02', 'lunch', 'dinner');
    expect(copy).toBeDefined();
    expect(copy.id).not.toBe(sourceEntry.id);
    expect(copy.date).toBe('2026-12-02');
    expect(copy.meal).toBe('dinner');
    expect(copy.kcal).toBe(999);
    expect(copy.p).toBe(77);
    expect(copy.grams).toBe(40);

    updateEntry('source', { grams: 80 });
    expect(copy.kcal).toBe(999);
    expect(copy.p).toBe(77);
  });

  test('copy day preserves meals and snapshots independently', () => {
    hydrate({
      entries: [
        sourceEntry,
        { ...sourceEntry, id: 'dinner', meal: 'dinner', name: 'Dinner', kcal: 400, p: 30, c: 20, f: 10, fiber: 4 },
      ],
    });
    const copies = copyDay('2026-12-01', '2026-12-03');
    expect(copies.length).toBe(2);
    expect(copies.map((entry) => entry.meal).sort()).toEqual(['dinner', 'lunch']);
    expect(copies.every((entry) => entry.date === '2026-12-03')).toBe(true);
    expect(copies.find((entry) => entry.meal === 'dinner')?.kcal).toBe(400);
    expect(new Set(copies.map((entry) => entry.id)).size).toBe(2);
    expect(copyDay('2026-12-01', '2026-12-01')).toEqual([]);
  });

  test('duplicate is an in-place snapshot copy and cannot reprice', () => {
    hydrate({ entries: [sourceEntry] });
    const copy = duplicateEntry('source')!;
    expect(copy.id).not.toBe('source');
    expect(copy.date).toBe('2026-12-01');
    expect(copy.meal).toBe('lunch');
    expect(copy.kcal).toBe(999);
    expect(copy.p).toBe(77);
    expect(getState().entries[1].id).toBe(copy.id);

    updateEntry('source', { grams: 80 });
    expect(copy.kcal).toBe(999);
    expect(copy.p).toBe(77);
  });

  test('multi-add writes one independent snapshot per food and undoes as a batch', () => {
    hydrate({ entries: [] });
    const food = addCustomFood({ name: 'Test yoghurt', kcal: 120, p: 10, c: 12, f: 3, fiber: 1, sg: 100 });
    const entries = addFoodsToDiary(
      [
        { food, grams: 100 },
        { food, grams: 50 },
      ],
      '2026-12-01',
      'snack'
    );
    expect(entries.length).toBe(2);
    expect(entries[0].kcal).toBe(120);
    expect(entries[1].kcal).toBe(60);
    expect(entries[0].p).toBe(10);
    expect(entries[1].p).toBe(5);
    expect(new Set(entries.map((entry) => entry.id)).size).toBe(2);

    updateCustomFood(food.id, { name: 'Changed', kcal: 999, p: 99, c: 0, f: 0, fiber: 0, sg: 100 });
    expect(entries[0].kcal).toBe(120);
    expect(entries[1].p).toBe(5);

    expect(removeEntries(entries.map((entry) => entry.id))).toBe(2);
    expect(getState().entries.length).toBe(0);
  });
});

describe('barcode links', () => {
  test('GTIN normalization validates checksums and canonicalizes UPC-A', () => {
    expect(normalizeBarcode('4006381333931')).toBe('4006381333931');
    expect(normalizeBarcode('036000291452')).toBe('0036000291452');
    expect(normalizeBarcode('96385074')).toBe('96385074');
    expect(normalizeBarcode('4006381333932')).toBeNull();
    expect(normalizeBarcode('1234')).toBeNull();
    expect(normalizeBarcode('hello')).toBeNull();
    expect(normalizeBarcode('400 638 133 3931')).toBe('4006381333931');
  });

  test('a code links to one local food and resolves without a catalog', () => {
    hydrate({ entries: [] });
    expect(lookupBarcode('4006381333931')).toBeUndefined();
    const link = linkBarcode('4006381333931', 'oats-dry');
    expect(link?.code).toBe('4006381333931');
    expect(lookupBarcode('4006381333931')?.id).toBe('oats-dry');
    expect(barcodeLinks().length).toBe(1);

    linkBarcode('4006381333931', 'banana');
    expect(lookupBarcode('4006381333931')?.id).toBe('banana');
    expect(barcodeLinks().length).toBe(1);
    expect(linkBarcode('4006381333931', 'missing')).toBeNull();

    expect(unlinkBarcode('4006381333931')).toBe(true);
    expect(lookupBarcode('4006381333931')).toBeUndefined();
    expect(unlinkBarcode('4006381333931')).toBe(false);
  });

  test('migration keeps only valid, resolvable links and dedupes canonical codes', () => {
    const state = migrate({
      barcodes: [
        { code: '4006381333931', foodId: 'oats-dry', at: 2 },
        { code: '036000291452', foodId: 'oats-dry', at: 3 },
        { code: '4006381333931', foodId: 'missing', at: 4 },
        { code: 'bad', foodId: 'oats-dry', at: 5 },
      ],
    });
    expect(state.barcodes).toEqual([
      { code: '4006381333931', foodId: 'oats-dry', at: 2 },
      { code: '0036000291452', foodId: 'oats-dry', at: 3 },
    ]);
  });

  test('deleting a custom food also removes its barcode links', () => {
    hydrate({ entries: [] });
    const food = addCustomFood({ name: 'Linked food', kcal: 100, p: 1, c: 2, f: 3, fiber: 0, sg: 100 });
    linkBarcode('4006381333931', food.id);
    expect(lookupBarcode('4006381333931')?.id).toBe(food.id);
    expect(removeCustomFood(food.id).ok).toBe(true);
    expect(lookupBarcode('4006381333931')).toBeUndefined();
  });
});

describe('planned recipes and shopping', () => {
  function seedRecipe(): void {
    hydrate({
      recipes: [
        {
          id: 'recipe-bowl',
          name: 'Banana bowl',
          servings: 2,
          ingredients: [{ foodId: 'banana', grams: 100 }],
          createdAt: 0,
        },
      ],
    });
  }

  test('ingredients scale from recipe servings and aggregate across the week', () => {
    seedRecipe();
    addPlannedMeal('2026-12-01', 'breakfast', 'recipe-bowl', 1);
    addPlannedMeal('2026-12-02', 'breakfast', 'recipe-bowl', 2);
    expect(shoppingList(['2026-12-01', '2026-12-02'])).toEqual([
      { foodId: 'banana', name: 'Banana', grams: 150 },
    ]);
  });

  test('logging a planned day writes snapshots and clears those plans', () => {
    seedRecipe();
    addPlannedMeal('2026-12-02', 'lunch', 'recipe-bowl', 1);
    expect(logPlannedDay('2026-12-02')).toBe(1);
    expect(plannedFor('2026-12-02')).toEqual([]);
    const entry = getState().entries.find((item) => item.date === '2026-12-02')!;
    expect(entry.meal).toBe('lunch');
    expect(entry.kcal).toBe(45);
    expect(entry.grams).toBe(50);
  });

  test('deleting a planned recipe also removes its dangling plan rows', () => {
    seedRecipe();
    addPlannedMeal('2026-12-02', 'lunch', 'recipe-bowl', 1);
    removeRecipe('recipe-bowl');
    expect(plannedFor('2026-12-02')).toEqual([]);
    expect(shoppingList(['2026-12-02'])).toEqual([]);
  });
});

describe('strength sessions', () => {
  test('sets are stored, volume is computed and the burn counts on the day', () => {
    hydrate({ entries: [] });
    const session = addStrengthSession({
      date: '2026-12-01',
      name: 'Push',
      minutes: 30,
      exercises: [
        { id: 'bench', name: 'Bench press', sets: [{ reps: 10, kg: 60 }, { reps: 8, kg: 65 }] },
      ],
    })!;
    expect(session).not.toBeNull();
    expect(strengthFor('2026-12-01').length).toBe(1);
    expect(sessionVolume(session)).toBe(1120);
    expect(sessionSets(session)).toBe(2);
    expect(session.kcal).toBe(exerciseBurn(3.5, 75, 30));
    expect(burnedFor('2026-12-01')).toBe(session.kcal);
    expect(personalBests([session])[0].weightKg).toBe(65);
  });

  test('bodyweight sets count as training but not as a weight personal best', () => {
    hydrate({ entries: [] });
    const session = addStrengthSession({
      date: '2026-12-01',
      name: 'Core',
      minutes: 15,
      exercises: [{ id: 'plank', name: 'Plank', sets: [{ reps: 60, kg: 0 }] }],
    })!;
    expect(sessionVolume(session)).toBe(0);
    expect(personalBests([session])).toEqual([]);
  });

  test('a session without a completed set is refused', () => {
    hydrate({ entries: [] });
    expect(
      addStrengthSession({
        date: '2026-12-01',
        name: 'Empty',
        minutes: 20,
        exercises: [{ id: 'bench', name: 'Bench', sets: [{ reps: 0, kg: 80 }] }],
      })
    ).toBeNull();
  });
});

describe('custom foods', () => {
  test('a food used by a recipe cannot be deleted silently', () => {
    hydrate({
      customFoods: [
        { id: 'custom-bowl', name: 'House sauce', kcal: 200, p: 2, c: 4, f: 18, fiber: 0, sg: 30, sl: '2 tbsp', cat: 'snacks' },
      ],
      recipes: [
        {
          id: 'recipe-sauce',
          name: 'Saucy bowl',
          servings: 1,
          ingredients: [{ foodId: 'custom-bowl', grams: 30 }],
          createdAt: 0,
        },
      ],
    });
    const blocked = removeCustomFood('custom-bowl');
    expect(blocked).toEqual({ ok: false, usedBy: 1 });
    expect(getState().customFoods.length).toBe(1);
  });
});

describe('CSV journal', () => {
  test('includes cardio and neutralises spreadsheet formulas', () => {
    hydrate({
      entries: [
        {
          id: 'e',
          date: '2026-12-01',
          meal: 'lunch',
          name: '=SUM(A1)',
          kcal: 400,
          p: 20,
          c: 40,
          f: 15,
          fiber: 4,
          grams: 200,
          at: 1,
        },
      ],
      workouts: [{ id: 'w', date: '2026-12-01', name: 'Run', minutes: 30, kcal: 320 }],
    });
    const csv = journalCsv(getState());
    expect(csv).toContain('cardio,2026-12-01,Run,30 min,320');
    expect(csv).toContain("'=SUM(A1)");
  });
});

describe('weight and profile sync', () => {
  test('deleting the latest weigh-in restores the profile weight used for targets', () => {
    hydrate({ entries: [] });
    setWeight('2026-12-01', 80);
    expect(getState().settings.profile.weightKg).toBe(80);
    setWeight('2026-12-02', 79);
    expect(getState().settings.profile.weightKg).toBe(79);
    removeWeight('2026-12-02');
    expect(getState().settings.profile.weightKg).toBe(80);
    removeWeight('2026-12-01');
    expect(getState().settings.profile.weightKg).toBe(75);
    expect(getState().weights).toEqual([]);
  });

  test('editing an older weigh-in captures a baseline before deletion', () => {
    hydrate({ weights: [{ date: '2026-12-01', kg: 75 }] });
    setWeight('2026-12-01', 80);
    removeWeight('2026-12-01');
    expect(getState().settings.profile.weightKg).toBe(75);
    expect(getState().weights).toEqual([]);
  });

  test('clearing entries puts the pre-history profile weight back', () => {
    hydrate({ entries: [] });
    setWeight('2026-12-01', 82);
    expect(getState().settings.profile.weightKg).toBe(82);
    clearEntries();
    expect(getState().settings.profile.weightKg).toBe(75);
  });

  test('an old pair of weigh-ins is not a current weekly trend', () => {
    hydrate({
      weights: [
        { date: addDays(todayKey(), -40), kg: 80 },
        { date: addDays(todayKey(), -39), kg: 79 },
      ],
    });
    expect(weeklyWeightChange()).toBeNull();
    hydrate({
      weights: [
        { date: addDays(todayKey(), -7), kg: 80 },
        { date: todayKey(), kg: 79 },
      ],
    });
    expect(weeklyWeightChange()).toBeCloseTo(-1);
  });

  test('a short weigh-in gap is normalised to a weekly rate', () => {
    hydrate({
      weights: [
        { date: addDays(todayKey(), -2), kg: 80 },
        { date: todayKey(), kg: 79 },
      ],
    });
    expect(weeklyWeightChange()).toBeCloseTo(-3.5);
  });
});

describe('body measurements', () => {
  test('a saved check-in replaces blank fields instead of merging old values', () => {
    hydrate({
      measurements: [{ date: '2026-12-01', waist: 80, chest: 100 }],
    });
    saveMeasurement('2026-12-01', { waist: 79 });
    expect(getState().measurements).toEqual([{ date: '2026-12-01', waist: 79 }]);
  });
});

describe('maintenance estimate', () => {
  const entries = Array.from({ length: 14 }, (_, index) => ({
    date: addDays('2026-11-18', index),
    kcal: 2000,
  }));

  test('uses logged intake and the weight trend instead of a formula guess', () => {
    const estimate = estimatedMaintenance(
      entries,
      [
        { date: '2026-11-18', kg: 75 },
        { date: '2026-12-01', kg: 74 },
      ],
      '2026-12-01',
      14
    );
    expect(estimate).toBe(2590);
  });

  test('refuses thin data', () => {
    expect(estimatedMaintenance(entries.slice(0, 4), [{ date: '2026-11-18', kg: 75 }, { date: '2026-12-01', kg: 74 }], '2026-12-01', 14)).toBeNull();
    expect(estimatedMaintenance(entries, [{ date: '2026-12-01', kg: 75 }], '2026-12-01', 14)).toBeNull();
  });
});

describe('data safety and remembered portions', () => {
  test('migration keeps a backup timestamp and sanitises portions', () => {
    const state = migrate({
      entries: [],
      lastExportAt: 1_700_000_000_000,
      portions: { 'oats-dry': 60, negative: -3, text: 'nope', zero: 0 },
      settings: { profile: { goalWeightKg: 72.26 } },
    });
    expect(state.lastExportAt).toBe(1_700_000_000_000);
    expect(state.portions).toEqual({ 'oats-dry': 60 });
    expect(state.settings.profile.goalWeightKg).toBe(72.3);
  });

  test('an out-of-range goal weight is dropped', () => {
    const state = migrate({ entries: [], settings: { profile: { goalWeightKg: 900 } } });
    expect(state.settings.profile.goalWeightKg).toBeUndefined();
  });

  test('backup age counts from the export, or from the first log', () => {
    const now = new Date(2026, 11, 2, 12).getTime();
    expect(backupAge(now - 5 * DAY_MS, '2020-01-01', now)).toEqual({ days: 5, since: 'export' });
    expect(backupAge(0, '2026-11-02', now)).toEqual({ days: 30, since: 'first-log' });
    expect(backupAge(0, null, now)).toBeNull();
  });

  test('logging remembers the portion and the usual list ranks by repeats', () => {
    hydrate({ entries: [] });
    const oats = FOODS.find((food) => food.id === 'oats-dry')!;
    addEntryFromFood(oats, 60, '2026-12-01', 'breakfast');
    addEntryFromFood(oats, 80, '2026-12-02', 'breakfast');
    expect(portionFor(oats)).toBe(80);
    const usual = usualFoods('breakfast');
    expect(usual[0]?.food.id).toBe('oats-dry');
    expect(usual[0]?.grams).toBe(80);
    expect(usualFoods('lunch')).toEqual([]);
  });

  test('the starter table is unique, portioned and much larger than before', () => {
    expect(FOODS.length).toBeGreaterThan(400);
    expect(new Set(FOODS.map((food) => food.id)).size).toBe(FOODS.length);
    const portioned = FOODS.filter((food) => food.portions && food.portions.length);
    expect(portioned.length).toBeGreaterThan(60);
    for (const food of portioned) {
      for (const portion of food.portions ?? []) {
        expect(portion.label.length).toBeGreaterThan(0);
        expect(portion.grams).toBeGreaterThan(0);
      }
    }
  });

  test('every household portion key resolves to a real food', () => {
    const ids = new Set(FOODS.map((food) => food.id));
    const missing = PORTION_IDS.filter((id) => !ids.has(id));
    expect(missing).toEqual([]);
    expect(PORTION_IDS.length).toBeGreaterThan(60);
  });
});

describe('goal projection', () => {
  test('projects a losing goal from the observed rate', () => {
    const projection = goalProjection(85, 80, -0.5, '2026-12-02');
    expect(projection?.days).toBe(70);
    expect(projection?.date).toBe('2027-02-10');
  });

  test('refuses a missing, tiny, wrong-direction or already-met goal', () => {
    expect(goalProjection(85, 80, 0.5, '2026-12-02')).toBeNull();
    expect(goalProjection(85, 80, null, '2026-12-02')).toBeNull();
    expect(goalProjection(85, 80, -0.01, '2026-12-02')).toBeNull();
    expect(goalProjection(80, 80.05, -0.5, '2026-12-02')).toBeNull();
  });
});

test('the CSV journal carries the added label nutrient columns', () => {
  hydrate({
    entries: [
      {
        id: 'e1',
        date: '2026-12-01',
        meal: 'lunch',
        name: 'Seed mix',
        kcal: 200,
        p: 7,
        c: 12,
        f: 14,
        fiber: 3,
        micros: {
          phosphorus: 300,
          copper: 0.4,
          manganese: 1.2,
          selenium: 20,
          vitaminE: 6,
          vitaminK: 35,
          thiamin: 0.4,
          riboflavin: 0.2,
          niacin: 3,
          vitaminB6: 0.5,
          pantothenicAcid: 1.2,
          biotin: 15,
          choline: 80,
          iodine: 22,
          chloride: 400,
          calcium: 0,
        },
        at: 1,
      },
    ],
  });
  const csv = journalCsv(getState());
  const lines = csv.split('\n');
  const headers = lines[0].split(',');
  const cells = lines[1].split(',');
  const cell = (name: string): string => cells[headers.indexOf(name)] ?? 'missing';
  expect(headers).toContain('phosphorus_mg');
  expect(headers).toContain('copper_mg');
  expect(headers).toContain('manganese_mg');
  expect(headers).toContain('selenium_ug');
  expect(headers).toContain('vitamin_e_mg');
  expect(headers).toContain('vitamin_k_ug');
  expect(headers).toContain('thiamin_mg');
  expect(headers).toContain('riboflavin_mg');
  expect(headers).toContain('niacin_mg');
  expect(headers).toContain('vitamin_b6_mg');
  expect(headers).toContain('pantothenic_acid_mg');
  expect(headers).toContain('biotin_ug');
  expect(headers).toContain('choline_mg');
  expect(headers).toContain('iodine_ug');
  expect(headers).toContain('chloride_mg');
  expect(cell('phosphorus_mg')).toBe('300');
  expect(cell('copper_mg')).toBe('0.4');
  expect(cell('manganese_mg')).toBe('1.2');
  expect(cell('selenium_ug')).toBe('20');
  expect(cell('vitamin_e_mg')).toBe('6');
  expect(cell('vitamin_k_ug')).toBe('35');
  expect(cell('thiamin_mg')).toBe('0.4');
  expect(cell('riboflavin_mg')).toBe('0.2');
  expect(cell('niacin_mg')).toBe('3');
  expect(cell('vitamin_b6_mg')).toBe('0.5');
  expect(cell('pantothenic_acid_mg')).toBe('1.2');
  expect(cell('biotin_ug')).toBe('15');
  expect(cell('choline_mg')).toBe('80');
  expect(cell('iodine_ug')).toBe('22');
  expect(cell('chloride_mg')).toBe('400');
  // An explicit zero is written; a missing value stays blank.
  expect(cell('calcium_mg')).toBe('0');
  expect(cell('folate_ug')).toBe('');
});

test('flush the test journal', () => {
  flush();
  expect(true).toBe(true);
});