/**
 * Nutrient report maths. Pure functions: no DOM and no store access, so the
 * averages and the UI can be tested with plain entries.
 *
 * Unknown is not zero. A nutrient that no logged food carried is skipped, not
 * averaged as 0, and the report keeps the coverage count beside the value.
 */
import { addDays } from './date';
import {
  EXTRA_MICRO_KEYS,
  EXTRA_MICRO_META,
  autoTargets,
  normalizeMicroTarget,
  type ExtraMicroKey,
  type MicroTargets,
  type Profile,
  type Targets,
} from './nutrition';
import type { Entry } from './store';

export type NutrientKey =
  | 'kcal'
  | 'protein'
  | 'carbs'
  | 'fat'
  | 'fiber'
  | 'sugar'
  | 'satFat'
  | 'sodium'
  | ExtraMicroKey;

export interface ReferenceIntake {
  value: number;
  unit: string;
  direction: 'goal' | 'limit';
  /** True when a custom daily target replaced the age/sex reference. */
  custom?: boolean;
}

export interface NutrientRow {
  key: NutrientKey;
  label: string;
  unit: string;
  value?: number;
  reference?: number;
  percent?: number;
  days: number;
  tone: 'ok' | 'low' | 'high' | 'unknown';
  direction: 'goal' | 'limit';
  /** Present only when this extra micronutrient uses a custom target. */
  customTarget?: boolean;
}

export interface NutrientSource {
  name: string;
  label: string;
  amount: number;
  unit: string;
}

/** Energy basis for the micronutrient-density score: percent of target per 2,000 kcal. */
export const DENSITY_KCAL_BASIS = 2000;
/** A score needs at least this many logged days so one day cannot set it. */
export const DENSITY_MIN_LOGGED_DAYS = 3;
/** A score needs at least this many of the twenty extra nutrients with a value. */
export const DENSITY_MIN_NUTRIENTS = 3;

export interface NutrientDensityPart {
  key: ExtraMicroKey;
  label: string;
  /** Average daily amount over the days carrying this nutrient. */
  value: number;
  /** Custom target where set, otherwise the age/sex reference. */
  reference: number;
  /** Percent of the daily target per 2,000 kcal, capped at 100. */
  percent: number;
}

export interface NutrientDensity {
  /** True only when the day and nutrient gates both pass and energy is known. */
  available: boolean;
  /** Rounded mean of the capped per-nutrient percentages (0–100). */
  score?: number;
  /** Extra nutrients that carry a value and a positive target. */
  nutrients: number;
  nutrientsTotal: number;
  loggedDays: number;
  minLoggedDays: number;
  minNutrients: number;
  /** Average daily energy over logged days, used for the 2,000 kcal scaling. */
  avgKcal?: number;
  parts: NutrientDensityPart[];
}

export interface NutrientReport {
  days: 7 | 30;
  loggedDays: number;
  rows: NutrientRow[];
  topSources: NutrientSource[];
  entries: number;
  entriesWithMicros: number;
  /** Transparent micronutrient-density score with its coverage gate. */
  density: NutrientDensity;
}

export type NutrientTrendDays = 30 | 90;

export interface NutrientTrendPoint {
  date: string;
  /** Daily total, or undefined when no logged food carried this nutrient. */
  value?: number;
  /** True when at least one food entry exists on this date. */
  logged: boolean;
}

export interface NutrientTrend {
  key: NutrientKey;
  label: string;
  unit: string;
  days: NutrientTrendDays;
  points: NutrientTrendPoint[];
  /** Average over days carrying this nutrient, never over missing days. */
  value?: number;
  reference?: number;
  percent?: number;
  tone: NutrientRow['tone'];
  direction: 'goal' | 'limit';
  customTarget?: boolean;
  loggedDays: number;
  daysWithValue: number;
  entries: number;
  entriesWithValue: number;
}

const BASE_KEYS = ['kcal', 'protein', 'carbs', 'fat', 'fiber', 'sugar', 'satFat', 'sodium'] as const;
type BaseKey = (typeof BASE_KEYS)[number];

const BASE_FIELD: Record<BaseKey, 'kcal' | 'p' | 'c' | 'f' | 'fiber' | 'sugar' | 'satFat' | 'sodium'> = {
  kcal: 'kcal',
  protein: 'p',
  carbs: 'c',
  fat: 'f',
  fiber: 'fiber',
  sugar: 'sugar',
  satFat: 'satFat',
  sodium: 'sodium',
};

const BASE_META: Record<BaseKey, { label: string; unit: string }> = {
  kcal: { label: 'Energy', unit: 'kcal' },
  protein: { label: 'Protein', unit: 'g' },
  carbs: { label: 'Carbs', unit: 'g' },
  fat: { label: 'Fat', unit: 'g' },
  fiber: { label: 'Fibre', unit: 'g' },
  sugar: { label: 'Sugars', unit: 'g' },
  satFat: { label: 'Saturated fat', unit: 'g' },
  sodium: { label: 'Sodium', unit: 'mg' },
};

const ROWS: NutrientKey[] = [...BASE_KEYS, ...EXTRA_MICRO_KEYS];
export const NUTRIENT_KEYS: readonly NutrientKey[] = ROWS;
const BASE_KEY_SET: ReadonlySet<string> = new Set(BASE_KEYS);
const EXTRA_KEY_SET: ReadonlySet<string> = new Set(EXTRA_MICRO_KEYS);

function metaFor(key: NutrientKey): { label: string; unit: string } {
  if (BASE_KEY_SET.has(key)) {
    return BASE_META[key as BaseKey];
  }
  return EXTRA_MICRO_META[key as ExtraMicroKey];
}

export function nutrientMeta(key: NutrientKey): { label: string; unit: string } {
  return metaFor(key);
}

function clampReference(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

/**
 * US reference daily values for a healthy person, adjusted only by age and sex.
 * A teen profile gets the teen iron/calcium/zinc values; everyone else uses the
 * adult values. Custom targets replace the reference for their own key only.
 * These are not personal medical advice.
 */
export function referenceIntakes(
  profile: Profile,
  microTargets: MicroTargets = {}
): Record<string, ReferenceIntake> {
  const female = profile.sex === 'female';
  const teen = profile.age < 19;
  const auto = autoTargets(profile);
  const calcium = teen
    ? 1300
    : (female && profile.age >= 51) || (!female && profile.age >= 71)
      ? 1200
      : 1000;
  const iron = teen ? (female ? 15 : 11) : female && profile.age <= 50 ? 18 : 8;
  const magnesium = teen ? (female ? 360 : 410) : female ? 310 : profile.age >= 31 ? 420 : 400;
  const zinc = teen ? (female ? 9 : 11) : female ? 8 : 11;
  const older = profile.age >= 51;
  // Adult US RDA/AI values. Teen profiles keep the adult value for the newer
  // nutrients; age and sex adjust manganese, vitamin K and B6.

  const reference: Record<string, ReferenceIntake> = {
    kcal: { value: auto.kcal, unit: 'kcal', direction: 'goal' },
    // The report replaces this with the user's own protein target.
    protein: { value: Math.max(1, Math.round(profile.weightKg * 0.8)), unit: 'g', direction: 'goal' },
    carbs: { value: auto.carbs, unit: 'g', direction: 'goal' },
    fat: { value: auto.fat, unit: 'g', direction: 'goal' },
    fiber: { value: Math.max(1, Math.round((auto.kcal / 1000) * 14)), unit: 'g', direction: 'goal' },
    // Total sugars have no public daily reference. The common 50 g figure is
    // for added/free sugars, which this app does not track separately.
    sugar: { value: 0, unit: 'g', direction: 'limit' },
    satFat: { value: 20, unit: 'g', direction: 'limit' },
    sodium: { value: 2300, unit: 'mg', direction: 'limit' },
    calcium: { value: calcium, unit: 'mg', direction: 'goal' },
    iron: { value: iron, unit: 'mg', direction: 'goal' },
    potassium: { value: female ? 2600 : 3400, unit: 'mg', direction: 'goal' },
    magnesium: { value: magnesium, unit: 'mg', direction: 'goal' },
    zinc: { value: zinc, unit: 'mg', direction: 'goal' },
    phosphorus: { value: 700, unit: 'mg', direction: 'goal' },
    copper: { value: 0.9, unit: 'mg', direction: 'goal' },
    manganese: { value: female ? 1.8 : 2.3, unit: 'mg', direction: 'goal' },
    selenium: { value: 55, unit: 'µg', direction: 'goal' },
    vitaminA: { value: female ? 700 : 900, unit: 'µg', direction: 'goal' },
    vitaminC: { value: teen ? (female ? 65 : 75) : female ? 75 : 90, unit: 'mg', direction: 'goal' },
    // 15 µg is the adult reference through age 70; older adults need 20 µg.
    vitaminD: { value: profile.age >= 71 ? 20 : 15, unit: 'µg', direction: 'goal' },
    vitaminE: { value: 15, unit: 'mg', direction: 'goal' },
    vitaminK: { value: female ? 90 : 120, unit: 'µg', direction: 'goal' },
    thiamin: { value: female ? 1.1 : 1.2, unit: 'mg', direction: 'goal' },
    riboflavin: { value: female ? 1.1 : 1.3, unit: 'mg', direction: 'goal' },
    niacin: { value: female ? 14 : 16, unit: 'mg', direction: 'goal' },
    vitaminB6: { value: older ? (female ? 1.5 : 1.7) : 1.3, unit: 'mg', direction: 'goal' },
    vitaminB12: { value: 2.4, unit: 'µg', direction: 'goal' },
    folate: { value: 400, unit: 'µg', direction: 'goal' },
    pantothenicAcid: { value: 5, unit: 'mg', direction: 'goal' },
    biotin: { value: 30, unit: 'µg', direction: 'goal' },
    choline: { value: female ? 425 : 550, unit: 'mg', direction: 'goal' },
    iodine: { value: 150, unit: 'µg', direction: 'goal' },
    // Adult AI; about the chloride in 5.8 g of salt. It is an essential
    // nutrient, not an upper limit, so it follows the goal tone.
    chloride: { value: 2300, unit: 'mg', direction: 'goal' },
  };

  for (const key of EXTRA_MICRO_KEYS) {
    const target = normalizeMicroTarget(key, microTargets[key]);
    if (target === undefined) continue;
    const meta = EXTRA_MICRO_META[key];
    reference[key] = {
      value: target,
      unit: meta.unit,
      direction: 'goal',
      custom: true,
    };
  }

  return reference;
}

function targetReferences(
  targets: Targets,
  profile: Profile,
  microTargets?: MicroTargets
): Record<string, ReferenceIntake> {
  const reference = referenceIntakes(profile, microTargets);
  reference.kcal = { value: targets.kcal, unit: 'kcal', direction: 'goal' };
  reference.protein = { value: targets.protein, unit: 'g', direction: 'goal' };
  reference.carbs = { value: targets.carbs, unit: 'g', direction: 'goal' };
  reference.fat = { value: targets.fat, unit: 'g', direction: 'goal' };
  reference.fiber = { value: targets.fiber, unit: 'g', direction: 'goal' };
  return reference;
}

function toneFor(percent: number | undefined, direction: 'goal' | 'limit'): NutrientRow['tone'] {
  if (percent === undefined) return 'unknown';
  // A limit has no low side: a little sodium is not a warning.
  if (direction === 'limit') return percent > 100 ? 'high' : 'ok';
  if (percent < 70) return 'low';
  if (percent > 120) return 'high';
  return 'ok';
}

function amountFor(entry: Entry, key: NutrientKey): number | undefined {
  if (BASE_KEY_SET.has(key)) {
    const value = entry[BASE_FIELD[key as BaseKey]];
    return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
  }
  const value = entry.micros?.[key as ExtraMicroKey];
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/**
 * Micronutrient-density score from report rows. Pure and separate from the UI so
 * the formula can be tested directly.
 *
 * For each of the twenty extra vitamins and minerals that has a value and a daily
 * target (custom or reference), percent = min(100, average / target /
 * (average energy / 2,000 kcal) * 100). The score is the rounded mean of those
 * capped percentages. Missing nutrients are excluded, never counted as zero;
 * an explicit zero is a real value. Sodium, sugars and saturated fat are upper
 * limits and are not part of the score. Thin data returns available: false.
 */
export function buildNutrientDensity(rows: NutrientRow[], loggedDays: number): NutrientDensity {
  const byKey = new Map(rows.map((row) => [row.key, row]));
  const energy = byKey.get('kcal')?.value;
  const avgKcal =
    typeof energy === 'number' && Number.isFinite(energy) && energy > 0 ? energy : undefined;
  const withData: Array<NutrientRow & { value: number; reference: number }> = [];
  for (const key of EXTRA_MICRO_KEYS) {
    const row = byKey.get(key);
    if (
      !row ||
      row.direction !== 'goal' ||
      typeof row.value !== 'number' ||
      !Number.isFinite(row.value) ||
      typeof row.reference !== 'number' ||
      !Number.isFinite(row.reference) ||
      row.reference <= 0
    ) {
      continue;
    }
    withData.push({ ...row, value: row.value, reference: row.reference });
  }

  const parts: NutrientDensityPart[] = [];
  if (avgKcal !== undefined) {
    for (const row of withData) {
      const raw = ((row.value / row.reference) / (avgKcal / DENSITY_KCAL_BASIS)) * 100;
      const percent = Math.min(100, Math.max(0, Math.round(raw * 10) / 10));
      parts.push({
        key: row.key as ExtraMicroKey,
        label: row.label,
        value: row.value,
        reference: row.reference,
        percent,
      });
    }
  }

  const days = Number.isFinite(loggedDays) && loggedDays > 0 ? loggedDays : 0;
  const base = {
    nutrients: withData.length,
    nutrientsTotal: EXTRA_MICRO_KEYS.length,
    loggedDays: days,
    minLoggedDays: DENSITY_MIN_LOGGED_DAYS,
    minNutrients: DENSITY_MIN_NUTRIENTS,
    ...(avgKcal !== undefined ? { avgKcal } : {}),
    parts,
  };
  if (
    avgKcal === undefined ||
    withData.length < DENSITY_MIN_NUTRIENTS ||
    days < DENSITY_MIN_LOGGED_DAYS
  ) {
    return { available: false, ...base };
  }
  const mean = parts.reduce((sum, part) => sum + part.percent, 0) / parts.length;
  return { available: true, score: Math.round(mean), ...base };
}

export function buildNutrientReport(
  entries: Entry[],
  options: {
    days: 7 | 30;
    today: string;
    targets: Targets;
    profile: Profile;
    microTargets?: MicroTargets;
  }
): NutrientReport {
  const { days, today, targets, profile, microTargets } = options;
  const start = addDays(today, -(days - 1));
  const reference = targetReferences(targets, profile, microTargets);

  const daysWithValue = new Map<NutrientKey, Set<string>>();
  const totals = new Map<NutrientKey, number>();
  const logged = new Set<string>();
  const sources = new Map<
    string,
    { name: string; label: string; amount: number; unit: string; score: number }
  >();
  let entryCount = 0;
  let entriesWithMicros = 0;

  // One pass over the window: daily coverage, totals and top sources all use
  // the same values. This keeps a 30-day report cheap even on a large diary.
  for (const entry of entries) {
    if (entry.date < start || entry.date > today) continue;
    entryCount++;
    logged.add(entry.date);
    const name = entry.name.trim();
    let hasExtra = false;
    for (const key of ROWS) {
      const amount = amountFor(entry, key);
      if (amount === undefined) continue;
      totals.set(key, (totals.get(key) ?? 0) + amount);
      const set = daysWithValue.get(key);
      if (set) set.add(entry.date);
      else daysWithValue.set(key, new Set([entry.date]));

      if (!EXTRA_KEY_SET.has(key)) continue;
      hasExtra = true;
      const ref = clampReference(reference[key]?.value ?? 0);
      if (!name || amount <= 0 || ref <= 0) continue;
      const id = `${name.toLowerCase()}\u0000${key}`;
      const current = sources.get(id);
      const meta = metaFor(key);
      if (current) {
        current.amount += amount;
        current.score += (amount / ref) * 100;
      } else {
        sources.set(id, {
          name,
          label: meta.label,
          amount,
          unit: meta.unit,
          score: (amount / ref) * 100,
        });
      }
    }
    if (hasExtra) entriesWithMicros++;
  }

  const rows: NutrientRow[] = ROWS.map((key) => {
    const meta = metaFor(key);
    const count = daysWithValue.get(key)?.size ?? 0;
    const value = count > 0 ? (totals.get(key) ?? 0) / count : undefined;
    const ref = clampReference(reference[key]?.value ?? 0);
    const direction = reference[key]?.direction ?? 'goal';
    const percent =
      value !== undefined && ref > 0 ? Math.round((value / ref) * 1000) / 10 : undefined;
    return {
      key,
      label: meta.label,
      unit: meta.unit,
      ...(value !== undefined ? { value } : {}),
      ...(ref > 0 ? { reference: ref } : {}),
      ...(percent !== undefined ? { percent } : {}),
      days: count,
      tone: toneFor(percent, direction),
      direction,
      ...(reference[key]?.custom ? { customTarget: true } : {}),
    };
  });

  // Rank each food's share of a target day, so a small but dense source
  // (an egg's B12) can outrank a large but thin one. One row per food+nutrient.
  const topSources = [...sources.values()]
    .sort((a, b) => b.score - a.score || b.amount - a.amount || a.name.localeCompare(b.name))
    .slice(0, 6)
    .map(({ name, label, amount, unit }) => ({
      name,
      label,
      amount: Math.round(amount * 100) / 100,
      unit,
    }));

  return {
    days,
    loggedDays: logged.size,
    rows,
    topSources,
    entries: entryCount,
    entriesWithMicros,
    density: buildNutrientDensity(rows, logged.size),
  };
}

/**
 * One nutrient over 30 or 90 days. Daily totals are kept on their real dates,
 * gaps stay gaps, and the average uses only days carrying a value.
 */
export function buildNutrientTrend(
  entries: Entry[],
  key: NutrientKey,
  options: {
    days: NutrientTrendDays;
    today: string;
    targets: Targets;
    profile: Profile;
    microTargets?: MicroTargets;
  }
): NutrientTrend {
  const { days, today, targets, profile, microTargets } = options;
  const start = addDays(today, -(days - 1));
  const reference = targetReferences(targets, profile, microTargets);
  const meta = metaFor(key);
  const totalsByDate = new Map<string, number>();
  const logged = new Set<string>();
  let entryCount = 0;
  let entriesWithValue = 0;

  for (const entry of entries) {
    if (entry.date < start || entry.date > today) continue;
    entryCount++;
    logged.add(entry.date);
    const amount = amountFor(entry, key);
    if (amount === undefined) continue;
    entriesWithValue++;
    totalsByDate.set(entry.date, (totalsByDate.get(entry.date) ?? 0) + amount);
  }

  const points: NutrientTrendPoint[] = [];
  for (let index = 0; index < days; index++) {
    const date = addDays(start, index);
    const value = totalsByDate.get(date);
    points.push({
      date,
      ...(value !== undefined ? { value } : {}),
      logged: logged.has(date),
    });
  }

  const daysWithValue = totalsByDate.size;
  const value =
    daysWithValue > 0
      ? [...totalsByDate.values()].reduce((sum, amount) => sum + amount, 0) / daysWithValue
      : undefined;
  const ref = clampReference(reference[key]?.value ?? 0);
  const direction = reference[key]?.direction ?? 'goal';
  const percent =
    value !== undefined && ref > 0 ? Math.round((value / ref) * 1000) / 10 : undefined;

  return {
    key,
    label: meta.label,
    unit: meta.unit,
    days,
    points,
    ...(value !== undefined ? { value } : {}),
    ...(ref > 0 ? { reference: ref } : {}),
    ...(percent !== undefined ? { percent } : {}),
    tone: toneFor(percent, direction),
    direction,
    ...(reference[key]?.custom ? { customTarget: true } : {}),
    loggedDays: logged.size,
    daysWithValue,
    entries: entryCount,
    entriesWithValue,
  };
}
