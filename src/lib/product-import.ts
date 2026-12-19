/**
 * Import packaged foods and menu items from a local CSV or JSON file.
 *
 * Pure text in, custom-food inputs out: no DOM, no network and no catalog
 * lookup. Every value in the file is per serving and is converted to per 100 g,
 * because that is how Fuel stores foods. Missing optional values stay absent;
 * a zero macro stays a real zero.
 */
import { normalizeBarcode } from './barcode';
import { parseCsvRecords } from './csv';
import {
  EXTRA_MICRO_KEYS,
  EXTRA_MICRO_META,
  type ExtraMicroKey,
  type ExtraMicros,
} from './nutrition';
import type { CustomFoodInput } from './store';

/** A product list is a few hundred rows, not a database dump. */
export const MAX_PRODUCT_FILE_BYTES = 2 * 1024 * 1024;
export const MAX_PRODUCT_ROWS = 500;

export type ProductImportErrorCode =
  | 'empty'
  | 'too-large'
  | 'too-many-rows'
  | 'invalid-format'
  | 'bad-json'
  | 'no-columns'
  | 'no-rows';

export class ProductImportError extends Error {
  code: ProductImportErrorCode;

  constructor(code: ProductImportErrorCode, message?: string) {
    const fallback =
      code === 'empty'
        ? 'That file is empty.'
        : code === 'too-large'
          ? 'That file is larger than 2 MB. Split it into smaller files and try again.'
          : code === 'too-many-rows'
            ? `That file has more than ${MAX_PRODUCT_ROWS} rows. Split it into smaller files and try again.`
            : code === 'bad-json'
              ? 'That JSON file could not be read. Check the brackets and commas and try again.'
              : code === 'no-columns'
                ? 'The CSV needs name, kcal, protein, carbs and fat columns.'
                : code === 'no-rows'
                  ? 'No product rows were found in that file.'
                  : 'That file is not a product CSV or JSON list Fuel can read.';
    super(message ?? fallback);
    this.name = 'ProductImportError';
    this.code = code;
  }
}

export type ProductSourceFormat = 'csv' | 'json';

export interface ImportedProduct {
  /** Source line for a CSV file, or item number for a JSON list (1-based). */
  line: number;
  name: string;
  brand?: string;
  /** Canonical GTIN-8/13/14 digits when a valid barcode was supplied. */
  code?: string;
  servingGrams: number;
  servingLabel: string;
  /** Energy in the serving as written in the file, for the preview. */
  servingKcal: number;
  /** Per-100 g values ready for addCustomFood. */
  input: CustomFoodInput;
}

export interface ProductRejection {
  line: number;
  name?: string;
  reason: string;
}

export interface ParsedProducts {
  format: ProductSourceFormat;
  rows: ImportedProduct[];
  rejected: ProductRejection[];
}

export interface ExistingProducts {
  customFoods: ReadonlyArray<{ name: string; sg: number }>;
  /** Any locally linked barcode, whether custom or starter food. */
  barcodes: ReadonlyArray<{ code: string }>;
}

export interface ProductDuplicate {
  product: ImportedProduct;
  reason: string;
}

export interface ProductImportPlan {
  format: ProductSourceFormat;
  ready: ImportedProduct[];
  duplicates: ProductDuplicate[];
  rejected: ProductRejection[];
  /** Data rows in the file: ready + duplicates + rejected. */
  total: number;
}

/* --------------------------------------------------------------- columns -- */

type Field =
  | 'name'
  | 'brand'
  | 'barcode'
  | 'servingGrams'
  | 'servingLabel'
  | 'kcal'
  | 'protein'
  | 'carbs'
  | 'fat'
  | 'fiber'
  | 'sugar'
  | 'satFat'
  | 'sodium'
  | ExtraMicroKey;

const FIELD_ALIASES: Record<Field, readonly string[]> = {
  name: ['name', 'food', 'food name', 'product', 'product name', 'item', 'item name'],
  brand: ['brand', 'brand name', 'manufacturer'],
  barcode: ['barcode', 'ean', 'upc', 'gtin', 'code'],
  servingGrams: [
    'serving grams',
    'serving g',
    'serving size g',
    'serving size grams',
    'serving weight g',
  ],
  servingLabel: ['serving label', 'serving name', 'serving description', 'serving text'],
  kcal: ['kcal', 'calories', 'energy', 'energy kcal', 'calories kcal', 'kcal per serving'],
  protein: ['protein', 'protein g', 'protein grams', 'p'],
  carbs: [
    'carbs',
    'carbs g',
    'carbohydrates',
    'carbohydrates g',
    'carbohydrate g',
    'c',
  ],
  fat: ['fat', 'fat g', 'total fat', 'total fat g', 'f'],
  fiber: ['fiber', 'fiber g', 'fibre', 'fibre g', 'dietary fiber', 'dietary fibre'],
  sugar: ['sugar', 'sugar g', 'sugars', 'sugars g', 'total sugars', 'total sugars g'],
  satFat: ['sat fat', 'sat fat g', 'saturated fat', 'saturated fat g'],
  sodium: ['sodium', 'sodium mg'],
  calcium: ['calcium', 'calcium mg'],
  iron: ['iron', 'iron mg'],
  potassium: ['potassium', 'potassium mg'],
  magnesium: ['magnesium', 'magnesium mg'],
  zinc: ['zinc', 'zinc mg'],
  phosphorus: ['phosphorus', 'phosphorus mg'],
  copper: ['copper', 'copper mg'],
  manganese: ['manganese', 'manganese mg'],
  selenium: ['selenium', 'selenium ug', 'selenium mcg'],
  vitaminA: ['vitamin a', 'vitamin a ug', 'vitamin a mcg', 'vitamin a rae', 'vitamin a ug rae', 'vitamin a mcg rae'],
  vitaminC: ['vitamin c', 'vitamin c mg', 'vitamin c ascorbic acid'],
  vitaminD: ['vitamin d', 'vitamin d ug', 'vitamin d mcg'],
  vitaminE: ['vitamin e', 'vitamin e mg', 'vitamin e alpha tocopherol'],
  vitaminK: ['vitamin k', 'vitamin k ug', 'vitamin k mcg', 'vitamin k phylloquinone'],
  thiamin: ['thiamin', 'thiamin mg', 'thiamine', 'thiamine mg', 'vitamin b1', 'vitamin b1 mg'],
  riboflavin: ['riboflavin', 'riboflavin mg', 'vitamin b2', 'vitamin b2 mg'],
  niacin: ['niacin', 'niacin mg', 'niacin ne', 'vitamin b3', 'vitamin b3 mg'],
  vitaminB6: ['vitamin b6', 'vitamin b6 mg', 'vitamin b 6', 'vitamin b 6 mg'],
  vitaminB12: [
    'vitamin b12',
    'vitamin b12 ug',
    'vitamin b12 mcg',
    'vitamin b 12',
    'vitamin b 12 ug',
    'vitamin b 12 mcg',
  ],
  folate: [
    'folate',
    'folate ug',
    'folate mcg',
    'folate dfe',
    'folate ug dfe',
    'folic acid',
    'folic acid ug',
    'folic acid mcg',
  ],
  pantothenicAcid: [
    'pantothenic acid',
    'pantothenic acid mg',
    'pantothenate',
    'vitamin b5',
    'vitamin b5 mg',
  ],
  biotin: ['biotin', 'biotin ug', 'biotin mcg', 'vitamin b7', 'vitamin b7 ug', 'vitamin b7 mcg'],
  choline: ['choline', 'choline mg'],
  iodine: ['iodine', 'iodine ug', 'iodine mcg'],
  chloride: ['chloride', 'chloride mg'],
};

const FIELD_LABEL: Record<Field, string> = {
  name: 'Name',
  brand: 'Brand',
  barcode: 'Barcode',
  servingGrams: 'serving_grams',
  servingLabel: 'serving_label',
  kcal: 'kcal',
  protein: 'Protein',
  carbs: 'Carbs',
  fat: 'Fat',
  fiber: 'Fibre',
  sugar: 'Sugars',
  satFat: 'Saturated fat',
  sodium: 'Sodium',
  calcium: 'Calcium',
  iron: 'Iron',
  potassium: 'Potassium',
  magnesium: 'Magnesium',
  zinc: 'Zinc',
  phosphorus: 'Phosphorus',
  copper: 'Copper',
  manganese: 'Manganese',
  selenium: 'Selenium',
  vitaminA: 'Vitamin A',
  vitaminC: 'Vitamin C',
  vitaminD: 'Vitamin D',
  vitaminE: 'Vitamin E',
  vitaminK: 'Vitamin K',
  thiamin: 'Thiamin',
  riboflavin: 'Riboflavin',
  niacin: 'Niacin',
  vitaminB6: 'Vitamin B6',
  vitaminB12: 'Vitamin B12',
  folate: 'Folate',
  pantothenicAcid: 'Pantothenic acid',
  biotin: 'Biotin',
  choline: 'Choline',
  iodine: 'Iodine',
  chloride: 'Chloride',
};

const REQUIRED_FIELDS: readonly Field[] = ['name', 'kcal', 'protein', 'carbs', 'fat'];

const ALIAS_TO_FIELD = new Map<string, Field>();
for (const [field, aliases] of Object.entries(FIELD_ALIASES) as Array<
  [Field, readonly string[]]
>) {
  for (const alias of aliases) ALIAS_TO_FIELD.set(alias, field);
}

function normaliseKey(value: string): string {
  return value
    .replace(/^\uFEFF/, '')
    .replace(/[µμ]/g, 'u')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/* ---------------------------------------------------------------- values -- */

function stringValue(raw: unknown): string {
  if (typeof raw === 'string') return raw.trim();
  if (typeof raw === 'number' && Number.isFinite(raw)) return String(raw);
  return '';
}

/** "1500", "1,500", "12.5 g" and real JSON numbers; negative stays invalid. */
function parseNumber(raw: unknown): number | null {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  if (typeof raw !== 'string') return null;
  const unit = /\s*(kcal|calories|kj|grams?|g|mg|mcg|ug|µg|μg)\s*$/i.exec(raw)?.[1]?.toLowerCase();
  let value = raw
    .trim()
    .replace(/\s*(kcal|calories|kj|grams?|g|mg|mcg|ug|µg|μg)\s*$/i, '')
    .trim();
  if (!value) return null;
  if (value.includes(',')) {
    // Accept a thousands separator, but not a decimal comma: "10,5" is not 105.
    if (!/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(value)) return null;
    value = value.replace(/,/g, '');
  }
  if (!/^-?\d+(\.\d+)?$/.test(value)) return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return null;
  // Energy in kilojoules is converted; all other fields keep their value.
  return unit === 'kj' ? parsed / 4.184 : parsed;
}

function round(value: number, digits: number): number {
  const factor = 10 ** digits;
  const rounded = Math.round(value * factor) / factor;
  return rounded === 0 ? 0 : rounded;
}

/** Per-100 g bounds: generous for real labels, tight enough to catch a decimal slip. */
const LIMITS = {
  kcal: 1_000,
  macro: 150,
  sodium: 50_000,
  microFactor: 10,
} as const;

function mapHeader(header: string[]): Partial<Record<Field, number>> {
  const map: Partial<Record<Field, number>> = {};
  header.forEach((name, index) => {
    const field = ALIAS_TO_FIELD.get(normaliseKey(name));
    if (field !== undefined && map[field] === undefined) map[field] = index;
  });
  return map;
}

/* ------------------------------------------------------------------ rows -- */

function buildProduct(
  line: number,
  get: (field: Field) => unknown
): ImportedProduct | ProductRejection {
  const errors: string[] = [];
  let name = '';
  const reject = (): ProductRejection => ({
    line,
    ...(name ? { name } : {}),
    reason: errors.join('; ') || 'Row is not valid',
  });

  const readText = (field: Field): string => stringValue(get(field));
  const readNumber = (field: Field, required: boolean): number | undefined => {
    const raw = get(field);
    if (raw === undefined || raw === null || (typeof raw === 'string' && raw.trim() === '')) {
      if (required) errors.push(`${FIELD_LABEL[field]} is required`);
      return undefined;
    }
    const parsed = parseNumber(raw);
    if (parsed === null) {
      errors.push(`${FIELD_LABEL[field]} is not a number`);
      return undefined;
    }
    if (parsed < 0) {
      errors.push(`${FIELD_LABEL[field]} cannot be negative`);
      return undefined;
    }
    return parsed;
  };

  const rawName = readText('name').replace(/\s+/g, ' ');
  const brand = readText('brand').replace(/\s+/g, ' ');
  if (!rawName) errors.push('Name is required');
  name = `${brand ? `${brand} ` : ''}${rawName}`.trim();
  if (name.length > 80) errors.push('Name is longer than 80 characters');

  const servingRaw = readNumber('servingGrams', false);
  if (servingRaw !== undefined && (servingRaw < 1 || servingRaw > 5_000)) {
    errors.push('serving_grams must be between 1 and 5000');
  }
  const servingGrams =
    servingRaw === undefined || servingRaw < 1 || servingRaw > 5_000
      ? 100
      : Math.round(servingRaw);

  const kcal = readNumber('kcal', true);
  const protein = readNumber('protein', true);
  const carbs = readNumber('carbs', true);
  const fat = readNumber('fat', true);
  const fiber = readNumber('fiber', false);
  const sugar = readNumber('sugar', false);
  const satFat = readNumber('satFat', false);
  const sodium = readNumber('sodium', false);
  const microValues: Array<[ExtraMicroKey, number | undefined]> = EXTRA_MICRO_KEYS.map(
    (key) => [key, readNumber(key, false)]
  );

  const rawCode = readText('barcode');
  let code: string | undefined;
  if (rawCode) {
    const normalized = normalizeBarcode(rawCode);
    if (!normalized) {
      errors.push('Barcode is not a valid 8, 12, 13 or 14 digit GTIN code');
    } else {
      code = normalized;
    }
  }

  if (
    errors.length ||
    kcal === undefined ||
    protein === undefined ||
    carbs === undefined ||
    fat === undefined
  ) {
    return reject();
  }

  const factor = 100 / servingGrams;
  const to100 = (value: number, digits: number): number => round(value * factor, digits);
  const checkLimit = (label: string, value: number, max: number): void => {
    if (value > max) errors.push(`${label} is too high after converting to 100 g`);
  };

  const kcal100 = to100(kcal, 0);
  const p100 = to100(protein, 1);
  const c100 = to100(carbs, 1);
  const f100 = to100(fat, 1);
  const fiber100 = to100(fiber ?? 0, 1);
  checkLimit('Energy', kcal100, LIMITS.kcal);
  checkLimit('Protein', p100, LIMITS.macro);
  checkLimit('Carbs', c100, LIMITS.macro);
  checkLimit('Fat', f100, LIMITS.macro);
  checkLimit('Fibre', fiber100, LIMITS.macro);

  const sugar100 = sugar === undefined ? undefined : to100(sugar, 1);
  const satFat100 = satFat === undefined ? undefined : to100(satFat, 1);
  const sodium100 = sodium === undefined ? undefined : to100(sodium, 0);
  if (sugar100 !== undefined) checkLimit('Sugars', sugar100, LIMITS.macro);
  if (satFat100 !== undefined) checkLimit('Saturated fat', satFat100, LIMITS.macro);
  if (sodium100 !== undefined) checkLimit('Sodium', sodium100, LIMITS.sodium);

  const micros: ExtraMicros = {};
  let hasMicros = false;
  for (const [key, raw] of microValues) {
    if (raw === undefined) continue;
    const value = to100(raw, 2);
    const max = EXTRA_MICRO_META[key].max * LIMITS.microFactor;
    if (value > max) {
      errors.push(`${FIELD_LABEL[key]} is too high after converting to 100 g`);
      continue;
    }
    micros[key] = value;
    hasMicros = true;
  }
  if (errors.length) return reject();

  const servingLabel =
    readText('servingLabel').replace(/\s+/g, ' ').slice(0, 40) || `${servingGrams} g`;
  const input: CustomFoodInput = {
    name,
    kcal: kcal100,
    p: p100,
    c: c100,
    f: f100,
    fiber: fiber100,
    ...(sugar100 !== undefined ? { sugar: sugar100 } : {}),
    ...(satFat100 !== undefined ? { satFat: satFat100 } : {}),
    ...(sodium100 !== undefined ? { sodium: sodium100 } : {}),
    ...(hasMicros ? { micros } : {}),
    sg: servingGrams,
    sl: servingLabel,
  };

  return {
    line,
    name,
    ...(brand ? { brand } : {}),
    ...(code ? { code } : {}),
    servingGrams,
    servingLabel,
    servingKcal: round(kcal, 1),
    input,
  };
}

/* --------------------------------------------------------------- parsing -- */

function parseJsonProducts(text: string): ParsedProducts {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new ProductImportError('bad-json');
  }
  let items: unknown[];
  if (Array.isArray(parsed)) {
    items = parsed;
  } else if (
    parsed &&
    typeof parsed === 'object' &&
    Array.isArray((parsed as { products?: unknown }).products)
  ) {
    items = (parsed as { products: unknown[] }).products;
  } else {
    throw new ProductImportError('invalid-format');
  }
  if (!items.length) throw new ProductImportError('no-rows');
  if (items.length > MAX_PRODUCT_ROWS) throw new ProductImportError('too-many-rows');

  const rows: ImportedProduct[] = [];
  const rejected: ProductRejection[] = [];
  items.forEach((item, index) => {
    const line = index + 1;
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      rejected.push({ line, reason: 'Each product must be an object with field names' });
      return;
    }
    const values = new Map<Field, unknown>();
    for (const [key, value] of Object.entries(item as Record<string, unknown>)) {
      const field = ALIAS_TO_FIELD.get(normaliseKey(key));
      if (field !== undefined && !values.has(field)) values.set(field, value);
    }
    const result = buildProduct(line, (field) => values.get(field));
    if ('reason' in result) rejected.push(result);
    else rows.push(result);
  });
  return { format: 'json', rows, rejected };
}

function parseCsvProducts(text: string): ParsedProducts {
  const records = parseCsvRecords(text);
  if (!records.length) throw new ProductImportError('no-rows');
  const [header, ...data] = records;
  if (!data.length) throw new ProductImportError('no-rows');
  if (data.length > MAX_PRODUCT_ROWS) throw new ProductImportError('too-many-rows');

  const headerMap = mapHeader(header.cells);
  const missing = REQUIRED_FIELDS.filter((field) => headerMap[field] === undefined);
  if (missing.length) {
    const names = missing.map((field) => FIELD_LABEL[field].toLowerCase()).join(', ');
    throw new ProductImportError(
      'no-columns',
      `The CSV needs name, kcal, protein, carbs and fat columns. Missing: ${names}.`
    );
  }

  const rows: ImportedProduct[] = [];
  const rejected: ProductRejection[] = [];
  for (const record of data) {
    const result = buildProduct(record.line, (field) => {
      const column = headerMap[field];
      return column === undefined ? undefined : record.cells[column];
    });
    if ('reason' in result) rejected.push(result);
    else rows.push(result);
  }
  return { format: 'csv', rows, rejected };
}

/**
 * Parse a product CSV or JSON file. Throws ProductImportError for a file that
 * cannot be read at all; individual bad rows are returned in `rejected`.
 */
export function parseProductFile(
  text: string,
  options: { byteLength?: number; filename?: string } = {}
): ParsedProducts {
  const bytes = options.byteLength ?? new TextEncoder().encode(text).byteLength;
  if (bytes > MAX_PRODUCT_FILE_BYTES) {
    throw new ProductImportError('too-large');
  }
  const clean = text.replace(/^\uFEFF/, '');
  if (!clean.trim()) throw new ProductImportError('empty');
  const trimmed = clean.trimStart();
  const isJson =
    trimmed.startsWith('[') || trimmed.startsWith('{') || /\.json$/i.test(options.filename ?? '');
  return isJson ? parseJsonProducts(clean) : parseCsvProducts(clean);
}

/* ------------------------------------------------------------ duplicates -- */

function productKey(name: string, servingGrams: number): string {
  return `${name.trim().toLowerCase().replace(/\s+/g, ' ')}|${servingGrams}`;
}

/**
 * Split parsed rows into ready and duplicate rows. Starter foods are not in
 * `existing`, so importing a branded "Banana" is not skipped; only barcodes
 * already linked locally or custom foods with the same name and serving size
 * are skipped. Rows earlier in the same file also count as duplicates.
 */
export function planProductImport(
  parsed: ParsedProducts,
  existing: ExistingProducts
): ProductImportPlan {
  const existingCodes = new Set(
    existing.barcodes.map((link) => normalizeBarcode(link.code) ?? link.code)
  );
  const existingNames = new Set(
    existing.customFoods.map((food) => productKey(food.name, food.sg))
  );
  const seenCodes = new Set<string>();
  const seenNames = new Set<string>();
  const ready: ImportedProduct[] = [];
  const duplicates: ProductDuplicate[] = [];

  for (const product of parsed.rows) {
    const key = productKey(product.name, product.servingGrams);
    if (product.code && existingCodes.has(product.code)) {
      duplicates.push({ product, reason: 'Barcode is already linked to a food' });
      continue;
    }
    if (product.code && seenCodes.has(product.code)) {
      duplicates.push({ product, reason: 'Barcode appears earlier in this file' });
      continue;
    }
    if (existingNames.has(key)) {
      duplicates.push({
        product,
        reason: 'A custom food with this name and serving size already exists',
      });
      continue;
    }
    if (seenNames.has(key)) {
      duplicates.push({ product, reason: 'Same name and serving size appears earlier in this file' });
      continue;
    }
    ready.push(product);
    seenNames.add(key);
    if (product.code) seenCodes.add(product.code);
  }

  return {
    format: parsed.format,
    ready,
    duplicates,
    rejected: parsed.rejected,
    total: parsed.rows.length + parsed.rejected.length,
  };
}
