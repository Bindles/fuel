import { describe, expect, test } from 'bun:test';
import { FOODS } from '../src/data/foods';
import { EXTRA_MICROS } from '../src/data/micronutrients';
import type { Food } from '../src/data/foods';
import { EXTRA_MICRO_KEYS, scaleFood } from '../src/lib/nutrition';
import { recipeFood } from '../src/lib/recipes';
import {
  addCustomFood,
  getState,
  hydrate,
  logFoodToDates,
} from '../src/lib/store';

const banana = FOODS.find((food) => food.id === 'banana')!;

function entry(id: string, micros?: Record<string, number>) {
  return {
    id,
    date: '2026-12-01',
    meal: 'lunch' as const,
    name: `Food ${id}`,
    kcal: 100,
    p: 1,
    c: 1,
    f: 1,
    fiber: 1,
    micros,
    at: 1,
  };
}

describe('extra micronutrient data', () => {
  test('covers a defensible subset and leaves blocked or unknown foods absent', () => {
    expect(EXTRA_MICROS.banana?.potassium).toBe(358);
    const blocked = [
      'bran-flakes',
      'kefir',
      'sausage-pork',
      'sparkling-water',
      'sweet-potato-mashed',
    ];
    expect(blocked.filter((id) => EXTRA_MICROS[id])).toEqual([]);
    expect(EXTRA_MICROS['oats-dry']?.iron).toBe(4.72);
    expect(EXTRA_MICROS['tuna-canned-in-water']?.vitaminB12).toBe(2.99);
    expect(EXTRA_MICROS['white-rice-dry']?.folate).toBe(387);
    expect(Object.keys(EXTRA_MICROS)).toHaveLength(314);
    expect(FOODS.filter((food) => food.micros).length).toBe(314);
    const without = FOODS.find((food) => !EXTRA_MICROS[food.id])!;
    expect(without).toBeDefined();
    expect(without.micros).toBeUndefined();
  });

  test('adds reviewed common and composite rows without inventing missing values', () => {
    expect(EXTRA_MICROS['peach']).toMatchObject({ vitaminC: 6.6, potassium: 190 });
    expect(EXTRA_MICROS['kiwi']).toMatchObject({ vitaminC: 92.7, calcium: 34 });
    expect(EXTRA_MICROS['radish']).toMatchObject({ folate: 25, calcium: 25 });
    expect(EXTRA_MICROS['salmon-baked']).toMatchObject({ vitaminD: 13.1, vitaminB12: 2.8 });
    expect(EXTRA_MICROS['cod-baked']).toMatchObject({ vitaminD: 1.2, vitaminB12: 1.05 });
    expect(EXTRA_MICROS['tofu-firm']).toMatchObject({ calcium: 683, iron: 2.66 });
    expect(EXTRA_MICROS['edamame-shelled']).toMatchObject({ folate: 311, calcium: 63 });
    expect(EXTRA_MICROS['cottage-cheese-full-fat']).toMatchObject({
      calcium: 83,
      vitaminB12: 0.43,
    });
    expect(EXTRA_MICROS['feta']).toMatchObject({ calcium: 493, vitaminB12: 1.69 });
    expect(EXTRA_MICROS['parmesan']).toMatchObject({ calcium: 1184, vitaminD: 0.5 });
    expect(EXTRA_MICROS['peanut-butter']).toMatchObject({ magnesium: 168, folate: 87 });
    expect(EXTRA_MICROS['brazil-nuts']).toMatchObject({ magnesium: 376, calcium: 160 });
    expect(EXTRA_MICROS['coconut-flakes-unsweetened']).toMatchObject({
      iron: 3.32,
      potassium: 543,
    });
    expect(EXTRA_MICROS['english-muffin']).toMatchObject({ folate: 100, iron: 2.5 });
    expect(EXTRA_MICROS['waffle']).toMatchObject({ calcium: 255, folate: 68 });
    expect(EXTRA_MICROS['plantain-fried']).toMatchObject({ potassium: 507, vitaminA: 66 });
    expect(EXTRA_MICROS['salsa']).toMatchObject({ potassium: 275, vitaminA: 23 });
    expect(EXTRA_MICROS['pesto']).toMatchObject({ calcium: 173, vitaminA: 90 });
    expect(EXTRA_MICROS['tomato-soup']).toMatchObject({ calcium: 16, vitaminC: 2.4 });
    expect(EXTRA_MICROS['mac-and-cheese']).toMatchObject({ calcium: 85, vitaminB12: 0.27 });
    expect(EXTRA_MICROS['sourdough-bread']).toMatchObject({ iron: 3.91, folate: 170 });
    expect(EXTRA_MICROS['naan']).toMatchObject({ calcium: 84, zinc: 0.81 });

    // Reviewed manual rows added for common foods and composites.
    expect(EXTRA_MICROS['almond-milk-unsweetened']).toMatchObject({ calcium: 184, vitaminD: 1 });
    expect(EXTRA_MICROS['black-coffee']).toMatchObject({ potassium: 49, magnesium: 3 });
    expect(EXTRA_MICROS['ketchup']).toMatchObject({ potassium: 281, vitaminA: 26 });
    expect(EXTRA_MICROS['mayonnaise']).toMatchObject({ vitaminA: 16, vitaminD: 0.2 });
    expect(EXTRA_MICROS['chocolate-chip-cookie']).toMatchObject({ iron: 5.58, folate: 92 });
    expect(EXTRA_MICROS['chocolate-pudding']).toMatchObject({ calcium: 51, vitaminA: 14 });
    expect(EXTRA_MICROS['falafel']).toMatchObject({ calcium: 54, folate: 104 });
    expect(EXTRA_MICROS['coconut-water']).toMatchObject({ potassium: 250, vitaminC: 2.4 });
    expect(EXTRA_MICROS['crab-meat']).toMatchObject({ vitaminB12: 3.33, zinc: 3.81 });
    expect(EXTRA_MICROS['baked-beans']).toMatchObject({ iron: 3.24, folate: 15 });
    expect(EXTRA_MICROS['snow-peas']).toMatchObject({ vitaminC: 60, folate: 42, calcium: 43 });
    expect(EXTRA_MICROS['bok-choy']).toMatchObject({ calcium: 105, vitaminA: 223 });
    expect(EXTRA_MICROS['soy-milk-unsweetened']).toMatchObject({ calcium: 124, vitaminD: 1.2 });
    expect(EXTRA_MICROS['instant-oatmeal-dry']).toMatchObject({ iron: 24.72, folate: 32 });
    expect(EXTRA_MICROS['porridge-oats-cooked']).toMatchObject({ iron: 0.9, magnesium: 27 });
    expect(EXTRA_MICROS['cheddar-reduced-fat']).toMatchObject({ calcium: 761, zinc: 4.44 });
    expect(EXTRA_MICROS['chicken-nuggets']).toMatchObject({ calcium: 38, vitaminB12: 0.23 });
    expect(EXTRA_MICROS['mackerel-baked']).toMatchObject({ vitaminB12: 19, vitaminA: 54 });
    expect(EXTRA_MICROS['ribeye-steak']).toMatchObject({ zinc: 6.23, vitaminB12: 2.22 });
    expect(EXTRA_MICROS['coconut-fresh']).toMatchObject({ potassium: 356, folate: 26 });
    expect(EXTRA_MICROS['breadcrumbs']).toMatchObject({ calcium: 183, folate: 164 });
    expect(EXTRA_MICROS['doughnut']).toMatchObject({ folate: 155, calcium: 101 });
    expect(EXTRA_MICROS['sushi-rice-cooked']).toMatchObject({ iron: 1.46, folate: 99 });
    expect(EXTRA_MICROS['instant-noodles']).toMatchObject({ iron: 4.11, folate: 165 });
    expect(EXTRA_MICROS['sweetcorn-canned']).toMatchObject({ pantothenicAcid: 0.68, choline: 22.4 });
    expect(EXTRA_MICROS['white-bread-roll']).toMatchObject({ pantothenicAcid: 0.45, choline: 14.8 });
    expect(EXTRA_MICROS['baguette']).toMatchObject({ pantothenicAcid: 0.46, choline: 8 });

    // The source row has no value for these nutrients. They stay unknown.
    expect(EXTRA_MICROS['mac-and-cheese']?.folate).toBeUndefined();
    expect(EXTRA_MICROS['naan']?.vitaminA).toBeUndefined();
    expect(EXTRA_MICROS['plantain-fried']?.vitaminC).toBeUndefined();
    expect(EXTRA_MICROS['pesto']?.folate).toBeUndefined();
    expect(EXTRA_MICROS['tomato-soup']?.vitaminD).toBeUndefined();
    expect(EXTRA_MICROS['sourdough-bread']?.vitaminA).toBeUndefined();
    expect(EXTRA_MICROS['black-coffee']?.vitaminC).toBeUndefined();
    expect(EXTRA_MICROS['mackerel-baked']?.vitaminD).toBeUndefined();
    expect(EXTRA_MICROS['sushi-rice-cooked']?.vitaminD).toBeUndefined();
  });

  test('carries the last five label nutrients and leaves SR-empty ones absent', () => {
    expect(EXTRA_MICRO_KEYS).toHaveLength(25);
    expect(EXTRA_MICROS['banana']).toMatchObject({ pantothenicAcid: 0.33, choline: 9.8 });
    expect(EXTRA_MICROS['chicken-breast-raw']).toMatchObject({
      pantothenicAcid: 1.5,
      choline: 82.1,
    });
    const values = Object.values(EXTRA_MICROS);
    expect(values.filter((extra) => extra.pantothenicAcid !== undefined)).toHaveLength(274);
    expect(values.filter((extra) => extra.choline !== undefined)).toHaveLength(266);
    // SR Legacy has no biotin, iodine or chloride rows; labels supply them.
    expect(values.some((extra) => extra.biotin !== undefined)).toBe(false);
    expect(values.some((extra) => extra.iodine !== undefined)).toBe(false);
    expect(values.some((extra) => extra.chloride !== undefined)).toBe(false);
  });

  test('carries the ten added label nutrients with reviewed values', () => {
    expect(EXTRA_MICROS['banana']).toMatchObject({
      phosphorus: 22,
      copper: 0.08,
      manganese: 0.27,
      selenium: 1,
      vitaminE: 0.1,
      vitaminK: 0.5,
      thiamin: 0.03,
      riboflavin: 0.07,
      niacin: 0.67,
      vitaminB6: 0.37,
    });
    // Oils and fortified cereal show the new fat-soluble and B vitamins.
    expect(EXTRA_MICROS['sesame-oil']).toMatchObject({ vitaminE: 1.4, vitaminK: 13.6 });
    expect(EXTRA_MICROS['canola-oil']).toMatchObject({ vitaminE: 17.46, vitaminK: 71.3 });
    expect(EXTRA_MICROS['weetabix']).toMatchObject({
      phosphorus: 172,
      copper: 0.62,
      selenium: 5.9,
      thiamin: 1.93,
      riboflavin: 0.98,
      niacin: 5.71,
      vitaminB6: 0.46,
      folate: 46,
    });

    // Reviewed rows that replaced earlier blocks and closed common fast-food gaps.
    expect(EXTRA_MICROS['apple-juice']).toMatchObject({ calcium: 8, potassium: 101, vitaminC: 0.9 });
    expect(EXTRA_MICROS['tuna-canned-in-oil']).toMatchObject({
      phosphorus: 311,
      selenium: 76,
      vitaminD: 6.7,
    });
    expect(EXTRA_MICROS['hamburger']).toMatchObject({
      selenium: 24.7,
      vitaminE: 0.07,
      niacin: 4.06,
      folate: 66,
    });
    expect(EXTRA_MICROS['wholemeal-tortilla']).toMatchObject({
      phosphorus: 346,
      copper: 0.27,
      selenium: 37,
      thiamin: 0.82,
    });
    expect(EXTRA_MICROS['rotisserie-chicken']).toMatchObject({ selenium: 30.6, niacin: 9.4 });

    // Values missing from the source row, or trace amounts that round to zero, stay absent.
    expect(EXTRA_MICROS['sesame-oil']?.calcium).toBeUndefined();
    expect(EXTRA_MICROS['apple-juice']?.vitaminD).toBeUndefined();
    expect(EXTRA_MICROS['canola-oil']?.protein).toBeUndefined();
    expect(EXTRA_MICROS['banana']?.vitaminD).toBeUndefined();
  });

  test('every generated row belongs to a starter food and carries only positive values', () => {
    const ids = new Set(FOODS.map((food) => food.id));
    for (const [id, extra] of Object.entries(EXTRA_MICROS)) {
      expect(ids.has(id)).toBe(true);
      expect(Object.keys(extra).length).toBeGreaterThan(0);
      for (const value of Object.values(extra)) {
        expect(typeof value).toBe('number');
        expect(Number.isFinite(value) && value > 0).toBe(true);
      }
    }
  });

  test('scales with the portion and keeps absent values absent', () => {
    const portion = scaleFood(banana, 118);
    expect(portion.micros?.potassium).toBe(422.44);
    expect(portion.micros?.calcium).toBe(5.9);
    expect(portion.micros?.vitaminD).toBeUndefined();
  });

  test('a recipe publishes a nutrient only when every ingredient has it', () => {
    const a: Food = {
      id: 'a',
      name: 'A',
      kcal: 100,
      p: 1,
      c: 1,
      f: 1,
      fiber: 1,
      micros: { potassium: 100, calcium: 10 },
    };
    const b: Food = {
      id: 'b',
      name: 'B',
      kcal: 100,
      p: 1,
      c: 1,
      f: 1,
      fiber: 1,
      micros: { potassium: 200, calcium: 20 },
    };
    const plain: Food = { id: 'c', name: 'C', kcal: 100, p: 1, c: 1, f: 1, fiber: 1 };
    const lookup = (id: string): Food | undefined =>
      id === 'a' ? a : id === 'b' ? b : id === 'c' ? plain : undefined;
    const complete = recipeFood(
      { id: 'r', name: 'R', servings: 1, createdAt: 1, ingredients: [{ foodId: 'a', grams: 100 }, { foodId: 'b', grams: 200 }] },
      lookup
    );
    expect(complete?.micros?.potassium).toBe(166.67);
    expect(complete?.micros?.calcium).toBe(16.67);

    const incomplete = recipeFood(
      { id: 'r2', name: 'R2', servings: 1, createdAt: 1, ingredients: [{ foodId: 'a', grams: 100 }, { foodId: 'c', grams: 100 }] },
      lookup
    );
    expect(incomplete?.micros).toBeUndefined();
  });
});

describe('extra micronutrient storage', () => {
  test('custom foods keep positive and explicit zero label values and drop invalid ones', () => {
    hydrate({});
    const food = addCustomFood({
      name: 'Label food',
      kcal: 100,
      p: 1,
      c: 1,
      f: 1,
      fiber: 1,
      sugar: 0,
      satFat: 2,
      sodium: 0,
      micros: { iron: 2.5, calcium: 0, potassium: -1 },
    });
    expect(food.sugar).toBe(0);
    expect(food.satFat).toBe(2);
    expect(food.sodium).toBe(0);
    expect(food.micros).toEqual({ iron: 2.5, calcium: 0 });
  });

  test('hydrate keeps explicit zero entry values and drops invalid ones', () => {
    hydrate({ entries: [entry('a', { calcium: 100, iron: 0, potassium: -2 })] });
    expect(getState().entries[0].micros).toEqual({ calcium: 100, iron: 0 });
  });

  test('one food logs to several days with the same snapshot and one portion memory', () => {
    hydrate({});
    const rows = logFoodToDates(banana, 118, 'lunch', [
      '2026-12-01',
      '2026-12-02',
      '2026-12-01',
    ]);
    expect(rows).toHaveLength(2);
    expect(rows.map((row) => row.date)).toEqual(['2026-12-01', '2026-12-02']);
    expect(rows[0].micros?.potassium).toBe(422.44);
    expect(getState().entries).toHaveLength(2);
    expect(getState().portions.banana).toBe(118);
  });
});
