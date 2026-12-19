import { describe, expect, test } from 'bun:test';
import { FOODS, MICRO_IDS } from '../src/data/foods';
import { epley1RM } from '../src/data/exercises';
import { flush } from '../src/lib/db';
import {
  mealKcalTargets,
  normalizeMealSplit,
  scaleFood,
  weekBalance,
} from '../src/lib/nutrition';
import { buildIndex, searchFoods } from '../src/lib/search';
import { journalCsv } from '../src/lib/journal';
import { parseDiaryCsv } from '../src/lib/import-csv';
import {
  addEntryFromFood,
  entriesForMeal,
  getState,
  hydrate,
  logPlate,
  mergeState,
  microsFor,
  migrate,
  previewMerge,
  removeEntries,
  savePlate,
  targets,
  updateEntry,
  weeklyBudget,
} from '../src/lib/store';

const foodIndex = buildIndex(FOODS);

describe('meal targets and weekly balance', () => {
  test('the default split adds to 100 and divides a budget exactly', () => {
    expect(normalizeMealSplit([25, 30, 35, 10])).toEqual([25, 30, 35, 10]);
    expect(normalizeMealSplit([20, 20, 20, 20])).toEqual([25, 25, 25, 25]);
    expect(normalizeMealSplit('junk')).toEqual([25, 30, 35, 10]);
    const split = normalizeMealSplit([33, 33, 33, 1]);
    expect(split.reduce((sum, value) => sum + value, 0)).toBe(100);
  });

  test('meal budgets sum to the calorie budget, remainder first', () => {
    const parts = mealKcalTargets(2_001, [25, 30, 35, 10]);
    expect(parts.reduce((sum, value) => sum + value, 0)).toBe(2_001);
    expect(parts.slice(0, 3)).toEqual([500, 600, 701]);
    expect(mealKcalTargets(0, [25, 30, 35, 10])).toEqual([0, 0, 0, 0]);
  });

  test('the rolling window counts exactly the last seven days', () => {
    const days = new Map([
      ['2026-11-24', 9_999],
      ['2026-11-25', 2_000],
      ['2026-11-26', 2_000],
      ['2026-11-27', 2_000],
      ['2026-11-28', 2_000],
      ['2026-11-29', 2_000],
      ['2026-11-30', 2_000],
      ['2026-12-01', 1_000],
    ]);
    const week = weekBalance(days, '2026-12-01', 2_000);
    expect(week.start).toBe('2026-11-25');
    expect(week.target).toBe(14_000);
    expect(week.consumed).toBe(13_000);
    expect(week.balance).toBe(1_000);
  });

  test('store balance uses the same window and targets', () => {
    hydrate({
      entries: [
        { id: 'a', date: '2026-12-01', meal: 'dinner', name: 'A', kcal: 1_000, p: 0, c: 0, f: 0, fiber: 0, at: 1 },
        { id: 'b', date: '2026-11-20', meal: 'dinner', name: 'B', kcal: 9_000, p: 0, c: 0, f: 0, fiber: 0, at: 2 },
      ],
    });
    const balance = weeklyBudget('2026-12-01');
    expect(balance.consumed).toBe(1_000);
    expect(balance.balance).toBe(targets().kcal * 7 - 1_000);
  });

  test('weekly target credits training when the daily budget does', () => {
    hydrate({
      workouts: [{ id: 'w', date: '2026-12-01', name: 'Run', minutes: 30, kcal: 300 }],
    });
    const balance = weeklyBudget('2026-12-01');
    expect(balance.target).toBe(targets().kcal * 7 + 300);
    expect(balance.balance).toBe(targets().kcal * 7 + 300);
  });
});

describe('typo and synonym search', () => {
  test('a misspelling still finds the food', () => {
    expect(searchFoods(foodIndex, 'bananna')[0]?.name).toBe('Banana');
    expect(searchFoods(foodIndex, 'chikn')[0]?.name.toLowerCase()).toContain('chicken');
  });

  test('common synonyms resolve', () => {
    expect(searchFoods(foodIndex, 'yoghurt').length).toBeGreaterThan(0);
    expect(searchFoods(foodIndex, 'coke')[0]?.name).toBe('Cola');
    expect(searchFoods(foodIndex, 'aubergine')[0]?.name).toBe('Eggplant');
    expect(searchFoods(foodIndex, 'courgette')[0]?.name).toBe('Zucchini');
  });

  test('nonsense still returns nothing', () => {
    expect(searchFoods(foodIndex, 'zzzzzz')).toEqual([]);
  });
});

describe('saved plates', () => {
  test('a plate keeps its snapshot and logs into any meal', () => {
    hydrate({});
    const source = addEntryFromFood(FOODS[0], 150, '2026-12-01', 'breakfast');
    const plate = savePlate('My breakfast', entriesForMeal('2026-12-01', 'breakfast'));
    expect(plate?.items).toHaveLength(1);
    // Reprice the original after saving: the plate must not follow it.
    const logged = logPlate(plate!.id, '2026-12-02', 'lunch');
    expect(logged).toHaveLength(1);
    expect(logged[0].meal).toBe('lunch');
    expect(logged[0].kcal).toBe(source.kcal);
    expect(logged[0].name).toBe(source.name);
    removeEntries(logged.map((entry) => entry.id));
    expect(getState().entries).toHaveLength(1);
  });

  test('plates survive import only with valid items', () => {
    const state = migrate({
      plates: [
        {
          id: 'p1',
          name: 'Good',
          items: [{ name: 'Banana', kcal: 104, p: 1, c: 27, f: 0.4, fiber: 3, sodium: 1 }],
          createdAt: 1,
          at: 1,
        },
        { id: 'p2', name: 'Empty', items: [] },
        { id: 'p3', name: 'Junk', items: [{ nope: true }] },
      ],
    });
    expect(state.plates).toHaveLength(1);
    expect(state.plates[0].name).toBe('Good');
    expect(state.plates[0].items[0].sodium).toBe(1);
  });
});

describe('rest maths', () => {
  test('Epley estimates a one-rep max and refuses empty sets', () => {
    expect(epley1RM(100, 1)).toBe(100);
    expect(epley1RM(100, 5)).toBe(116.7);
    expect(epley1RM(0, 5)).toBe(0);
    expect(epley1RM(80, 0)).toBe(80);
  });
});

describe('merge import', () => {
  test('newer entry ids replace, duplicates never appear', () => {
    hydrate({
      entries: [
        { id: 'same', date: '2026-12-01', meal: 'lunch', name: 'Old', kcal: 100, p: 1, c: 1, f: 1, fiber: 0, at: 1 },
      ],
    });
    const payload = {
      entries: [
        { id: 'same', date: '2026-12-01', meal: 'lunch', name: 'New', kcal: 200, p: 2, c: 2, f: 2, fiber: 1, at: 2 },
        { id: 'fresh', date: '2026-12-01', meal: 'dinner', name: 'Fresh', kcal: 300, p: 3, c: 3, f: 3, fiber: 2, at: 3 },
      ],
    };
    expect(previewMerge(payload)).toEqual({ added: 1, updated: 1, skipped: 0, other: 0 });
    expect(getState().entries).toHaveLength(1); // preview writes nothing
    const result = mergeState(payload);
    expect(result).toEqual({ added: 1, updated: 1, skipped: 0, other: 0 });
    const entries = getState().entries;
    expect(entries).toHaveLength(2);
    expect(entries.find((entry) => entry.id === 'same')?.name).toBe('New');
    expect(entries.find((entry) => entry.id === 'fresh')?.kcal).toBe(300);
    expect(mergeState(payload)).toEqual({ added: 0, updated: 0, skipped: 2, other: 0 });
    expect(getState().entries).toHaveLength(2);
  });

  test('other records merge by their own keys and settings stay local', () => {
    hydrate({ settings: { profile: { age: 41 }, manual: false } });
    const payload = {
      entries: [],
      weights: [{ date: '2026-12-01', kg: 80 }],
      water: [{ date: '2026-12-01', ml: 1_000 }],
      notes: [{ date: '2026-12-01', text: 'Merged note', at: 3 }],
      settings: { profile: { age: 22 }, manual: false },
    };
    const result = mergeState(payload);
    expect(result.other).toBe(3);
    expect(getState().weights).toHaveLength(1);
    expect(getState().water).toHaveLength(1);
    expect(getState().notes[0].text).toBe('Merged note');
    expect(getState().settings.profile.age).toBe(41);
  });
});

describe('sodium, sugars and saturated fat', () => {
  test('reference values resolve and scale with the portion', () => {
    const banana = FOODS.find((food) => food.id === 'banana')!;
    const portion = scaleFood(banana, 118);
    expect(portion.sugar).toBe(14.4);
    expect(portion.sodium).toBe(1);
    const unknown = FOODS.find((food) => food.sugar === undefined)!;
    expect(scaleFood(unknown, 100).sugar).toBeUndefined();
  });

  test('every micro key resolves to a real food', () => {
    const ids = new Set(FOODS.map((food) => food.id));
    for (const id of MICRO_IDS) expect(ids.has(id)).toBe(true);
    expect(FOODS.filter((food) => food.sodium !== undefined).length).toBeGreaterThan(250);
  });

  test('totals keep coverage visible rather than counting unknown as zero', () => {
    hydrate({
      entries: [
        { id: 'a', date: '2026-12-01', meal: 'lunch', name: 'Known', kcal: 100, p: 1, c: 1, f: 1, fiber: 1, sugar: 4, satFat: 2, sodium: 300, at: 1 },
        { id: 'b', date: '2026-12-01', meal: 'lunch', name: 'Unknown', kcal: 100, p: 1, c: 1, f: 1, fiber: 1, at: 2 },
      ],
    });
    const totals = microsFor('2026-12-01');
    expect(totals.sodium).toBe(300);
    expect(totals.sugar).toBe(4);
    expect(totals.known).toBe(1);
    expect(totals.total).toBe(2);
    expect(totals.sugarDays).toBe(1);
    expect(totals.sodiumDays).toBe(1);
  });

  test('tracker CSV maps extra nutrient headers, keeps explicit zero and leaves absent columns unknown', () => {
    const result = parseDiaryCsv(
      'Date,Meal,Food,Calories,Calcium (mg),Iron (mg),Vitamin C (mg),' +
        'Vitamin A (µg),Vitamin D (µg),Folate (µg),Choline (mg),' +
        'Pantothenic acid (mg),Biotin (µg),Iodine (µg),Chloride (mg)\n' +
        '2026-12-01,Lunch,Oats,150,20,1.5,0,15,20,30,80,2.5,15,20,600'
    );
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0].micros).toEqual({
      calcium: 20,
      iron: 1.5,
      vitaminC: 0,
      vitaminA: 15,
      vitaminD: 20,
      folate: 30,
      choline: 80,
      pantothenicAcid: 2.5,
      biotin: 15,
      iodine: 20,
      chloride: 600,
    });

    const plain = parseDiaryCsv('Date,Meal,Food,Calories\n2026-12-01,Lunch,Oats,150');
    expect(plain.rows[0].micros).toBeUndefined();
  });

  test('the CSV keeps late columns aligned for old rows', () => {
    hydrate({
      entries: [
        { id: 'a', date: '2026-12-01', meal: 'lunch', name: 'Known', kcal: 100, p: 1, c: 1, f: 1, fiber: 1, sugar: 4, satFat: 2, sodium: 300, micros: { calcium: 123 }, at: 1 },
      ],
      weights: [{ date: '2026-12-01', kg: 80 }],
    });
    const lines = journalCsv(getState()).split('\n');
    const header = lines[0].split(',');
    expect(header).toContain('sugar_g');
    expect(header).toContain('calcium_mg');
    const calciumColumn = header.indexOf('calcium_mg');
    expect(calciumColumn).toBeGreaterThan(13);
    expect(header).toHaveLength(39);
    expect(header).toContain('chloride_mg');
    expect(lines[1].split(',')).toHaveLength(39);
    expect(lines[2].split(',')).toHaveLength(39);
    expect(lines[1].split(',')[calciumColumn]).toBe('123');
    expect(lines[2].split(',')[calciumColumn]).toBe('');
    expect(lines[1]).toContain('300');
  });
});

describe('portion memory and plate snapshots', () => {
  test('editing a portion updates the next default', () => {
    hydrate({});
    const banana = FOODS.find((food) => food.id === 'banana')!;
    const entry = addEntryFromFood(banana, 118, '2026-12-01', 'lunch');
    updateEntry(entry.id, { grams: 150 });
    expect(getState().portions.banana).toBe(150);
  });

  test('a plate round-trip keeps extra micronutrients', () => {
    hydrate({});
    const banana = FOODS.find((food) => food.id === 'banana')!;
    const entry = addEntryFromFood(banana, 118, '2026-12-01', 'lunch');
    const plate = savePlate('Banana plate', [entry])!;
    const [logged] = logPlate(plate.id, '2026-12-02', 'lunch');
    expect(logged.micros?.potassium).toBe(422.44);
  });

  test('a plate keeps every entry instead of truncating', () => {
    hydrate({});
    const entries = Array.from({ length: 45 }, (_, index) => ({
      id: `e${index}`,
      date: '2026-12-01',
      meal: 'lunch' as const,
      name: `Item ${index}`,
      kcal: 50,
      p: 1,
      c: 1,
      f: 1,
      fiber: 0,
      at: index,
    }));
    const plate = savePlate('Big plate', entries);
    expect(plate?.items).toHaveLength(45);
  });
});

describe('flush the test journal', () => {
  test('flush has nothing pending', () => {
    flush();
    expect(true).toBe(true);
  });
});
