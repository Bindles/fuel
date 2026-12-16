/**
 * Adaptive target suggestion: compare the current target with the maintenance
 * energy observed from the diary, and suggest a target for the profile goal.
 * Pure maths only. Nothing is saved until the user applies the suggestion.
 */
import {
  goalRateDelta,
  intakeFloor,
  targetsForKcal,
  type Profile,
  type Targets,
} from './nutrition';

/** Same upper calorie bound as the custom-goal form. */
export const ADAPTIVE_MAX_KCAL = 6000;

/** A smaller difference is noise, not a reason to change targets. */
export const ADAPTIVE_THRESHOLD_KCAL = 150;

/** The observed-maintenance estimate is already bounded to this range. */
const MAINTENANCE_MIN_KCAL = 1000;
const MAINTENANCE_MAX_KCAL = 6000;

export interface AdaptiveTargetSuggestion {
  /** Complete target the user can apply as manual targets. */
  suggested: Targets;
  /** Observed maintenance estimate used for the suggestion. */
  maintenance: number;
  /** Calorie target before applying the suggestion. */
  currentKcal: number;
  /** Goal-rate offset in kcal/day: negative for loss, positive for gain. */
  goalDelta: number;
  /** Suggested calories minus current calories. */
  deltaKcal: number;
  /** True when the intake floor raised the suggested calories. */
  floored: boolean;
  /** True when the custom-target ceiling capped the suggested calories. */
  capped: boolean;
  /** Plain sentence with the numbers behind the suggestion. */
  reason: string;
}

/** Whole-number formatting for calorie text in the reason. */
function kcalText(value: number): string {
  return Math.round(value).toLocaleString('en-US');
}

/**
 * Suggest a complete target from what the diary actually shows. Returns null
 * without a plausible maintenance estimate, or when the current calories are
 * already within the suggestion threshold. Never changes state.
 */
export function suggestAdaptiveTarget(
  profile: Profile,
  current: Targets,
  maintenance: number | null
): AdaptiveTargetSuggestion | null {
  if (
    maintenance === null ||
    !Number.isFinite(maintenance) ||
    maintenance < MAINTENANCE_MIN_KCAL ||
    maintenance > MAINTENANCE_MAX_KCAL
  ) {
    return null;
  }
  if (!Number.isFinite(current.kcal) || current.kcal <= 0) return null;

  const floor = intakeFloor(profile);
  const goalDelta = goalRateDelta(profile);
  const rawKcal = maintenance + goalDelta;
  const floored = rawKcal < floor;
  const capped = rawKcal > ADAPTIVE_MAX_KCAL;
  const suggested = targetsForKcal(profile, rawKcal, ADAPTIVE_MAX_KCAL);
  const deltaKcal = suggested.kcal - current.kcal;
  if (Math.abs(deltaKcal) < ADAPTIVE_THRESHOLD_KCAL) return null;

  const rate = Number.isFinite(profile.rateKgPerWeek) ? Math.abs(profile.rateKgPerWeek) : 0;
  const goalPhrase =
    profile.goal === 'lose'
      ? `losing fat at ${rate.toFixed(2)} kg/week`
      : profile.goal === 'gain'
        ? `building muscle at ${rate.toFixed(2)} kg/week`
        : 'maintaining';
  const offset =
    profile.goal === 'maintain' || goalDelta === 0
      ? ''
      : ` (${kcalText(Math.abs(goalDelta))} kcal ${goalDelta < 0 ? 'below' : 'above'} maintenance)`;
  const boundNote = floored
    ? ` The ${kcalText(floor)} kcal intake floor limits this suggestion.`
    : capped
      ? ` The ${kcalText(ADAPTIVE_MAX_KCAL)} kcal upper bound limits this suggestion.`
      : '';
  const reason =
    `Observed maintenance is ${kcalText(maintenance)} kcal/day. ` +
    `For ${goalPhrase}, the suggested target is ${kcalText(suggested.kcal)} kcal${offset}. ` +
    `It is ${kcalText(Math.abs(deltaKcal))} kcal ${deltaKcal > 0 ? 'higher' : 'lower'} than your current ${kcalText(current.kcal)} kcal target.` +
    boundNote;

  return {
    suggested,
    maintenance,
    currentKcal: current.kcal,
    goalDelta,
    deltaKcal,
    floored,
    capped,
    reason,
  };
}
