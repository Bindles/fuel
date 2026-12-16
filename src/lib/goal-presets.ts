/**
 * Goal presets: a small set of honest starting points on top of the same
 * maintenance maths Fuel already uses. They are not medical advice and they do
 * not learn from the diary — the weekly review is the place to adjust.
 */
import { autoTargets, type Profile, type Targets } from './nutrition';
import { getState, setManualTargets } from './store';

export type GoalPresetId = 'maintain' | 'cut' | 'lean-bulk' | 'high-protein' | 'custom';

export interface GoalPreset {
  id: GoalPresetId;
  label: string;
  detail: string;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
  /** Preset calories minus the current target calories. */
  deltaKcal: number;
}

const MIN_KCAL = 1_200;
const MAX_KCAL = 6_000;

export const CUSTOM_LIMITS = {
  kcal: { min: MIN_KCAL, max: MAX_KCAL, label: 'Calories' },
  protein: { min: 0, max: 500, label: 'Protein' },
  carbs: { min: 0, max: 1_000, label: 'Carbs' },
  fat: { min: 0, max: 500, label: 'Fat' },
  fiber: { min: 0, max: 200, label: 'Fibre' },
} as const;

export type CustomTargetField = keyof typeof CUSTOM_LIMITS;

export type CustomTargetResult =
  | { ok: true; targets: Targets }
  | { ok: false; field: CustomTargetField; message: string };

/**
 * Check and round five hand-entered targets. The sheet and the tests use the
 * same function, so an invalid custom target cannot reach the diary.
 */
export function validateCustomTargets(input: Record<CustomTargetField, number>): CustomTargetResult {
  const targets: Targets = { kcal: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 };
  for (const field of Object.keys(CUSTOM_LIMITS) as CustomTargetField[]) {
    const limit = CUSTOM_LIMITS[field];
    const value = input[field];
    if (!Number.isFinite(value) || value < limit.min || value > limit.max) {
      return {
        ok: false,
        field,
        message: `${limit.label} must be between ${limit.min.toLocaleString('en-US')} and ${limit.max.toLocaleString('en-US')}`,
      };
    }
    targets[field] = Math.round(value);
  }
  return { ok: true, targets };
}

/** Round to the nearest 10 kcal, then hold the result inside the safe range. */
function roundKcal(value: number): number {
  const rounded = Math.round(value / 10) * 10;
  return Math.min(MAX_KCAL, Math.max(MIN_KCAL, rounded));
}

/**
 * Maintenance is the profile with its goal forced to maintain. Without this,
 * picking "Cut" while the profile already says "Lose fat" would stack a second
 * deficit on the first one.
 */
function maintenanceTargets(profile: Profile): Targets {
  return autoTargets({ ...profile, goal: 'maintain', rateKgPerWeek: 0 });
}

interface PresetNumbers {
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
}

/** Protein by body weight, fat at 25%, carbohydrate filling the rest. */
function numbersFor(kcal: number, weightKg: number, proteinPerKg: number): PresetNumbers {
  const energy = roundKcal(kcal);
  const safeWeight = Math.max(0, Number.isFinite(weightKg) ? weightKg : 0);
  let protein = Math.max(0, Math.round(safeWeight * proteinPerKg));
  let fat = Math.max(0, Math.round((energy * 0.25) / 9));
  let carbKcal = energy - protein * 4 - fat * 9;

  // At a very high body weight, 2+ g/kg protein can exceed the whole budget.
  // Keep the calories honest and let carbohydrate stay at zero rather than
  // showing a negative macro.
  if (carbKcal < 0) {
    protein = Math.max(0, Math.floor((energy - fat * 9) / 4));
    carbKcal = energy - protein * 4 - fat * 9;
  }

  return {
    kcal: energy,
    protein,
    carbs: Math.max(0, Math.round(carbKcal / 4)),
    fat,
    fiber: Math.max(0, Math.round((energy / 1000) * 14)),
  };
}

function preset(
  id: GoalPresetId,
  label: string,
  detail: string,
  numbers: PresetNumbers,
  currentKcal: number
): GoalPreset {
  return {
    id,
    label,
    detail,
    ...numbers,
    deltaKcal: numbers.kcal - Math.round(currentKcal),
  };
}

/**
 * The four useful starting points plus the custom placeholder. `currentKcal`
 * only labels the difference; it never changes the calculated targets.
 */
export function goalPresets(profile: Profile, currentKcal?: number): GoalPreset[] {
  const base = maintenanceTargets(profile);
  const current = Number.isFinite(currentKcal) ? Math.round(currentKcal as number) : roundKcal(base.kcal);

  const maintain = numbersFor(base.kcal, profile.weightKg, 1.8);
  // Use the rounded maintenance value, so +10% and −15% match the number the
  // user sees on the Maintain row instead of drifting by a few calories.
  const cutRaw = maintain.kcal * 0.85;
  // Fuel floors men at 1,500 kcal and women at 1,200 kcal. A preset must not
  // undercut the app's own safety rule just because the profile is small.
  const cutFloor = profile.sex === 'male' ? 1_500 : MIN_KCAL;
  const cut = numbersFor(Math.max(cutFloor, cutRaw), profile.weightKg, 2.0);
  const cutDetail =
    cutRaw < cutFloor
      ? `−15% calories · floored at ${cutFloor} kcal · protein 2.0 g/kg`
      : '−15% calories · protein 2.0 g/kg';
  const bulk = numbersFor(maintain.kcal * 1.1, profile.weightKg, 1.9);
  const highProtein = numbersFor(maintain.kcal, profile.weightKg, 2.2);

  return [
    preset('maintain', 'Maintain', 'Balanced macros at maintenance', maintain, current),
    preset('cut', 'Cut', cutDetail, cut, current),
    preset('lean-bulk', 'Lean bulk', '+10% calories · protein 1.9 g/kg', bulk, current),
    preset(
      'high-protein',
      'High protein',
      'Maintenance calories · protein 2.2 g/kg',
      highProtein,
      current
    ),
    preset('custom', 'Custom targets', 'Set your own calories and protein', maintain, current),
  ];
}

/** Save a preset as manual targets. Custom is handled by the sheet. */
export function applyGoalPreset(id: GoalPresetId, profile?: Profile): void {
  if (id === 'custom') return;
  const source = profile ?? getState().settings.profile;
  const chosen = goalPresets(source).find((item) => item.id === id);
  if (!chosen) return;
  setManualTargets({
    kcal: chosen.kcal,
    protein: chosen.protein,
    carbs: chosen.carbs,
    fat: chosen.fat,
    fiber: chosen.fiber,
  });
}

/** Whether a saved target is close enough to call this preset current. */
export function matchesCurrentTargets(preset: GoalPreset, current: Targets): boolean {
  return (
    Math.abs(preset.kcal - current.kcal) <= 5 &&
    Math.abs(preset.protein - current.protein) <= 1 &&
    Math.abs(preset.carbs - current.carbs) <= 2 &&
    Math.abs(preset.fat - current.fat) <= 1 &&
    Math.abs(preset.fiber - current.fiber) <= 1
  );
}
