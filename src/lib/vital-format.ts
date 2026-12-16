import { ZERO_ALLOWED, type VitalKey } from './store';

export interface VitalGroup {
  id: 'body' | 'heart' | 'blood' | 'sleep';
  label: string;
  keys: readonly VitalKey[];
}

/** Sheet order and headings; every vital key appears exactly once. */
export const VITAL_GROUPS = [
  { id: 'body', label: 'Body', keys: ['bodyFat'] },
  {
    id: 'heart',
    label: 'Heart & blood pressure',
    keys: ['restingHr', 'systolic', 'diastolic'],
  },
  { id: 'blood', label: 'Blood markers', keys: ['glucose', 'ketones'] },
  { id: 'sleep', label: 'Sleep', keys: ['sleepHours'] },
] as const satisfies readonly VitalGroup[];

const VITAL_LABEL: Record<VitalKey, string> = {
  bodyFat: 'Body fat',
  restingHr: 'Resting heart rate',
  systolic: 'Systolic',
  diastolic: 'Diastolic',
  sleepHours: 'Sleep',
  glucose: 'Glucose',
  ketones: 'Ketones',
};

const VITAL_UNIT: Record<VitalKey, string> = {
  bodyFat: '%',
  restingHr: 'bpm',
  systolic: 'mmHg',
  diastolic: 'mmHg',
  sleepHours: 'h',
  glucose: 'mg/dL',
  ketones: 'mmol/L',
};

const ONE_DECIMAL: ReadonlySet<VitalKey> = new Set(['bodyFat', 'sleepHours', 'ketones']);

/** A blank, negative or non-finite value means "not logged". Ketones may be zero. */
export function hasVital(value: unknown, allowZero = false): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    (value > 0 || (allowZero && value === 0))
  );
}

export function vitalLabel(key: VitalKey): string {
  return VITAL_LABEL[key];
}

export function vitalUnit(key: VitalKey): string {
  return VITAL_UNIT[key];
}

/** Format one stored value with its unit, ready for a summary line. */
export function formatVital(key: VitalKey, value: number): string {
  const amount = ONE_DECIMAL.has(key) ? value.toFixed(1) : String(Math.round(value));
  return `${amount} ${VITAL_UNIT[key]}`;
}

/**
 * Read one form field. A blank field keeps the saved value; a blank with no
 * saved value stays absent. Ketones accept 0.0 as a real reading; the other
 * vitals need a positive number. Invalid text also keeps the saved value.
 */
export function parseVitalInput(
  key: VitalKey,
  raw: unknown,
  saved?: number
): number | undefined {
  const text = raw === null || raw === undefined ? '' : String(raw).trim();
  if (text !== '') {
    const value = Number(text);
    if (Number.isFinite(value) && (value > 0 || (value === 0 && ZERO_ALLOWED.has(key)))) {
      return value;
    }
  }
  return hasVital(saved, ZERO_ALLOWED.has(key)) ? saved : undefined;
}
