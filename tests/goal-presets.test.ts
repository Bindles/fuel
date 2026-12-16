import { describe, expect, test } from 'bun:test';
import {
  applyGoalPreset,
  goalPresets,
  matchesCurrentTargets,
  validateCustomTargets,
  type GoalPreset,
} from '../src/lib/goal-presets';
import { autoTargets, type Profile } from '../src/lib/nutrition';

const profile: Profile = {
  sex: 'female',
  age: 30,
  heightCm: 165,
  weightKg: 60,
  activity: 'moderate',
  goal: 'lose',
  rateKgPerWeek: 0.5,
  units: 'metric',
};

function preset(id: string): GoalPreset {
  const found = goalPresets(profile).find((item) => item.id === id);
  if (!found) throw new Error(`missing preset ${id}`);
  return found;
}

function maintenanceKcal(): number {
  const base = autoTargets({ ...profile, goal: 'maintain', rateKgPerWeek: 0 });
  return Math.round(base.kcal / 10) * 10;
}

function macroKcal(item: GoalPreset): number {
  return item.protein * 4 + item.carbs * 4 + item.fat * 9;
}

describe('goal presets', () => {
  test('the four useful presets and custom are always present', () => {
    expect(goalPresets(profile).map((item) => item.id)).toEqual([
      'maintain',
      'cut',
      'lean-bulk',
      'high-protein',
      'custom',
    ]);
  });

  test('maintain does not stack on a profile that is already cutting', () => {
    expect(preset('maintain').kcal).toBe(maintenanceKcal());
    expect(preset('maintain').protein).toBe(Math.round(60 * 1.8));
  });

  test('cut uses 15% below maintenance and 2.0 g/kg protein', () => {
    const item = preset('cut');
    expect(item.kcal).toBe(Math.round((maintenanceKcal() * 0.85) / 10) * 10);
    expect(item.protein).toBe(120);
    expect(item.deltaKcal).toBeLessThan(0);
  });

  test('lean bulk uses 10% above maintenance and 1.9 g/kg protein', () => {
    const item = preset('lean-bulk');
    expect(item.kcal).toBe(Math.round((maintenanceKcal() * 1.1) / 10) * 10);
    expect(item.protein).toBe(114);
    expect(item.deltaKcal).toBeGreaterThan(0);
  });

  test('high protein keeps maintenance calories and lowers carbohydrate', () => {
    const maintain = preset('maintain');
    const high = preset('high-protein');
    expect(high.kcal).toBe(maintain.kcal);
    expect(high.protein).toBe(132);
    expect(high.carbs).toBeLessThan(maintain.carbs);
  });

  test('fat is 25% of calories and fibre follows 14 g per 1000 kcal', () => {
    for (const item of goalPresets(profile)) {
      expect(item.fat).toBe(Math.round((item.kcal * 0.25) / 9));
      expect(item.fiber).toBe(Math.round((item.kcal / 1000) * 14));
    }
  });

  test('macros add back to the calorie target within rounding', () => {
    for (const item of goalPresets(profile)) {
      expect(Math.abs(macroKcal(item) - item.kcal)).toBeLessThanOrEqual(4);
    }
  });

  test('every saved value is a whole number and never negative', () => {
    for (const item of goalPresets(profile)) {
      for (const value of [item.kcal, item.protein, item.carbs, item.fat, item.fiber]) {
        expect(Number.isInteger(value)).toBe(true);
        expect(value).toBeGreaterThanOrEqual(0);
      }
    }
  });

  test('a small profile is held at the 1200 kcal floor', () => {
    const small: Profile = {
      ...profile,
      weightKg: 40,
      heightCm: 150,
      age: 70,
      activity: 'sedentary',
    };
    const items = goalPresets(small);
    expect(items.find((item) => item.id === 'maintain')?.kcal).toBe(1200);
    expect(items.find((item) => item.id === 'cut')?.kcal).toBe(1200);
  });

  test('a small male cut respects the 1500 kcal floor', () => {
    const small: Profile = {
      ...profile,
      sex: 'male',
      weightKg: 50,
      heightCm: 160,
      age: 30,
      activity: 'sedentary',
    };
    const cut = goalPresets(small).find((item) => item.id === 'cut')!;
    expect(cut.kcal).toBeGreaterThanOrEqual(1500);
    expect(cut.detail).toContain('floored at 1500 kcal');
  });

  test('a very large profile is held at the 6000 kcal ceiling', () => {
    const large: Profile = {
      ...profile,
      sex: 'male',
      weightKg: 300,
      heightCm: 200,
      age: 20,
      activity: 'athlete',
    };
    for (const item of goalPresets(large)) {
      expect(item.kcal).toBeLessThanOrEqual(6000);
    }
    expect(goalPresets(large).find((item) => item.id === 'lean-bulk')?.kcal).toBe(6000);
  });

  test('deltaKcal is measured from the current target passed in', () => {
    const items = goalPresets(profile, 1800);
    expect(items.find((item) => item.id === 'maintain')?.deltaKcal).toBe(
      maintenanceKcal() - 1800
    );
    expect(items.find((item) => item.id === 'cut')?.deltaKcal).toBe(
      Math.round((maintenanceKcal() * 0.85) / 10) * 10 - 1800
    );
  });

  test('custom does not write targets', () => {
    expect(goalPresets(profile).find((item) => item.id === 'custom')?.detail).toContain(
      'your own'
    );
    expect(() => applyGoalPreset('custom', profile)).not.toThrow();
  });

  test('custom targets accept all five values and round them together', () => {
    expect(
      validateCustomTargets({ kcal: 2_345.4, protein: 140.6, carbs: 250.2, fat: 70.5, fiber: 30.5 })
    ).toEqual({
      ok: true,
      targets: { kcal: 2_345, protein: 141, carbs: 250, fat: 71, fiber: 31 },
    });
  });

  test('custom targets reject empty, negative or oversized fields by name', () => {
    const base = { kcal: 2_000, protein: 130, carbs: 220, fat: 70, fiber: 28 };
    expect(validateCustomTargets({ ...base, kcal: Number.NaN })).toMatchObject({
      ok: false,
      field: 'kcal',
    });
    expect(validateCustomTargets({ ...base, kcal: 1_199 })).toMatchObject({
      ok: false,
      field: 'kcal',
    });
    expect(validateCustomTargets({ ...base, protein: -1 })).toMatchObject({
      ok: false,
      field: 'protein',
    });
    expect(validateCustomTargets({ ...base, carbs: 1_001 })).toMatchObject({
      ok: false,
      field: 'carbs',
    });
    expect(validateCustomTargets({ ...base, fat: 501 })).toMatchObject({
      ok: false,
      field: 'fat',
    });
    expect(validateCustomTargets({ ...base, fiber: 201 })).toMatchObject({
      ok: false,
      field: 'fiber',
    });
  });

  test('the current-target matcher accepts rounding and rejects a real change', () => {
    const maintain = preset('maintain');
    expect(
      matchesCurrentTargets(maintain, {
        kcal: maintain.kcal + 5,
        protein: maintain.protein + 1,
        carbs: maintain.carbs + 2,
        fat: maintain.fat + 1,
        fiber: maintain.fiber + 1,
      })
    ).toBe(true);
    expect(
      matchesCurrentTargets(maintain, {
        kcal: maintain.kcal + 100,
        protein: maintain.protein,
        carbs: maintain.carbs,
        fat: maintain.fat,
        fiber: maintain.fiber,
      })
    ).toBe(false);
  });
});
