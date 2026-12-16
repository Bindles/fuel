/**
 * Import weight and vitals from a local health CSV file. Pure text in,
 * validated rows and a merge plan out: no DOM, no network, no wearable.
 *
 * Existing values win. An imported weight is skipped when that date already
 * has a weigh-in, and an imported vital fills only a field that is empty on
 * that date. The plan reports every skipped value so the sheet can show it.
 */
import { parseCsvRecords } from './csv';
import { todayKey } from './date';
import {
  VITAL_RANGES,
  ZERO_ALLOWED,
  type VitalKey,
  type VitalLog,
} from './store';

export const MAX_HEALTH_FILE_BYTES = 2 * 1024 * 1024;
export const MAX_HEALTH_ROWS = 2000;
export const HEALTH_WEIGHT_MIN_KG = 20;
export const HEALTH_WEIGHT_MAX_KG = 500;

export type HealthImportErrorCode =
  | 'empty'
  | 'too-large'
  | 'no-date-column'
  | 'no-metric-columns'
  | 'no-rows'
  | 'too-many-rows';

export class HealthImportError extends Error {
  code: HealthImportErrorCode;

  constructor(code: HealthImportErrorCode, message?: string) {
    const fallback =
      code === 'empty'
        ? 'That file is empty.'
        : code === 'too-large'
          ? 'That file is larger than 2 MB. Split it into smaller files and try again.'
          : code === 'no-date-column'
            ? 'The CSV needs a date column (date or day).'
            : code === 'no-metric-columns'
              ? 'The CSV needs at least one weight or vital column, such as weight_kg, resting_hr or sleep_hours.'
              : code === 'no-rows'
                ? 'No health rows were found in that file.'
                : `That file has more than ${MAX_HEALTH_ROWS} rows. Split it into smaller files and try again.`;
    super(message ?? fallback);
    this.name = 'HealthImportError';
    this.code = code;
  }
}

export type VitalValues = Partial<Record<VitalKey, number>>;

export interface ImportedHealthRow {
  /** Physical source line (1-based) after the header. */
  line: number;
  date: string;
  weightKg?: number;
  vitals?: VitalValues;
}

export interface HealthRejection {
  line: number;
  date?: string;
  reason: string;
}

export interface ParsedHealthCsv {
  rows: ImportedHealthRow[];
  rejected: HealthRejection[];
}

export interface HealthExisting {
  weights: ReadonlyArray<{ date: string; kg: number }>;
  vitals: ReadonlyArray<VitalLog>;
}

export interface HealthApplyRow {
  date: string;
  weightKg?: number;
  vitals?: VitalValues;
}

export interface HealthKeptValues {
  date: string;
  fields: string[];
}

export interface HealthImportPlan {
  /** Dates with at least one new value, sorted oldest first. */
  apply: HealthApplyRow[];
  addedWeights: number;
  addedVitals: number;
  skippedWeights: number;
  skippedVitals: number;
  /** Existing values kept on each date. */
  keptExisting: HealthKeptValues[];
  /** Values repeated for the same date within this file. */
  duplicateValues: number;
  rejected: HealthRejection[];
  /** Valid rows in the file. */
  rows: number;
  /** All data rows in the file: valid plus rejected. */
  total: number;
}

/* --------------------------------------------------------------- columns -- */

type MetricField =
  | 'weightKg'
  | 'weightLb'
  | 'bodyFat'
  | 'restingHr'
  | 'systolic'
  | 'diastolic'
  | 'sleepHours'
  | 'glucose'
  | 'ketones';

type HealthField = 'date' | MetricField;

const METRIC_FIELDS: readonly MetricField[] = [
  'weightKg',
  'weightLb',
  'bodyFat',
  'restingHr',
  'systolic',
  'diastolic',
  'sleepHours',
  'glucose',
  'ketones',
];

const FIELD_ALIASES: Record<HealthField, readonly string[]> = {
  date: ['date', 'day', 'local date', 'date key', 'recorded at'],
  weightKg: [
    'weight kg',
    'weight',
    'body weight kg',
    'body weight',
    'weight in kg',
    'weight kilograms',
  ],
  weightLb: [
    'weight lb',
    'weight lbs',
    'weight pound',
    'weight pounds',
    'body weight lb',
    'body weight lbs',
    'weight in lb',
    'weight in lbs',
  ],
  bodyFat: [
    'body fat',
    'body fat pct',
    'body fat percent',
    'body fat percentage',
    'bodyfat',
    'body fat in pct',
  ],
  restingHr: [
    'resting hr',
    'resting heart rate',
    'resting pulse',
    'rhr',
    'resting hr bpm',
    'resting heart rate bpm',
  ],
  systolic: ['systolic', 'systolic bp', 'bp systolic', 'blood pressure systolic', 'systolic mmhg'],
  diastolic: [
    'diastolic',
    'diastolic bp',
    'bp diastolic',
    'blood pressure diastolic',
    'diastolic mmhg',
  ],
  sleepHours: [
    'sleep hours',
    'sleep hrs',
    'sleep h',
    'sleep duration',
    'sleep duration hours',
    'sleep',
  ],
  glucose: ['glucose', 'glucose mg dl', 'blood glucose', 'blood glucose mg dl'],
  ketones: ['ketones', 'ketones mmol l', 'blood ketones', 'blood ketones mmol l'],
};

const FIELD_LABELS: Record<MetricField, string> = {
  weightKg: 'Weight',
  weightLb: 'Weight',
  bodyFat: 'Body fat',
  restingHr: 'Resting heart rate',
  systolic: 'Systolic',
  diastolic: 'Diastolic',
  sleepHours: 'Sleep hours',
  glucose: 'Glucose',
  ketones: 'Ketones',
};

const VITAL_FIELDS: ReadonlyArray<[MetricField, VitalKey]> = [
  ['bodyFat', 'bodyFat'],
  ['restingHr', 'restingHr'],
  ['systolic', 'systolic'],
  ['diastolic', 'diastolic'],
  ['sleepHours', 'sleepHours'],
  ['glucose', 'glucose'],
  ['ketones', 'ketones'],
];

const KEPT_LABEL: Record<VitalKey, string> = {
  bodyFat: 'body fat',
  restingHr: 'resting HR',
  systolic: 'blood pressure',
  diastolic: 'blood pressure',
  sleepHours: 'sleep',
  glucose: 'glucose',
  ketones: 'ketones',
};

const ALIAS_TO_FIELD = new Map<string, HealthField>();
for (const [field, aliases] of Object.entries(FIELD_ALIASES) as Array<
  [HealthField, readonly string[]]
>) {
  for (const alias of aliases) ALIAS_TO_FIELD.set(alias, field);
}

function normaliseHeader(value: string): string {
  return value
    .replace(/^\uFEFF/, '')
    .toLowerCase()
    .replace(/\((.*?)\)/g, ' $1 ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/* ---------------------------------------------------------------- values -- */

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  const rounded = Math.round(value * factor) / factor;
  return rounded === 0 ? 0 : rounded;
}

/** "72.4", "72.4 kg", "58 bpm", "98 mg/dL" and "-1" (which range checks reject). */
function parseNumber(raw: string): number | null {
  const value = raw
    .trim()
    .replace(/\s*(kg|kgs|lb|lbs|pounds?|%|bpm|mmhg|hours?|hrs?|h|mg\/dl|mmol\/l)\s*$/i, '')
    .trim();
  if (!/^-?\d+(\.\d+)?$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function normalizeDate(raw: string, today: string): { date?: string; reason?: string } {
  const value = raw.trim();
  if (!value) return { reason: 'Date is required' };
  const match = /^(\d{4})[-/](\d{2})[-/](\d{2})(?:[T\s].*)?$/.exec(value);
  if (!match) return { reason: 'Date is not in YYYY-MM-DD form' };
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    return { reason: 'Date is not a real calendar date' };
  }
  const key = `${match[1]}-${match[2]}-${match[3]}`;
  if (key > today) return { date: key, reason: 'Date is in the future' };
  return { date: key };
}

function mapHeader(header: string[]): Partial<Record<HealthField, number>> {
  const map: Partial<Record<HealthField, number>> = {};
  header.forEach((name, index) => {
    const field = ALIAS_TO_FIELD.get(normaliseHeader(name));
    if (field !== undefined && map[field] === undefined) map[field] = index;
  });
  return map;
}

/* --------------------------------------------------------------- parsing -- */

/**
 * Parse a health CSV. Throws HealthImportError when the file itself cannot be
 * read; bad individual rows are returned in `rejected` beside the valid rows.
 */
export function parseHealthCsv(
  text: string,
  options: { byteLength?: number; today?: string } = {}
): ParsedHealthCsv {
  const bytes = options.byteLength ?? new TextEncoder().encode(text).byteLength;
  if (bytes > MAX_HEALTH_FILE_BYTES) {
    throw new HealthImportError('too-large');
  }
  const clean = text.replace(/^\uFEFF/, '');
  if (!clean.trim()) throw new HealthImportError('empty');
  const records = parseCsvRecords(clean);
  if (!records.length) throw new HealthImportError('empty');
  const [header, ...data] = records;
  const headerMap = mapHeader(header.cells);
  if (headerMap.date === undefined) throw new HealthImportError('no-date-column');
  if (!METRIC_FIELDS.some((field) => headerMap[field] !== undefined)) {
    throw new HealthImportError('no-metric-columns');
  }
  if (!data.length) throw new HealthImportError('no-rows');
  if (data.length > MAX_HEALTH_ROWS) throw new HealthImportError('too-many-rows');

  const today = options.today ?? todayKey();
  const rows: ImportedHealthRow[] = [];
  const rejected: HealthRejection[] = [];

  for (const record of data) {
    const cell = (field: HealthField): string => {
      const column = headerMap[field];
      return column === undefined ? '' : (record.cells[column] ?? '');
    };
    const errors: string[] = [];
    const dateResult = normalizeDate(cell('date'), today);
    if (dateResult.reason) errors.push(dateResult.reason);
    const date = dateResult.date;

    const rawKg = cell('weightKg').trim();
    const rawLb = cell('weightLb').trim();
    let weightKg: number | undefined;
    if (rawKg && rawLb) {
      errors.push('Both weight kg and weight lb are set');
    } else if (rawKg || rawLb) {
      const isLb = !rawKg;
      const value = parseNumber(rawKg || rawLb);
      if (value === null) {
        errors.push(`${isLb ? 'Weight (lb)' : 'Weight (kg)'} is not a number`);
      } else {
        const kg = roundTo(isLb ? value * 0.45359237 : value, 1);
        if (kg < HEALTH_WEIGHT_MIN_KG || kg > HEALTH_WEIGHT_MAX_KG) {
          errors.push(
            `Weight must be between ${HEALTH_WEIGHT_MIN_KG} and ${HEALTH_WEIGHT_MAX_KG} kg`
          );
        } else {
          weightKg = kg;
        }
      }
    }

    let vitals: VitalValues = {};
    for (const [field, key] of VITAL_FIELDS) {
      const raw = cell(field).trim();
      if (!raw) continue;
      const value = parseNumber(raw);
      if (value === null) {
        errors.push(`${FIELD_LABELS[field]} is not a number`);
        continue;
      }
      const range = VITAL_RANGES[key];
      if (
        !Number.isFinite(value) ||
        value < range.min ||
        value > range.max ||
        (value === 0 && !ZERO_ALLOWED.has(key))
      ) {
        errors.push(`${FIELD_LABELS[field]} must be between ${range.min} and ${range.max}`);
        continue;
      }
      Object.assign(vitals, { [key]: roundTo(value, range.decimals) });
    }

    if ((vitals.systolic !== undefined) !== (vitals.diastolic !== undefined)) {
      errors.push('Systolic and diastolic must be given together');
      delete vitals.systolic;
      delete vitals.diastolic;
    }
    if (!errors.length && weightKg === undefined && !Object.keys(vitals).length) {
      errors.push('No weight or vital values');
    }
    if (errors.length) {
      rejected.push({ line: record.line, ...(date ? { date } : {}), reason: errors.join('; ') });
      continue;
    }
    if (!date) {
      rejected.push({ line: record.line, reason: 'Date is required' });
      continue;
    }
    rows.push({
      line: record.line,
      date,
      ...(weightKg !== undefined ? { weightKg } : {}),
      ...(Object.keys(vitals).length ? { vitals } : {}),
    });
  }

  return { rows, rejected };
}

/* --------------------------------------------------------------- planning -- */

function addKept(
  kept: Map<string, Set<string>>,
  date: string,
  field: string
): void {
  const fields = kept.get(date) ?? new Set<string>();
  fields.add(field);
  kept.set(date, fields);
}

/**
 * Plan an import against the current diary. Existing weigh-ins and vital
 * fields are never overwritten: conflicts are counted and kept. The returned
 * `apply` rows are sorted oldest first so a later weigh-in wins the profile
 * weight update when the sheet applies them.
 */
export function planHealthImport(
  parsed: ParsedHealthCsv,
  existing: HealthExisting
): HealthImportPlan {
  const existingWeights = new Set(existing.weights.map((log) => log.date));
  const existingVitals = new Map(existing.vitals.map((log) => [log.date, log]));
  const byDate = new Map<string, HealthApplyRow>();
  const kept = new Map<string, Set<string>>();
  let addedWeights = 0;
  let addedVitals = 0;
  let skippedWeights = 0;
  let skippedVitals = 0;
  let duplicateValues = 0;

  for (const row of parsed.rows) {
    let target = byDate.get(row.date);
    if (!target) {
      target = { date: row.date };
      byDate.set(row.date, target);
    }

    if (row.weightKg !== undefined) {
      if (existingWeights.has(row.date)) {
        skippedWeights++;
        addKept(kept, row.date, 'weight');
      } else if (target.weightKg !== undefined) {
        skippedWeights++;
        duplicateValues++;
      } else {
        target.weightKg = row.weightKg;
        addedWeights++;
      }
    }

    if (row.vitals) {
      const existingDay = existingVitals.get(row.date);
      for (const key of Object.keys(row.vitals) as VitalKey[]) {
        const value = row.vitals[key];
        if (value === undefined) continue;
        if (existingDay && existingDay[key] !== undefined) {
          skippedVitals++;
          addKept(kept, row.date, KEPT_LABEL[key]);
          continue;
        }
        if (target.vitals && target.vitals[key] !== undefined) {
          skippedVitals++;
          duplicateValues++;
          continue;
        }
        target.vitals ??= {};
        target.vitals[key] = value;
        addedVitals++;
      }
    }
  }

  const apply = [...byDate.values()]
    .filter(
      (row) =>
        row.weightKg !== undefined || (row.vitals !== undefined && Object.keys(row.vitals).length > 0)
    )
    .sort((a, b) => a.date.localeCompare(b.date));

  const keptExisting: HealthKeptValues[] = [...kept.entries()]
    .map(([date, fields]) => ({ date, fields: [...fields] }))
    .sort((a, b) => a.date.localeCompare(b.date));

  return {
    apply,
    addedWeights,
    addedVitals,
    skippedWeights,
    skippedVitals,
    keptExisting,
    duplicateValues,
    rejected: parsed.rejected,
    rows: parsed.rows.length,
    total: parsed.rows.length + parsed.rejected.length,
  };
}
