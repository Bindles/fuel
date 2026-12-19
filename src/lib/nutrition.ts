/**
 * Nutrition maths: energy targets, macro targets and exercise burn.
 * Pure functions — no DOM, no storage — so they are benchmarkable and testable.
 */

import { addDays, daysBetween } from './date';

export type Sex = 'female' | 'male';
export type Goal = 'lose' | 'maintain' | 'gain';
export type ActivityKey = 'sedentary' | 'light' | 'moderate' | 'high' | 'athlete';
export type Units = 'metric' | 'imperial';

export interface Profile {
  sex: Sex;
  age: number;
  heightCm: number;
  weightKg: number;
  activity: ActivityKey;
  goal: Goal;
  rateKgPerWeek: number;
  units: Units;
  /** Optional target weight; enables the projected goal date. */
  goalWeightKg?: number;
}

export interface Targets {
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
}

/**
 * The one adherence rule shared by the weekly review, Insights and Progress.
 * A day is on target within 10% of the base calorie target — never a
 * training-credited daily budget.
 */
export function withinCalorieTarget(kcal: number, target: number): boolean {
  return target > 0 && Math.abs(kcal - target) <= target * 0.1;
}

export const ACTIVITY_LABEL: Record<ActivityKey, string> = {
  sedentary: 'Sedentary — desk job, little exercise',
  light: 'Light — 1–3 sessions a week',
  moderate: 'Moderate — 3–5 sessions a week',
  high: 'High — 6–7 sessions a week',
  athlete: 'Athlete — training twice a day',
};

export const ACTIVITY_FACTOR: Record<ActivityKey, number> = {
  sedentary: 1.2,
  light: 1.375,
  moderate: 1.55,
  high: 1.725,
  athlete: 1.9,
};

export const GOAL_LABEL: Record<Goal, string> = {
  lose: 'Lose fat',
  maintain: 'Maintain',
  gain: 'Build muscle',
};

/** Mifflin–St Jeor resting energy expenditure. */
export function bmr(profile: Profile): number {
  const base = 10 * profile.weightKg + 6.25 * profile.heightCm - 5 * profile.age;
  return base + (profile.sex === 'male' ? 5 : -161);
}

/** Total daily energy expenditure. */
export function tdee(profile: Profile): number {
  return bmr(profile) * ACTIVITY_FACTOR[profile.activity];
}

/** 1 kg of body fat ≈ 7700 kcal. */
const KCAL_PER_KG_FAT = 7700;

/** The app's calorie intake floor: 1,500 kcal for men, 1,200 kcal for women. */
export function intakeFloor(profile: Pick<Profile, 'sex'>): number {
  return profile.sex === 'male' ? 1500 : 1200;
}

/**
 * Daily calorie offset implied by the goal and weekly rate: negative for a
 * loss goal, positive for a gain goal, zero for maintain. Automatic targets
 * and the adaptive suggestion share this rule so they never drift apart.
 */
export function goalRateDelta(profile: Pick<Profile, 'goal' | 'rateKgPerWeek'>): number {
  if (profile.goal === 'maintain') return 0;
  const rate = Number.isFinite(profile.rateKgPerWeek) ? Math.abs(profile.rateKgPerWeek) : 0;
  const dailyDelta = (rate * KCAL_PER_KG_FAT) / 7;
  return profile.goal === 'lose' ? -dailyDelta : dailyDelta;
}

/**
 * Turn a calorie number into a complete target using the same floor,
 * protein, fat, carbohydrate and fibre rules as automatic targets. Callers
 * may pass a maxKcal to share the custom-target upper bound.
 */
export function targetsForKcal(profile: Profile, kcal: number, maxKcal = Infinity): Targets {
  const floor = intakeFloor(profile);
  const bounded = Math.min(maxKcal, Math.max(floor, kcal));
  const energy = Math.round(Number.isFinite(bounded) ? bounded : floor);
  const protein = Math.round(profile.weightKg * (profile.goal === 'lose' ? 2 : 1.8));
  const fat = Math.round(Math.max(profile.weightKg * 0.7, (energy * 0.22) / 9));
  const carbs = Math.max(40, Math.round((energy - protein * 4 - fat * 9) / 4));
  const fiber = Math.round((energy / 1000) * 14);
  return { kcal: energy, protein, carbs, fat, fiber };
}

/**
 * Automatic targets: energy from TDEE ± goal rate, protein by body weight,
 * fat at a hormonal-health floor, carbohydrate filling the remainder.
 */
export function autoTargets(profile: Profile): Targets {
  return targetsForKcal(profile, tdee(profile) + goalRateDelta(profile));
}

export function bmi(profile: Profile): number {
  const m = profile.heightCm / 100;
  return m > 0 ? profile.weightKg / (m * m) : 0;
}

export function bmiBand(value: number): string {
  if (value < 18.5) return 'Underweight';
  if (value < 25) return 'Healthy range';
  if (value < 30) return 'Overweight';
  return 'Obese range';
}

/** Standard MET equation: kcal = MET × 3.5 × kg / 200 × minutes. */
export function exerciseBurn(met: number, weightKg: number, minutes: number): number {
  return Math.round((met * 3.5 * weightKg) / 200 * minutes);
}

export interface Macro {
  kcal: number;
  p: number;
  c: number;
  f: number;
  fiber: number;
}

/** Optional nutrients, present only where a published value exists. */
export interface Micro {
  /** total sugars, g per 100 g */
  sugar?: number;
  /** saturated fat, g per 100 g */
  satFat?: number;
  /** sodium, mg per 100 g */
  sodium?: number;
  /** Extra vitamins and minerals, present only where a published value exists. */
  micros?: ExtraMicros;
}

/**
 * Additional micronutrients. Units are stable and shown in the UI:
 * mg for the minerals, vitamin C, E, choline and the B vitamins except folate,
 * B12, biotin and iodine; µg for vitamin A (RAE), D, K, B12, folate (DFE),
 * biotin and iodine.
 */
export const EXTRA_MICRO_KEYS = [
  'calcium',
  'iron',
  'potassium',
  'magnesium',
  'zinc',
  'phosphorus',
  'copper',
  'manganese',
  'selenium',
  'vitaminA',
  'vitaminC',
  'vitaminD',
  'vitaminE',
  'vitaminK',
  'thiamin',
  'riboflavin',
  'niacin',
  'vitaminB6',
  'vitaminB12',
  'folate',
  'pantothenicAcid',
  'biotin',
  'choline',
  'iodine',
  'chloride',
] as const;

export type ExtraMicroKey = (typeof EXTRA_MICRO_KEYS)[number];
export type ExtraMicros = Partial<Record<ExtraMicroKey, number>>;

/** Optional daily goals; a missing key uses the profile reference value. */
export type MicroTargets = Partial<Record<ExtraMicroKey, number>>;

/** Labels, units and input ceilings shared by the food form and the report. */
export const EXTRA_MICRO_META: Record<
  ExtraMicroKey,
  { label: string; unit: 'mg' | 'µg'; max: number; step: number }
> = {
  calcium: { label: 'Calcium', unit: 'mg', max: 5_000, step: 1 },
  iron: { label: 'Iron', unit: 'mg', max: 100, step: 0.1 },
  potassium: { label: 'Potassium', unit: 'mg', max: 10_000, step: 1 },
  magnesium: { label: 'Magnesium', unit: 'mg', max: 2_000, step: 1 },
  zinc: { label: 'Zinc', unit: 'mg', max: 100, step: 0.1 },
  phosphorus: { label: 'Phosphorus', unit: 'mg', max: 10_000, step: 1 },
  copper: { label: 'Copper', unit: 'mg', max: 100, step: 0.01 },
  manganese: { label: 'Manganese', unit: 'mg', max: 100, step: 0.01 },
  selenium: { label: 'Selenium', unit: 'µg', max: 1_000, step: 0.1 },
  vitaminA: { label: 'Vitamin A', unit: 'µg', max: 10_000, step: 1 },
  vitaminC: { label: 'Vitamin C', unit: 'mg', max: 5_000, step: 0.1 },
  vitaminD: { label: 'Vitamin D', unit: 'µg', max: 1_000, step: 0.1 },
  vitaminE: { label: 'Vitamin E', unit: 'mg', max: 1_000, step: 0.1 },
  vitaminK: { label: 'Vitamin K', unit: 'µg', max: 10_000, step: 0.1 },
  thiamin: { label: 'Thiamin (B1)', unit: 'mg', max: 100, step: 0.01 },
  riboflavin: { label: 'Riboflavin (B2)', unit: 'mg', max: 100, step: 0.01 },
  niacin: { label: 'Niacin (B3)', unit: 'mg', max: 1_000, step: 0.1 },
  vitaminB6: { label: 'Vitamin B6', unit: 'mg', max: 100, step: 0.01 },
  vitaminB12: { label: 'Vitamin B12', unit: 'µg', max: 1_000, step: 0.1 },
  folate: { label: 'Folate', unit: 'µg', max: 5_000, step: 1 },
  pantothenicAcid: { label: 'Pantothenic acid (B5)', unit: 'mg', max: 100, step: 0.01 },
  biotin: { label: 'Biotin (B7)', unit: 'µg', max: 10_000, step: 0.1 },
  choline: { label: 'Choline', unit: 'mg', max: 10_000, step: 1 },
  iodine: { label: 'Iodine', unit: 'µg', max: 5_000, step: 0.1 },
  chloride: { label: 'Chloride', unit: 'mg', max: 20_000, step: 1 },
};

/**
 * One bounds and precision rule for a custom micronutrient target. A value
 * that rounds to zero is not a target; blank is how the reference is chosen.
 */
export function normalizeMicroTarget(key: ExtraMicroKey, raw: unknown): number | undefined {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return undefined;
  const value = Math.round(Math.min(EXTRA_MICRO_META[key].max, raw) * 100) / 100;
  return value > 0 ? value : undefined;
}

export interface Nutrients extends Macro, Micro {}

export const EMPTY_MACRO: Macro = { kcal: 0, p: 0, c: 0, f: 0, fiber: 0 };

/* ------------------------------------------------------- meal distribution */

export const DEFAULT_MEAL_SPLIT = [25, 30, 35, 10];

/**
 * Four non-negative percentages that add up to 100. Invalid imports fall back
 * to the default rather than leaving a split that cannot be displayed.
 */
export function normalizeMealSplit(raw: unknown): number[] {
  if (!Array.isArray(raw) || raw.length !== 4) return [...DEFAULT_MEAL_SPLIT];
  const values = raw.map((value) => Number(value));
  if (values.some((value) => !Number.isFinite(value) || value < 0)) {
    return [...DEFAULT_MEAL_SPLIT];
  }
  const total = values.reduce((sum, value) => sum + value, 0);
  if (total <= 0) return [...DEFAULT_MEAL_SPLIT];
  const rounded = values.map((value) => Math.round((value / total) * 100));
  let difference = 100 - rounded.reduce((sum, value) => sum + value, 0);
  // Rounding across four shares can miss by a point or two; put the difference
  // on the largest share so no value goes negative.
  while (difference !== 0) {
    let largest = 0;
    for (let i = 1; i < rounded.length; i++) if (rounded[i] > rounded[largest]) largest = i;
    const step = difference > 0 ? 1 : -1;
    if (rounded[largest] + step < 0) break;
    rounded[largest] += step;
    difference -= step;
  }
  return rounded;
}

/** Split a calorie budget across meals by percentage, largest remainder first. */
export function mealKcalTargets(total: number, split: number[]): number[] {
  const safe = split.length === 4 ? split : DEFAULT_MEAL_SPLIT;
  const budget = Math.max(0, Math.round(total));
  const exact = safe.map((share) => (budget * share) / 100);
  const out = exact.map(Math.floor);
  let remainder = budget - out.reduce((sum, value) => sum + value, 0);
  const order = exact
    .map((value, index) => ({ index, fraction: value - Math.floor(value) }))
    .sort((a, b) => b.fraction - a.fraction);
  let cursor = 0;
  while (remainder > 0 && order.length) {
    out[order[cursor % order.length].index] += 1;
    remainder--;
    cursor++;
  }
  return out;
}

/** A rolling seven-day calorie balance, capped naturally by the window. */
export function weekBalance(
  kcalByDay: Map<string, number>,
  endKey: string,
  dailyTarget: number,
  trainingCredit = 0
): { start: string; end: string; target: number; consumed: number; balance: number } {
  const start = addDays(endKey, -6);
  let consumed = 0;
  for (const [date, kcal] of kcalByDay) {
    if (date >= start && date <= endKey) consumed += kcal;
  }
  const target = Math.round(dailyTarget) * 7 + Math.round(trainingCredit);
  return { start, end: endKey, target, consumed, balance: target - consumed };
}

/**
 * Estimate maintenance energy from what actually happened: average logged
 * intake minus the energy implied by the weight trend. Deliberately refuses
 * thin data instead of inventing a precise-looking number.
 */
export function estimatedMaintenance(
  entries: { date: string; kcal: number }[],
  weights: { date: string; kg: number }[],
  endKey: string,
  days = 28
): number | null {
  if (!Number.isFinite(days) || days < 14) return null;
  const start = addDays(endKey, -(days - 1));
  const byDay = new Map<string, number>();
  for (const entry of entries) {
    if (entry.date < start || entry.date > endKey) continue;
    byDay.set(entry.date, (byDay.get(entry.date) ?? 0) + entry.kcal);
  }
  if (byDay.size < 10) return null;
  const points = weights
    .filter((log) => log.date >= start && log.date <= endKey)
    .sort((a, b) => a.date.localeCompare(b.date));
  if (points.length < 2) return null;
  const first = points[0];
  const last = points[points.length - 1];
  const span = daysBetween(first.date, last.date);
  if (span < 7) return null;
  const intake = [...byDay.values()].reduce((sum, value) => sum + value, 0) / byDay.size;
  const impliedDailyChange = ((last.kg - first.kg) * KCAL_PER_KG_FAT) / span;
  const estimate = intake - impliedDailyChange;
  if (!Number.isFinite(estimate) || estimate < 1000 || estimate > 6000) return null;
  return Math.round(estimate / 10) * 10;
}

/**
 * Scale an already-logged snapshot to a new portion.
 * The entry owns its nutrition, so this never re-reads a food or recipe that
 * may have changed since it was logged.
 */
export function scaleSnapshot(
  snapshot: Macro & Micro,
  fromGrams: number,
  toGrams: number
): Nutrients {
  if (!(fromGrams > 0) || !(toGrams > 0)) return { ...snapshot };
  const k = toGrams / fromGrams;
  const out: Nutrients = {
    kcal: Math.round(snapshot.kcal * k),
    p: Math.round(snapshot.p * k * 10) / 10,
    c: Math.round(snapshot.c * k * 10) / 10,
    f: Math.round(snapshot.f * k * 10) / 10,
    fiber: Math.round(snapshot.fiber * k * 10) / 10,
  };
  scaleMicrosInto(out, snapshot, k);
  return out;
}

/** Scale per-100 g values to a portion. */
export function scaleFood(
  food: Macro & Micro,
  gramsValue: number
): Nutrients {
  const k = gramsValue / 100;
  const out: Nutrients = {
    kcal: Math.round(food.kcal * k),
    p: Math.round(food.p * k * 10) / 10,
    c: Math.round(food.c * k * 10) / 10,
    f: Math.round(food.f * k * 10) / 10,
    fiber: Math.round(food.fiber * k * 10) / 10,
  };
  scaleMicrosInto(out, food, k);
  return out;
}

/** Only keep micros that were actually known: an absent value stays absent. */
function scaleMicrosInto(out: Micro, source: Micro, factor: number): void {
  if (typeof source.sugar === 'number' && Number.isFinite(source.sugar)) {
    out.sugar = Math.round(source.sugar * factor * 10) / 10;
  }
  if (typeof source.satFat === 'number' && Number.isFinite(source.satFat)) {
    out.satFat = Math.round(source.satFat * factor * 10) / 10;
  }
  if (typeof source.sodium === 'number' && Number.isFinite(source.sodium)) {
    out.sodium = Math.round(source.sodium * factor);
  }
  if (source.micros) {
    const scaled = scaleExtraMicros(source.micros, factor);
    if (scaled) out.micros = scaled;
  }
}

/** Scale the optional extra micros; an absent value stays absent. */
export function scaleExtraMicros(source: ExtraMicros, factor: number): ExtraMicros | undefined {
  let out: ExtraMicros | undefined;
  for (const key of EXTRA_MICRO_KEYS) {
    const value = source[key];
    if (typeof value !== 'number' || !Number.isFinite(value)) continue;
    out ??= {};
    out[key] = Math.round(value * factor * 100) / 100;
  }
  return out;
}

