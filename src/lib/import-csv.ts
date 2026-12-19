/**
 * Read a diary export from another tracker. Pure text in, rows out: no DOM, no
 * network and no food matching. Each row becomes a snapshot entry, so the
 * imported diary never depends on a catalog that Fuel does not have.
 */
import { detectCsvDelimiter, parseCsvRecords } from './csv';
import { todayKey } from './date';
import {
  EXTRA_MICRO_KEYS,
  EXTRA_MICRO_META,
  type ExtraMicroKey,
  type ExtraMicros,
} from './nutrition';
import type { ImportedEntry } from './store';

/** A 5 MB diary export is several years of logging; more than that is not a diary. */
export const MAX_CSV_BYTES = 5 * 1024 * 1024;

export type CsvImportCode = 'empty' | 'too-large' | 'no-columns' | 'no-rows';

export class CsvImportError extends Error {
  code: CsvImportCode;

  constructor(code: CsvImportCode) {
    super(
      code === 'too-large'
        ? 'That file is larger than 5 MB'
        : code === 'empty'
          ? 'That file is empty'
          : code === 'no-columns'
            ? 'No date, food and calorie columns were found'
            : 'No usable diary rows were found'
    );
    this.name = 'CsvImportError';
    this.code = code;
  }
}

export type CsvFormat = 'myfitnesspal' | 'cronometer' | 'generic';

export interface CsvImportResult {
  rows: ImportedEntry[];
  /** Rows after the header that could not be used. */
  rejected: number;
  format: CsvFormat;
  firstDate: string | null;
  lastDate: string | null;
  totalKcal: number;
}

export interface CsvImportOptions {
  /** Local date key used to reject future rows. Defaults to today. */
  today?: string;
  /** Known file size in bytes, when the caller has it. */
  byteLength?: number;
}

/* --------------------------------------------------------------- headers -- */

function normalise(value: string): string {
  return value
    .replace(/^\uFEFF/, '')
    .replace(/[µμ]/g, 'u')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const HEADER_ALIASES: Record<string, string[]> = {
  date: ['date', 'day', 'date logged', 'logged', 'date time', 'start date'],
  meal: ['meal', 'meal name', 'meal group', 'category', 'meal type'],
  food: ['food', 'food name', 'item', 'name', 'description', 'food description'],
  kcal: ['calories', 'calories kcal', 'energy', 'energy kcal', 'kcal', 'energy calories'],
  protein: ['protein', 'protein g', 'protein grams'],
  carbs: ['carbs', 'carbs g', 'carbohydrates', 'carbohydrates g'],
  fat: ['fat', 'fat g', 'total fat', 'total fat g', 'fats'],
  fiber: ['fiber', 'fiber g', 'fibre', 'fibre g', 'dietary fiber', 'dietary fibre'],
  sugar: ['sugar', 'sugar g', 'sugars', 'sugars g'],
  satFat: ['saturated fat', 'saturated fat g', 'sat fat', 'sat fat g'],
  sodium: ['sodium', 'sodium mg'],
  grams: ['amount g', 'grams', 'grams g', 'weight g', 'quantity g', 'serving size g', 'serving g'],
};

const MICRO_ALIASES: Record<ExtraMicroKey, string[]> = {
  calcium: ['calcium', 'calcium mg'],
  iron: ['iron', 'iron mg'],
  potassium: ['potassium', 'potassium mg'],
  magnesium: ['magnesium', 'magnesium mg'],
  zinc: ['zinc', 'zinc mg'],
  phosphorus: ['phosphorus', 'phosphorus mg'],
  copper: ['copper', 'copper mg'],
  manganese: ['manganese', 'manganese mg'],
  selenium: ['selenium', 'selenium ug', 'selenium mcg'],
  vitaminA: ['vitamin a', 'vitamin a rae', 'vitamin a ug', 'vitamin a mcg'],
  vitaminC: ['vitamin c', 'vitamin c mg', 'vitamin c ascorbic acid'],
  vitaminD: ['vitamin d', 'vitamin d ug', 'vitamin d mcg'],
  vitaminE: ['vitamin e', 'vitamin e mg', 'vitamin e alpha tocopherol'],
  vitaminK: ['vitamin k', 'vitamin k ug', 'vitamin k mcg', 'vitamin k phylloquinone'],
  thiamin: ['thiamin', 'thiamin mg', 'thiamine', 'thiamine mg', 'vitamin b1', 'vitamin b1 mg'],
  riboflavin: ['riboflavin', 'riboflavin mg', 'vitamin b2', 'vitamin b2 mg'],
  niacin: ['niacin', 'niacin mg', 'niacin ne', 'vitamin b3', 'vitamin b3 mg'],
  vitaminB6: ['vitamin b6', 'vitamin b6 mg', 'vitamin b 6', 'vitamin b 6 mg'],
  vitaminB12: ['vitamin b12', 'vitamin b-12', 'vitamin b12 ug', 'vitamin b12 mcg'],
  folate: ['folate', 'folate dfe', 'folate ug', 'folic acid', 'folic acid ug'],
  pantothenicAcid: ['pantothenic acid', 'pantothenic acid mg', 'pantothenate', 'vitamin b5', 'vitamin b5 mg'],
  biotin: ['biotin', 'biotin ug', 'biotin mcg', 'vitamin b7', 'vitamin b7 ug', 'vitamin b7 mcg'],
  choline: ['choline', 'choline mg'],
  iodine: ['iodine', 'iodine ug', 'iodine mcg'],
  chloride: ['chloride', 'chloride mg'],
};

interface ColumnMap {
  date: number;
  meal: number;
  food: number;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
  sugar: number;
  satFat: number;
  sodium: number;
  grams: number;
  micros: Partial<Record<ExtraMicroKey, number>>;
}

function mapColumns(header: string[]): ColumnMap | null {
  const normalized = header.map(normalise);
  const find = (key: string): number => {
    const aliases = HEADER_ALIASES[key] ?? [];
    return normalized.findIndex((value) => aliases.includes(value));
  };
  const micros: Partial<Record<ExtraMicroKey, number>> = {};
  for (const key of EXTRA_MICRO_KEYS) {
    micros[key] = normalized.findIndex((value) => MICRO_ALIASES[key].includes(value));
  }
  const map: ColumnMap = {
    date: find('date'),
    meal: find('meal'),
    food: find('food'),
    kcal: find('kcal'),
    protein: find('protein'),
    carbs: find('carbs'),
    fat: find('fat'),
    fiber: find('fiber'),
    sugar: find('sugar'),
    satFat: find('satFat'),
    sodium: find('sodium'),
    grams: find('grams'),
    micros,
  };
  if (map.date < 0 || map.food < 0 || map.kcal < 0) return null;
  return map;
}

function detectFormat(header: string[]): CsvFormat {
  const normalized = header.map(normalise);
  if (
    normalized.includes('meal group') ||
    (normalized.includes('food name') && normalized.includes('energy kcal'))
  ) {
    return 'cronometer';
  }
  if (normalized.includes('meal') && normalized.includes('calories')) {
    return 'myfitnesspal';
  }
  return 'generic';
}

/* ----------------------------------------------------------------- rows -- */

const MONTHS: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/** Accept the date shapes the big exporters use; reject impossible ones. */
export function parseDiaryDate(raw: string, today = todayKey()): string | null {
  const value = raw.trim().replace(/\s+/g, ' ');
  if (!value) return null;
  let year = 0;
  let month = 0;
  let day = 0;
  let match: RegExpExecArray | null;

  if ((match = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T ].*)?$/.exec(value))) {
    year = Number(match[1]);
    month = Number(match[2]);
    day = Number(match[3]);
  } else if ((match = /^(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})$/.exec(value))) {
    // Slash dates are month first, as MyFitnessPal writes them.
    month = Number(match[1]);
    day = Number(match[2]);
    year = Number(match[3]);
    if (year < 100) year += 2000;
  } else if ((match = /^([A-Za-z]{3,9})\.? (\d{1,2}),? (\d{4})$/.exec(value))) {
    month = MONTHS[match[1].slice(0, 3).toLowerCase()] ?? 0;
    day = Number(match[2]);
    year = Number(match[3]);
  } else if ((match = /^(\d{1,2}) ([A-Za-z]{3,9})\.? (\d{4})$/.exec(value))) {
    day = Number(match[1]);
    month = MONTHS[match[2].slice(0, 3).toLowerCase()] ?? 0;
    year = Number(match[3]);
  } else {
    return null;
  }

  if (!month || !day || !year) return null;
  const date = new Date(year, month - 1, day);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null;
  }
  const key = `${year}-${pad(month)}-${pad(day)}`;
  // A diary starts in this century; a future row would break every window.
  if (key < '2000-01-01' || key > today) return null;
  return key;
}

const MEAL_BY_LABEL: Record<string, ImportedEntry['meal']> = {
  breakfast: 'breakfast',
  lunch: 'lunch',
  dinner: 'dinner',
  supper: 'dinner',
  snack: 'snack',
  snacks: 'snack',
  'morning snack': 'snack',
  'afternoon snack': 'snack',
  'evening snack': 'snack',
  'night snack': 'snack',
  'pre workout': 'snack',
  'post workout': 'snack',
  'pre workout snack': 'snack',
  'post workout snack': 'snack',
  other: 'snack',
  drinks: 'snack',
  beverage: 'snack',
  beverages: 'snack',
};

export function parseDiaryMeal(raw: string): ImportedEntry['meal'] {
  return MEAL_BY_LABEL[normalise(raw)] ?? 'snack';
}

/** "1,234", "150 kcal", "<1", "3.6 g" and decimal commas. */
export function parseDiaryNumber(raw: string, decimalComma = false): number | null {
  let value = raw.trim();
  if (!value) return null;
  value = value.replace(/^[<>~≈]/, '').trim();
  value = value.replace(/[^0-9.,-]/g, '');
  if (!value) return null;
  if (decimalComma) {
    // A semicolon export may use commas as decimals, dots as thousands, or both.
    // Read the last separator as the decimal point and leave a lone dot alone.
    const hasComma = value.includes(',');
    const hasDot = value.includes('.');
    if (hasComma && hasDot) {
      value =
        value.lastIndexOf(',') > value.lastIndexOf('.')
          ? value.replace(/\./g, '').replace(/,/g, '.')
          : value.replace(/,/g, '');
    } else if (hasComma) {
      const parts = value.split(',');
      value =
        parts.length === 2 && parts[1].length <= 2
          ? `${parts[0]}.${parts[1]}`
          : value.replace(/,/g, '');
    }
  } else {
    value = value.replace(/,/g, '');
  }
  if (!/^-?\d*\.?\d+$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round(value: number, decimals = 1): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

const MEAL_ORDER: Record<ImportedEntry['meal'], number> = {
  breakfast: 0,
  lunch: 1,
  dinner: 2,
  snack: 3,
};

/* ---------------------------------------------------------------- parse -- */

/**
 * Parse a tracker diary export. Throws CsvImportError for files that cannot
 * describe a diary at all; individual bad rows are counted in `rejected`.
 */
export function parseDiaryCsv(text: string, options: CsvImportOptions = {}): CsvImportResult {
  const byteLength = options.byteLength ?? text.length;
  if (byteLength > MAX_CSV_BYTES) throw new CsvImportError('too-large');
  const clean = text.replace(/^\uFEFF/, '');
  if (!clean.trim()) throw new CsvImportError('empty');

  const delimiter = detectCsvDelimiter(clean);
  const table = parseCsvRecords(clean, delimiter).map((record) => record.cells);
  if (!table.length) throw new CsvImportError('empty');

  const today = options.today ?? todayKey();
  const decimalComma = delimiter === ';';

  // Some exports start with a title or export-date line. Find the real header
  // among the first ten rows instead of trusting row zero.
  let headerIndex = -1;
  let columns: ColumnMap | null = null;
  for (let index = 0; index < Math.min(10, table.length); index++) {
    columns = mapColumns(table[index]);
    if (columns) {
      headerIndex = index;
      break;
    }
  }
  if (!columns || headerIndex < 0) throw new CsvImportError('no-columns');

  const format = detectFormat(table[headerIndex]);
  const rows: ImportedEntry[] = [];
  let rejected = 0;

  for (const values of table.slice(headerIndex + 1)) {
    if (!values.some((value) => value.trim() !== '')) continue;
    const name = (values[columns.food] ?? '').trim();
    const date = parseDiaryDate(values[columns.date] ?? '', today);
    const kcal = parseDiaryNumber(values[columns.kcal] ?? '', decimalComma);
    if (!name || !date || kcal === null || kcal < 0) {
      rejected++;
      continue;
    }
    const nutrient = (index: number, max: number): number => {
      if (index < 0) return 0;
      const value = parseDiaryNumber(values[index] ?? '', decimalComma);
      return value === null || value < 0 ? 0 : round(clamp(value, 0, max));
    };
    const optional = (index: number, max: number): number | undefined => {
      if (index < 0) return undefined;
      const value = parseDiaryNumber(values[index] ?? '', decimalComma);
      if (value === null || value < 0) return undefined;
      return round(clamp(value, 0, max));
    };
    const grams = columns.grams >= 0
      ? parseDiaryNumber(values[columns.grams] ?? '', decimalComma)
      : null;
    const sugar = optional(columns.sugar, 2_000);
    const satFat = optional(columns.satFat, 1_000);
    const sodium = optional(columns.sodium, 100_000);
    const micros: ExtraMicros = {};
    for (const key of EXTRA_MICRO_KEYS) {
      const value = optional(columns.micros[key] ?? -1, EXTRA_MICRO_META[key].max);
      if (value !== undefined) micros[key] = value;
    }
    rows.push({
      date,
      meal: parseDiaryMeal(values[columns.meal] ?? ''),
      name: name.slice(0, 80),
      kcal: Math.round(clamp(kcal, 0, 20_000)),
      p: nutrient(columns.protein, 2_000),
      c: nutrient(columns.carbs, 2_000),
      f: nutrient(columns.fat, 2_000),
      fiber: nutrient(columns.fiber, 1_000),
      ...(sugar !== undefined ? { sugar } : {}),
      ...(satFat !== undefined ? { satFat } : {}),
      ...(sodium !== undefined ? { sodium } : {}),
      ...(Object.keys(micros).length ? { micros } : {}),
      ...(grams !== null && grams >= 0
        ? { grams: Math.round(clamp(grams, 0, 100_000)) }
        : {}),
    });
  }

  if (!rows.length) throw new CsvImportError('no-rows');

  rows.sort((a, b) => a.date.localeCompare(b.date) || MEAL_ORDER[a.meal] - MEAL_ORDER[b.meal]);
  let totalKcal = 0;
  for (const row of rows) totalKcal += row.kcal;

  return {
    rows,
    rejected,
    format,
    firstDate: rows[0].date,
    lastDate: rows[rows.length - 1].date,
    totalKcal: Math.round(totalKcal),
  };
}
