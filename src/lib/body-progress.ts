import { addDays, isDateKey } from './date';

export type BodyMetric = 'weight' | 'bodyFat' | 'waist' | 'hips' | 'chest' | 'arm' | 'thigh';

export interface BodyReadings {
  weights: Array<{ date: string; kg: number }>;
  vitals: Array<{ date: string; bodyFat?: number }>;
  measurements: Array<{
    date: string;
    waist?: number;
    hips?: number;
    chest?: number;
    arm?: number;
    thigh?: number;
  }>;
}

export interface BodyChange {
  /** Readings for the metric inside the window, at or before today. */
  readings: number;
  /** Latest reading at or before today, anywhere in history. */
  latest: number | null;
  latestDate: string | null;
  /** Earliest reading inside the window. */
  baseline: number | null;
  baselineDate: string | null;
  /** Latest minus baseline, only when two or more readings sit in the window. */
  change: number | null;
  windowDays: number;
}

function sortedReadings(
  metric: BodyMetric,
  source: BodyReadings,
  today: string
): Array<{ date: string; value: number }> {
  const raw: Array<{ date: string; value: number | undefined }> =
    metric === 'weight'
      ? source.weights.map((log) => ({ date: log.date, value: log.kg }))
      : metric === 'bodyFat'
        ? source.vitals.map((log) => ({ date: log.date, value: log.bodyFat }))
        : source.measurements.map((log) => ({ date: log.date, value: log[metric] }));
  const byDate = new Map<string, number>();
  for (const row of raw) {
    if (!row.date || !isDateKey(row.date) || row.date > today) continue;
    if (typeof row.value !== 'number' || !Number.isFinite(row.value)) continue;
    byDate.set(row.date, row.value);
  }
  return [...byDate.entries()]
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .map(([date, value]) => ({ date, value }));
}

/**
 * Latest value and 30-day change for one body metric. The window is today plus
 * the previous `windowDays - 1` days. The change runs from the earliest reading
 * inside that window to the latest reading; one reading in the window has no
 * change, and no reading in the window has no change either.
 */
export function bodyChange(
  metric: BodyMetric,
  source: BodyReadings,
  today: string,
  windowDays = 30
): BodyChange {
  const span = Number.isFinite(windowDays) ? Math.max(1, Math.round(windowDays)) : 30;
  const empty: BodyChange = {
    readings: 0,
    latest: null,
    latestDate: null,
    baseline: null,
    baselineDate: null,
    change: null,
    windowDays: span,
  };
  if (!isDateKey(today)) return empty;
  const all = sortedReadings(metric, source, today);
  if (!all.length) return empty;
  const latestReading = all[all.length - 1];
  const windowStart = addDays(today, -(span - 1));
  const inWindow = all.filter((reading) => reading.date >= windowStart && reading.date <= today);
  const baseline = inWindow[0] ?? null;
  return {
    readings: inWindow.length,
    latest: latestReading.value,
    latestDate: latestReading.date,
    baseline: baseline?.value ?? null,
    baselineDate: baseline?.date ?? null,
    change:
      inWindow.length >= 2 && baseline
        ? latestReading.value - baseline.value
        : null,
    windowDays: span,
  };
}

export interface GoalProgress {
  /** Percent of the way from the start weight to the goal, 0–100. */
  percent: number;
  /** Kilograms still to go; 0 once the goal is reached or passed. */
  remainingKg: number;
  /** True when the current weight is at or past the goal in the goal's direction. */
  reached: boolean;
  direction: 'lose' | 'gain' | 'maintain';
}

/**
 * Progress from a start weight (the earliest weigh-in on record) to a goal
 * weight. Moving away from the goal clamps the percent at 0; reaching or
 * passing the goal gives 100% and nothing remaining. Invalid numbers give null.
 */
export function goalProgress(
  startKg: number,
  currentKg: number,
  goalKg: number
): GoalProgress | null {
  const valid = (value: number): boolean =>
    typeof value === 'number' && Number.isFinite(value) && value > 0;
  if (!valid(startKg) || !valid(currentKg) || !valid(goalKg)) return null;

  const direction: GoalProgress['direction'] =
    goalKg < startKg ? 'lose' : goalKg > startKg ? 'gain' : 'maintain';
  const remainingToGoal = Math.abs(goalKg - currentKg);

  if (direction === 'maintain') {
    const reached = remainingToGoal < 0.05;
    return { percent: reached ? 100 : 0, remainingKg: reached ? 0 : remainingToGoal, reached, direction };
  }

  const total = Math.abs(goalKg - startKg);
  const moved = direction === 'lose' ? startKg - currentKg : currentKg - startKg;
  const reached = direction === 'lose' ? currentKg <= goalKg : currentKg >= goalKg;
  if (reached) return { percent: 100, remainingKg: 0, reached: true, direction };
  const percent = total > 0 ? Math.max(0, Math.min(100, Math.round((moved / total) * 100))) : 0;
  return { percent, remainingKg: remainingToGoal, reached: false, direction };
}
