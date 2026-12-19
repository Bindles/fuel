import { describe, expect, test } from 'bun:test';
import {
  buildNutrientReport,
  buildNutrientTrend,
  referenceIntakes,
  type NutrientKey,
  type NutrientReport,
} from '../src/lib/nutrients';
import type { Entry } from '../src/lib/store';
import {
  normalizeMicroTarget,
  type MicroTargets,
  type Profile,
  type Targets,
} from '../src/lib/nutrition';

const profile: Profile = {
  sex: 'female',
  age: 35,
  heightCm: 168,
  weightKg: 68,
  activity: 'moderate',
  goal: 'maintain',
  rateKgPerWeek: 0.5,
  units: 'metric',
};

const targets: Targets = { kcal: 2000, protein: 120, carbs: 220, fat: 70, fiber: 28 };

let sequence = 0;

function entry(date: string, patch: Partial<Entry> = {}): Entry {
  sequence++;
  return {
    id: `entry-${sequence}`,
    date,
    meal: 'breakfast',
    name: 'Food',
    at: sequence,
    kcal: 100,
    p: 10,
    c: 10,
    f: 2,
    fiber: 2,
    ...patch,
  };
}

function reportFor(
  entries: Entry[],
  days: 7 | 30 = 7,
  microTargets?: MicroTargets
): NutrientReport {
  return buildNutrientReport(entries, {
    days,
    today: '2026-01-10',
    targets,
    profile,
    microTargets,
  });
}

function row(report: NutrientReport, key: string) {
  const found = report.rows.find((candidate) => candidate.key === key);
  if (!found) throw new Error(`missing row ${key}`);
  return found;
}

function trendFor(
  entries: Entry[],
  key: NutrientKey,
  days: 30 | 90 = 30,
  microTargets?: MicroTargets
) {
  return buildNutrientTrend(entries, key, {
    days,
    today: '2026-01-10',
    targets,
    profile,
    microTargets,
  });
}

describe('referenceIntakes', () => {
  test('adjusts iron, calcium, magnesium and potassium by age and sex', () => {
    const younger = referenceIntakes(profile);
    expect(younger.protein.value).toBe(54);
    expect(younger.iron.value).toBe(18);
    expect(younger.calcium.value).toBe(1000);
    expect(younger.potassium.value).toBe(2600);
    expect(younger.magnesium.value).toBe(310);

    const older = referenceIntakes({ ...profile, age: 60 });
    expect(older.iron.value).toBe(8);
    expect(older.calcium.value).toBe(1200);

    const olderMan = referenceIntakes({ ...profile, sex: 'male', age: 75 });
    expect(olderMan.iron.value).toBe(8);
    expect(olderMan.calcium.value).toBe(1200);
    expect(olderMan.potassium.value).toBe(3400);
    expect(olderMan.magnesium.value).toBe(420);
    expect(olderMan.vitaminD.value).toBe(20);
    expect(younger.vitaminD.value).toBe(15);

    const teen = referenceIntakes({ ...profile, age: 16 });
    expect(teen.iron.value).toBe(15);
    expect(teen.calcium.value).toBe(1300);
  });

  test('gives the added label nutrients adult references adjusted by sex and age', () => {
    const woman = referenceIntakes(profile);
    expect(woman.phosphorus).toMatchObject({ value: 700, unit: 'mg' });
    expect(woman.copper).toMatchObject({ value: 0.9, unit: 'mg' });
    expect(woman.manganese).toMatchObject({ value: 1.8, unit: 'mg' });
    expect(woman.selenium).toMatchObject({ value: 55, unit: 'µg' });
    expect(woman.vitaminE).toMatchObject({ value: 15, unit: 'mg' });
    expect(woman.vitaminK).toMatchObject({ value: 90, unit: 'µg' });
    expect(woman.thiamin).toMatchObject({ value: 1.1, unit: 'mg' });
    expect(woman.riboflavin).toMatchObject({ value: 1.1, unit: 'mg' });
    expect(woman.niacin).toMatchObject({ value: 14, unit: 'mg' });
    expect(woman.vitaminB6).toMatchObject({ value: 1.3, unit: 'mg' });
    expect(woman.pantothenicAcid).toMatchObject({ value: 5, unit: 'mg', direction: 'goal' });
    expect(woman.biotin).toMatchObject({ value: 30, unit: 'µg', direction: 'goal' });
    expect(woman.choline).toMatchObject({ value: 425, unit: 'mg', direction: 'goal' });
    expect(woman.iodine).toMatchObject({ value: 150, unit: 'µg', direction: 'goal' });
    expect(woman.chloride).toMatchObject({ value: 2300, unit: 'mg', direction: 'goal' });

    const man = referenceIntakes({ ...profile, sex: 'male', age: 35 });
    expect(man.manganese.value).toBe(2.3);
    expect(man.choline.value).toBe(550);
    expect(man.pantothenicAcid.value).toBe(5);
    expect(man.biotin.value).toBe(30);
    expect(man.iodine.value).toBe(150);
    expect(man.chloride.value).toBe(2300);
    expect(man.vitaminK.value).toBe(120);
    expect(man.thiamin.value).toBe(1.2);
    expect(man.riboflavin.value).toBe(1.3);
    expect(man.niacin.value).toBe(16);

    const olderWoman = referenceIntakes({ ...profile, age: 60 });
    expect(olderWoman.vitaminB6.value).toBe(1.5);
    const olderMan = referenceIntakes({ ...profile, sex: 'male', age: 60 });
    expect(olderMan.vitaminB6.value).toBe(1.7);
  });

  test('marks sugars, saturated fat and sodium as upper limits', () => {
    const reference = referenceIntakes(profile);
    expect(reference.sugar.direction).toBe('limit');
    // Total sugars have no daily reference; 50 g belongs to added sugar.
    expect(reference.sugar.value).toBe(0);
    expect(reference.satFat.direction).toBe('limit');
    expect(reference.sodium.direction).toBe('limit');
    expect(reference.sodium.value).toBe(2300);
    expect(reference.protein.direction).toBe('goal');
  });

  test('custom targets normalize and drop values that round to zero', () => {
    expect(normalizeMicroTarget('calcium', 1_200.126)).toBe(1_200.13);
    expect(normalizeMicroTarget('calcium', 0.001)).toBeUndefined();
    expect(normalizeMicroTarget('calcium', -1)).toBeUndefined();
    expect(normalizeMicroTarget('calcium', 99_999)).toBe(5_000);
    expect(normalizeMicroTarget('calcium', '1200')).toBeUndefined();
  });

  test('a custom micronutrient target replaces only its own reference', () => {
    const reference = referenceIntakes(profile, { calcium: 1_200, vitaminD: 25 });
    expect(reference.calcium).toMatchObject({
      value: 1_200,
      unit: 'mg',
      direction: 'goal',
      custom: true,
    });
    expect(reference.vitaminD).toMatchObject({ value: 25, unit: 'µg', custom: true });
    expect(reference.iron.value).toBe(18);
    expect(reference.iron.custom).toBeUndefined();

    // Invalid direct values are ignored, and oversized values stay bounded.
    const invalid = referenceIntakes(profile, { calcium: 0, iron: Number.NaN });
    expect(invalid.calcium.value).toBe(1_000);
    expect(invalid.iron.value).toBe(18);
    expect(referenceIntakes(profile, { calcium: 99_999 }).calcium.value).toBe(5_000);
  });
});

describe('buildNutrientReport', () => {
  test('uses exactly the requested 7 or 30 day window ending today', () => {
    const entries = [
      entry('2026-01-10'),
      entry('2026-01-09'),
      entry('2026-01-05'),
      entry('2026-01-03'),
      entry('2026-01-11'),
      entry('2025-12-11'),
    ];
    const week = reportFor(entries, 7);
    expect(week.loggedDays).toBe(3);
    expect(week.entries).toBe(3);

    const month = reportFor(entries, 30);
    expect(month.loggedDays).toBe(4);
    expect(month.entries).toBe(4);
    expect(month.days).toBe(30);

    // The 30-day window starts on Dec 12; Dec 11 is one day too old.
    const boundary = reportFor([entry('2025-12-12'), entry('2025-12-11')], 30);
    expect(boundary.loggedDays).toBe(1);
    expect(boundary.entries).toBe(1);
  });

  test('averages over days carrying the nutrient, not over every logged day', () => {
    const entries = [
      entry('2026-01-10', { p: 10, micros: { calcium: 100 } }),
      entry('2026-01-09', { p: 20 }),
      entry('2026-01-08', { p: 30, micros: { calcium: 300 } }),
    ];
    const report = reportFor(entries);

    const calcium = row(report, 'calcium');
    expect(calcium.value).toBe(200);
    expect(calcium.days).toBe(2);
    expect(calcium.percent).toBe(20);

    // Protein exists on every logged day, so its divisor is 3.
    expect(row(report, 'protein').value).toBe(20);
    expect(row(report, 'protein').days).toBe(3);
    expect(report.entriesWithMicros).toBe(2);
  });

  test('shows unknown as unknown and keeps an explicit zero as a real value', () => {
    const report = reportFor([entry('2026-01-10')]);
    const missing = row(report, 'calcium');
    expect(missing.value).toBeUndefined();
    expect(missing.days).toBe(0);
    expect(missing.tone).toBe('unknown');

    const zeroReport = reportFor([entry('2026-01-10', { sodium: 0 })]);
    const zero = row(zeroReport, 'sodium');
    expect(zero.value).toBe(0);
    expect(zero.days).toBe(1);
    expect(zero.tone).toBe('ok');
    expect(zero.percent).toBe(0);
  });

  test('never marks a limit nutrient as low', () => {
    const report = reportFor([entry('2026-01-10', { sodium: 100, sugar: 2, satFat: 1 })]);
    for (const key of ['sodium', 'sugar', 'satFat']) {
      const nutrient = row(report, key);
      expect(nutrient.direction).toBe('limit');
      expect(nutrient.tone).not.toBe('low');
      if (key === 'sugar') {
        // Total sugars have no daily reference, so there is no percent tone.
        expect(nutrient.reference).toBeUndefined();
        expect(nutrient.tone).toBe('unknown');
      } else {
        expect(nutrient.tone).toBe('ok');
      }
    }

    const high = reportFor([entry('2026-01-10', { sodium: 3000 })]);
    expect(row(high, 'sodium').tone).toBe('high');
  });

  test('marks a low goal as low and a very high goal as high', () => {
    const report = reportFor([entry('2026-01-10', { micros: { calcium: 100 } })]);
    expect(row(report, 'calcium').tone).toBe('low');

    const high = reportFor([entry('2026-01-10', { micros: { calcium: 3000 } })]);
    expect(row(high, 'calcium').tone).toBe('high');
  });

  test('ranks top sources by total share of a target day', () => {
    const entries = [
      entry('2026-01-10', { name: 'Milk', micros: { calcium: 100 } }),
      entry('2026-01-10', { name: 'Milk', micros: { calcium: 300 } }),
      entry('2026-01-10', { name: 'Spinach', micros: { iron: 9 } }),
    ];
    const report = reportFor(entries);

    const milk = report.topSources.filter(
      (source) => source.name === 'Milk' && source.label === 'Calcium'
    );
    expect(milk).toHaveLength(1);
    expect(milk[0]?.label).toBe('Calcium');
    // Two servings add up; a single large serving is not treated as the whole story.
    expect(milk[0]?.amount).toBe(400);
    expect(report.topSources[0]?.name).toBe('Spinach');
    expect(report.topSources[0]?.label).toBe('Iron');
    expect(report.topSources.length).toBeLessThanOrEqual(6);
  });

  test('top sources list vitamins and minerals, never energy or macros', () => {
    const report = reportFor([
      entry('2026-01-10', { name: 'Olive oil', kcal: 900, p: 0, c: 0, f: 100 }),
      entry('2026-01-10', { name: 'Milk', micros: { calcium: 300 } }),
    ]);
    expect(report.topSources.length).toBeGreaterThan(0);
    expect(report.topSources.every((source) => source.label === 'Calcium')).toBe(true);
  });

  test('returns an empty report when the window has no entries', () => {
    const report = reportFor([entry('2025-12-01')]);
    expect(report.loggedDays).toBe(0);
    expect(report.entries).toBe(0);
    expect(report.entriesWithMicros).toBe(0);
    expect(report.topSources).toEqual([]);
    expect(report.rows.every((nutrient) => nutrient.value === undefined)).toBe(true);
    expect(report.rows.every((nutrient) => nutrient.tone === 'unknown')).toBe(true);
  });

  test('uses the user targets for energy and macros', () => {
    const report = reportFor([entry('2026-01-10', { kcal: 1500, p: 120 })]);
    expect(row(report, 'kcal').reference).toBe(2000);
    expect(row(report, 'kcal').percent).toBe(75);
    expect(row(report, 'protein').reference).toBe(120);
    expect(row(report, 'protein').percent).toBe(100);
    expect(row(report, 'protein').tone).toBe('ok');
  });

  test('custom micro targets drive percent, tone and top-source ranking', () => {
    const entries = [
      entry('2026-01-10', { name: 'Milk', micros: { calcium: 600 } }),
      entry('2026-01-10', { name: 'Spinach', micros: { iron: 9 } }),
    ];

    // By reference, milk covers 60% and spinach 50%, so milk ranks first.
    const referenceReport = reportFor(entries);
    expect(row(referenceReport, 'calcium').customTarget).toBeUndefined();
    expect(referenceReport.topSources[0]).toMatchObject({ name: 'Milk', label: 'Calcium' });

    // A 2,000 mg custom target drops milk to 30%; spinach now ranks first.
    const custom = reportFor(entries, 7, { calcium: 2_000 });
    const calcium = row(custom, 'calcium');
    expect(calcium.reference).toBe(2_000);
    expect(calcium.percent).toBe(30);
    expect(calcium.tone).toBe('low');
    expect(calcium.customTarget).toBe(true);
    expect(row(custom, 'iron').customTarget).toBeUndefined();
    expect(custom.topSources[0]).toMatchObject({ name: 'Spinach', label: 'Iron' });

    // A lower target moves the same 600 mg into the healthy range.
    const close = reportFor(entries, 7, { calcium: 800 });
    expect(row(close, 'calcium').percent).toBe(75);
    expect(row(close, 'calcium').tone).toBe('ok');
  });
});

describe('micronutrient density score', () => {
  const days = ['2026-01-10', '2026-01-09', '2026-01-08'];
  const daily = (date: string, patch: Partial<Entry> = {}) =>
    entry(date, { kcal: 2000, micros: { calcium: 500, iron: 9, vitaminC: 75 }, ...patch });

  test('averages capped density percentages per 2,000 kcal', () => {
    const report = reportFor(days.map((date) => daily(date)));
    expect(report.density.available).toBe(true);
    expect(report.density.score).toBe(67);
    expect(report.density.nutrients).toBe(3);
    expect(report.density.nutrientsTotal).toBe(25);
    expect(report.density.loggedDays).toBe(3);
    expect(report.density.avgKcal).toBe(2000);
    expect(report.density.parts.map((part) => part.key)).toEqual(['calcium', 'iron', 'vitaminC']);
    expect(report.density.parts.map((part) => part.percent)).toEqual([50, 50, 100]);

    // The same nutrients at half the energy are twice as dense per 2,000 kcal.
    const lowEnergy = reportFor(days.map((date) => daily(date, { kcal: 1000 })));
    expect(lowEnergy.density.avgKcal).toBe(1000);
    expect(lowEnergy.density.parts.map((part) => part.percent)).toEqual([100, 100, 100]);
    expect(lowEnergy.density.score).toBe(100);

    // A very high single nutrient is capped, so it cannot dominate the mean.
    const capped = reportFor(
      days.map((date) => daily(date, { micros: { calcium: 3000, iron: 9, vitaminC: 75 } }))
    );
    expect(capped.density.parts.find((part) => part.key === 'calcium')?.percent).toBe(100);
    expect(capped.density.score).toBe(83);
  });

  test('excludes missing nutrients and counts a real zero', () => {
    const missing = days.map((date) => daily(date, { micros: { iron: 9, vitaminC: 75, zinc: 4 } }));
    const missingReport = reportFor(missing);
    expect(missingReport.density.available).toBe(true);
    expect(missingReport.density.nutrients).toBe(3);
    expect(missingReport.density.parts.map((part) => part.key)).not.toContain('calcium');
    expect(missingReport.density.score).toBe(67);

    const withZero = days.map((date) =>
      daily(date, { micros: { calcium: 0, iron: 9, vitaminC: 75, zinc: 4 } })
    );
    const zeroReport = reportFor(withZero);
    expect(zeroReport.density.available).toBe(true);
    expect(zeroReport.density.nutrients).toBe(4);
    expect(zeroReport.density.parts.find((part) => part.key === 'calcium')).toMatchObject({
      value: 0,
      percent: 0,
    });
    expect(zeroReport.density.score).toBe(50);
  });

  test('withholds a score when coverage or energy is too thin', () => {
    const tooFewDays = reportFor(days.slice(0, 2).map((date) => daily(date)));
    expect(tooFewDays.density.available).toBe(false);
    expect(tooFewDays.density.score).toBeUndefined();
    expect(tooFewDays.density.loggedDays).toBe(2);
    expect(tooFewDays.density.minLoggedDays).toBe(3);

    const tooFewNutrients = reportFor(
      days.map((date) => daily(date, { micros: { calcium: 500, iron: 9 } }))
    );
    expect(tooFewNutrients.density.available).toBe(false);
    expect(tooFewNutrients.density.score).toBeUndefined();
    expect(tooFewNutrients.density.nutrients).toBe(2);
    expect(tooFewNutrients.density.minNutrients).toBe(3);

    const noEnergy = reportFor(days.map((date) => daily(date, { kcal: 0 })));
    expect(noEnergy.density.available).toBe(false);
    expect(noEnergy.density.score).toBeUndefined();
    expect(noEnergy.density.avgKcal).toBeUndefined();
    expect(noEnergy.density.parts).toEqual([]);

    const empty = reportFor([]);
    expect(empty.density.available).toBe(false);
    expect(empty.density.nutrients).toBe(0);
    expect(empty.density.score).toBeUndefined();
  });

  test('uses custom targets and never rewards upper-limit nutrients', () => {
    const base = days.map((date) => daily(date, { micros: { calcium: 600, iron: 9, vitaminC: 75 } }));
    const plain = reportFor(base);
    expect(plain.density.score).toBe(70);

    // Sodium, sugars and saturated fat are limits; adding them must not move the score.
    const withLimits = reportFor(
      days.map((date) =>
        daily(date, {
          micros: { calcium: 600, iron: 9, vitaminC: 75 },
          sodium: 5000,
          sugar: 100,
          satFat: 30,
        })
      )
    );
    expect(withLimits.density.score).toBe(plain.density.score);
    expect(withLimits.density.parts.map((part) => part.key)).toEqual(['calcium', 'iron', 'vitaminC']);

    const custom = reportFor(base, 7, { calcium: 1200 });
    const calcium = custom.density.parts.find((part) => part.key === 'calcium');
    expect(calcium).toMatchObject({ reference: 1200, percent: 50 });
    expect(custom.density.score).toBe(67);
  });
});

describe('buildNutrientTrend', () => {
  test('builds a 30 or 90 day trend with daily sums and honest coverage', () => {
    const entries = [
      entry('2026-01-10', { p: 20, micros: { calcium: 200 } }),
      entry('2026-01-10', { p: 10, micros: { calcium: 100 } }),
      entry('2026-01-09', { p: 30 }),
      entry('2026-01-08', { p: 40, micros: { calcium: 100 } }),
      entry('2025-12-01', { p: 50, micros: { calcium: 200 } }),
    ];
    const month = trendFor(entries, 'calcium', 30);
    expect(month.days).toBe(30);
    expect(month.points).toHaveLength(30);
    expect(month.points[29]).toMatchObject({
      date: '2026-01-10',
      value: 300,
      logged: true,
    });
    expect(month.points[28]).toMatchObject({ date: '2026-01-09', logged: true });
    expect(month.points[28]?.value).toBeUndefined();
    expect(month.daysWithValue).toBe(2);
    expect(month.loggedDays).toBe(3);
    expect(month.entries).toBe(4);
    expect(month.entriesWithValue).toBe(3);
    expect(month.value).toBe(200);
    expect(month.reference).toBe(1000);
    expect(month.percent).toBe(20);
    expect(month.tone).toBe('low');
    expect(month.points.some((point) => point.date === '2025-12-01')).toBe(false);

    const quarter = trendFor(entries, 'calcium', 90);
    expect(quarter.days).toBe(90);
    expect(quarter.points).toHaveLength(90);
    expect(quarter.daysWithValue).toBe(3);
    expect(quarter.loggedDays).toBe(4);
    expect(quarter.entries).toBe(5);
    expect(quarter.entriesWithValue).toBe(4);
    expect(quarter.value).toBe(200);
    expect(quarter.points.find((point) => point.date === '2025-12-01')?.value).toBe(200);
  });

  test('keeps zero as a real value and applies custom targets', () => {
    const entries = [
      entry('2026-01-10', { sodium: 0 }),
      entry('2026-01-09', { micros: { calcium: 600 } }),
      entry('2026-01-09', { micros: { calcium: 200 } }),
    ];
    const sodium = trendFor(entries, 'sodium', 30);
    expect(sodium.value).toBe(0);
    expect(sodium.daysWithValue).toBe(1);
    expect(sodium.percent).toBe(0);
    expect(sodium.tone).toBe('ok');
    expect(sodium.direction).toBe('limit');

    const calcium = trendFor(entries, 'calcium', 30, { calcium: 2000 });
    expect(calcium.value).toBe(800);
    expect(calcium.reference).toBe(2000);
    expect(calcium.percent).toBe(40);
    expect(calcium.customTarget).toBe(true);
  });

  test('reports no data and no target honestly', () => {
    const empty = trendFor([entry('2026-01-10')], 'calcium', 30);
    expect(empty.daysWithValue).toBe(0);
    expect(empty.value).toBeUndefined();
    expect(empty.percent).toBeUndefined();
    expect(empty.tone).toBe('unknown');
    expect(empty.points.every((point) => point.value === undefined)).toBe(true);
    expect(empty.loggedDays).toBe(1);
    expect(empty.entriesWithValue).toBe(0);

    const sugar = trendFor([entry('2026-01-10', { sugar: 20 })], 'sugar', 30);
    expect(sugar.value).toBe(20);
    expect(sugar.reference).toBeUndefined();
    expect(sugar.percent).toBeUndefined();
    expect(sugar.tone).toBe('unknown');
    expect(sugar.direction).toBe('limit');
  });
});
