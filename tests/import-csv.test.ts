import { afterEach, describe, expect, test } from 'bun:test';
import {
  CsvImportError,
  MAX_CSV_BYTES,
  parseDiaryCsv,
  parseDiaryDate,
  parseDiaryMeal,
  parseDiaryNumber,
} from '../src/lib/import-csv';
import { addImportedEntries, emptyState, getState, hydrate } from '../src/lib/store';

const TODAY = '2026-12-10';

const MFP = `MyFitnessPal export
Date,Meal,Food,Calories,Protein,Carbs,Fat,Fiber,Sugar,Sodium
2026-01-02,Breakfast,"Oats, cooked",150,6,27,3,4,1,0
2026-01-02,Lunch,Chicken breast,165,31,0,3.6,0,0,74
2026-01-03,Morning Snack,"Rice ""basmati""",205,4.3,45,0.4,0.6,0.1,1
`;

const CRONOMETER = `Day,Meal Group,Food Name,Amount (g),Energy (kcal),Protein (g),Carbs (g),Fat (g),Fiber (g),Sugar (g),Sodium (mg),Saturated Fat (g)
2026-01-01,Lunch,Brown rice,150,168,3.5,35,1.2,2.8,0.2,5,0.3
2026-01-01,Other,Black coffee,240,2,0.3,0,0,0,0,5,0
`;

function expectCode(run: () => unknown, code: CsvImportError['code']): void {
  try {
    run();
    throw new Error('expected a CsvImportError');
  } catch (error) {
    expect(error).toBeInstanceOf(CsvImportError);
    expect((error as CsvImportError).code).toBe(code);
  }
}

afterEach(() => {
  hydrate(emptyState());
});

describe('tracker CSV parsing', () => {
  test('reads a MyFitnessPal diary, including a title line and quoted commas', () => {
    const result = parseDiaryCsv(MFP, { today: TODAY });
    expect(result.format).toBe('myfitnesspal');
    expect(result.rows).toHaveLength(3);
    expect(result.rejected).toBe(0);
    expect(result.rows[0].name).toBe('Oats, cooked');
    expect(result.rows[0].meal).toBe('breakfast');
    expect(result.rows[0].kcal).toBe(150);
    expect(result.rows[0].p).toBe(6);
    expect(result.rows[0].fiber).toBe(4);
    expect(result.rows[0].sugar).toBe(1);
    expect(result.rows[2].name).toBe('Rice "basmati"');
    expect(result.rows[2].meal).toBe('snack');
    expect(result.firstDate).toBe('2026-01-02');
    expect(result.lastDate).toBe('2026-01-03');
    expect(result.totalKcal).toBe(520);
  });

  test('reads a Cronometer export with grams, sodium and saturated fat', () => {
    const result = parseDiaryCsv(CRONOMETER, { today: TODAY });
    expect(result.format).toBe('cronometer');
    expect(result.rows[0].grams).toBe(150);
    expect(result.rows[0].sodium).toBe(5);
    expect(result.rows[0].satFat).toBe(0.3);
    expect(result.rows[1].meal).toBe('snack');
    expect(result.rows[1].name).toBe('Black coffee');
    expect(result.rows[1].p).toBe(0.3);
  });

  test('accepts semicolons and decimal commas', () => {
    const result = parseDiaryCsv(
      'Date;Meal;Food;Calories;Protein;Carbs;Fat\n01/02/2026;Snack;Yoghurt;120;10,5;8,2;3,1\n',
      { today: TODAY }
    );
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0].date).toBe('2026-01-02');
    expect(result.rows[0].p).toBe(10.5);
    expect(result.rows[0].c).toBe(8.2);
    expect(result.rows[0].f).toBe(3.1);
  });

  test('handles a BOM, CRLF line endings and a zero-calorie row', () => {
    const text =
      '\uFEFFDate,Meal,Food,Calories,Protein,Carbs,Fat\r\n' +
      '2026-01-04,Snacks,Water,0,0,0,0\r\n' +
      '2026-01-04,Breakfast,Egg,78,6.3,0.6,5.3\r\n';
    const result = parseDiaryCsv(text, { today: TODAY });
    expect(result.rows).toHaveLength(2);
    // Breakfast sorts before snacks on the same day.
    expect(result.rows[0].name).toBe('Egg');
    expect(result.rows[1].name).toBe('Water');
    expect(result.rows[1].kcal).toBe(0);
  });

  test('sorts rows by date and meal order', () => {
    const result = parseDiaryCsv(
      'Date,Meal,Food,Calories\n2026-01-02,Dinner,Soup,300\n2026-01-01,Snack,Nuts,200\n2026-01-02,Breakfast,Toast,100\n',
      { today: TODAY }
    );
    expect(result.rows.map((row) => `${row.date}/${row.meal}`)).toEqual([
      '2026-01-01/snack',
      '2026-01-02/breakfast',
      '2026-01-02/dinner',
    ]);
  });

  test('falls back to a generic header map', () => {
    const result = parseDiaryCsv(
      'Date,Name,Energy (kcal),Protein (g),Carbohydrates (g),Total Fat (g)\n2026-01-02,Lentil soup,240,12,30,6\n',
      { today: TODAY }
    );
    expect(result.format).toBe('generic');
    expect(result.rows[0].name).toBe('Lentil soup');
    expect(result.rows[0].kcal).toBe(240);
    expect(result.rows[0].c).toBe(30);
  });

  test('rejects bad rows but keeps the good ones', () => {
    const result = parseDiaryCsv(
      'Date,Meal,Food,Calories,Protein,Carbs,Fat\n' +
        '2026-01-02,Lunch,,100,1,1,1\n' +
        '2026-01-02,Lunch,Bar,-5,1,1,1\n' +
        '2026-02-31,Lunch,Bar,100,1,1,1\n' +
        '2027-01-01,Lunch,Bar,100,1,1,1\n' +
        '1999-12-31,Lunch,Bar,100,1,1,1\n' +
        '2026-01-02,Lunch,Good bar,100,4,10,3\n',
      { today: TODAY }
    );
    expect(result.rows).toHaveLength(1);
    expect(result.rejected).toBe(5);
    expect(result.rows[0].name).toBe('Good bar');
  });

  test('refuses files that cannot describe a diary', () => {
    expectCode(() => parseDiaryCsv(''), 'empty');
    expectCode(() => parseDiaryCsv('   \n  '), 'empty');
    expectCode(() => parseDiaryCsv('foo,bar\n1,2'), 'no-columns');
    expectCode(
      () => parseDiaryCsv('Date,Food,Calories\n2027-01-01,Bar,100', { today: TODAY }),
      'no-rows'
    );
    expectCode(
      () => parseDiaryCsv('Date,Food,Calories\n2026-01-01,Bar,100', { byteLength: MAX_CSV_BYTES + 1 }),
      'too-large'
    );
  });
});

describe('tracker date, meal and number helpers', () => {
  test('parses the common date shapes', () => {
    expect(parseDiaryDate('2026-01-02', TODAY)).toBe('2026-01-02');
    expect(parseDiaryDate('2026/01/03', TODAY)).toBe('2026-01-03');
    expect(parseDiaryDate('1/4/2026', TODAY)).toBe('2026-01-04');
    expect(parseDiaryDate('01/05/26', TODAY)).toBe('2026-01-05');
    expect(parseDiaryDate('Jan 6, 2026', TODAY)).toBe('2026-01-06');
    expect(parseDiaryDate('7 Jan 2026', TODAY)).toBe('2026-01-07');
    expect(parseDiaryDate('2026-01-08T12:30:00', TODAY)).toBe('2026-01-08');
  });

  test('rejects impossible and unusable dates', () => {
    expect(parseDiaryDate('2026-02-31', TODAY)).toBeNull();
    expect(parseDiaryDate('13/01/2026', TODAY)).toBeNull();
    expect(parseDiaryDate('2027-01-01', TODAY)).toBeNull();
    expect(parseDiaryDate('1999-12-31', TODAY)).toBeNull();
    expect(parseDiaryDate('not a date', TODAY)).toBeNull();
    expect(parseDiaryDate('', TODAY)).toBeNull();
  });

  test('maps meal labels to the four Fuel meals', () => {
    expect(parseDiaryMeal('Breakfast')).toBe('breakfast');
    expect(parseDiaryMeal('LUNCH')).toBe('lunch');
    expect(parseDiaryMeal('Dinner')).toBe('dinner');
    expect(parseDiaryMeal('Morning Snack')).toBe('snack');
    expect(parseDiaryMeal('Pre-workout')).toBe('snack');
    expect(parseDiaryMeal('Other')).toBe('snack');
    expect(parseDiaryMeal('')).toBe('snack');
  });

  test('reads numbers with units, thousands separators and traces', () => {
    expect(parseDiaryNumber('1,234')).toBe(1234);
    expect(parseDiaryNumber('150 kcal')).toBe(150);
    expect(parseDiaryNumber('<1')).toBe(1);
    expect(parseDiaryNumber('3.6 g')).toBe(3.6);
    expect(parseDiaryNumber('10,5', true)).toBe(10.5);
    expect(parseDiaryNumber('10.5', true)).toBe(10.5);
    expect(parseDiaryNumber('1,234', true)).toBe(1234);
    expect(parseDiaryNumber('1.500,25', true)).toBe(1500.25);
    expect(parseDiaryNumber('')).toBeNull();
    expect(parseDiaryNumber('n/a')).toBeNull();
  });
});

describe('importing into the diary', () => {
  test('adds snapshot entries once and skips a repeated file', () => {
    hydrate(emptyState());
    const { rows } = parseDiaryCsv(MFP, { today: TODAY });
    const first = addImportedEntries(rows);
    expect(first).toEqual({ added: 3, skipped: 0 });
    const state = getState();
    expect(state.entries).toHaveLength(3);
    expect(state.entries[0].quick).toBe(true);
    expect(state.entries[0].name).toBe('Oats, cooked');
    expect(state.entries[0].date).toBe('2026-01-02');
    expect(state.entries[0].meal).toBe('breakfast');
    expect(state.entries[0].fiber).toBe(4);

    const second = addImportedEntries(rows);
    expect(second).toEqual({ added: 0, skipped: 3 });
    expect(getState().entries).toHaveLength(3);
  });

  test('a different meal on the same day is not treated as a duplicate', () => {
    hydrate(emptyState());
    const { rows } = parseDiaryCsv(MFP, { today: TODAY });
    addImportedEntries(rows);
    const result = addImportedEntries([
      { date: '2026-01-02', meal: 'dinner', name: 'Oats, cooked', kcal: 150, p: 6, c: 27, f: 3 },
    ]);
    expect(result).toEqual({ added: 1, skipped: 0 });
    expect(getState().entries).toHaveLength(4);
  });

  test('reads the added label nutrient columns, their aliases and explicit zeros', () => {
    const csv = [
      'Date,Meal,Food,Calories,Protein,Carbs,Fat,Phosphorus (mg),Copper (mg),Manganese (mg),Selenium (µg),Vitamin E (mg),Vitamin K (µg),Thiamine (mg),Riboflavin (mg),Niacin (mg),Vitamin B6 (mg)',
      '2026-01-02,Snack,Seed mix,200,7,12,14,300,0.4,1.2,20,6,35,0.4,0.2,3,0.5',
      '2026-01-02,Snack,Water,0,0,0,0,0,0,0,0,0,0,0,0,0,0',
    ].join('\n');
    const result = parseDiaryCsv(csv, { today: TODAY });
    expect(result.rejected).toBe(0);
    expect(result.rows[0].micros).toEqual({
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
    });
    // Explicit zeros survive; the ten keys are all present.
    expect(result.rows[1].micros).toEqual({
      phosphorus: 0,
      copper: 0,
      manganese: 0,
      selenium: 0,
      vitaminE: 0,
      vitaminK: 0,
      thiamin: 0,
      riboflavin: 0,
      niacin: 0,
      vitaminB6: 0,
    });
  });

  test('reads the last five label nutrients and their vitamin aliases', () => {
    const csv = [
      'Date,Meal,Food,Calories,Protein,Carbs,Fat,Pantothenic acid (mg),Vitamin B7 (µg),Choline (mg),Iodine (mcg),Chloride (mg)',
      '2026-01-02,Snack,Label food,120,4,12,4,0.5,15,80,22,0',
    ].join('\n');
    const result = parseDiaryCsv(csv, { today: TODAY });
    expect(result.rejected).toBe(0);
    expect(result.rows[0].micros).toEqual({
      pantothenicAcid: 0.5,
      biotin: 15,
      choline: 80,
      iodine: 22,
      chloride: 0,
    });
  });
});
