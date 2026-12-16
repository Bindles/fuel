/**
 * Optional packaged-food lookup through Open Food Facts.
 *
 * This is the only network request in the barcode path. It sends the barcode
 * and nothing else, and it runs only after the user asks for it in the label
 * form. Saving the form creates the local food and links the barcode, so the
 * next scan is local.
 */
import { normalizeBarcode } from './barcode';
import type { CustomFoodInput } from './store';

export const PRODUCT_LOOKUP_URL = 'https://world.openfoodfacts.org/api/v3/product';

const FIELDS = [
  'code',
  'product_name',
  'generic_name',
  'abbreviated_product_name',
  'brands',
  'serving_size',
  'serving_quantity',
  'serving_quantity_unit',
  'nutriments',
  'product_type',
].join(',');

/** Per-100 g values. Optional fields stay absent when the product has no value. */
export interface ProductNutrients {
  kcal: number;
  p: number;
  c: number;
  f: number;
  fiber: number;
  sugar?: number;
  satFat?: number;
  sodium?: number;
}

export interface ProductLookupResult {
  code: string;
  name: string;
  servingLabel: string;
  servingGrams: number;
  per100g: ProductNutrients;
  /** False when Open Food Facts has a name but no usable nutrition values. */
  hasNutrition: boolean;
  sourceUrl: string;
}

export type ProductLookupFailure =
  | 'invalid-code'
  | 'rate-limit'
  | 'unavailable'
  | 'network'
  | 'aborted'
  | 'invalid-response';

export class ProductLookupError extends Error {
  constructor(
    public readonly reason: ProductLookupFailure,
    message = reason
  ) {
    super(message);
    this.name = 'ProductLookupError';
  }
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function amount(value: unknown): number | undefined {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value >= 0 ? value : undefined;
  }
  if (typeof value !== 'string' || !value.trim()) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
}

function firstAmount(source: Record<string, unknown>, keys: string[]): number | undefined {
  for (const key of keys) {
    const value = amount(source[key]);
    if (value !== undefined) return value;
  }
  return undefined;
}

function bounded(value: number, max: number): number {
  return Math.round(Math.min(max, Math.max(0, value)) * 10) / 10;
}

function productName(product: Record<string, unknown>): string {
  const base =
    text(product.product_name) ||
    text(product.abbreviated_product_name) ||
    text(product.generic_name);
  const brand = text(product.brands).split(',')[0]?.trim() ?? '';
  if (!base) return '';
  const combined =
    brand && !base.toLocaleLowerCase().includes(brand.toLocaleLowerCase())
      ? `${brand} ${base}`
      : base;
  return combined.replace(/\s+/g, ' ').slice(0, 80);
}

function gramsFromText(value: string): number | undefined {
  const multiple = value.match(
    /(\d+(?:[.,]\d+)?)\s*[x×]\s*(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l)\b/i
  );
  const single = multiple
    ? null
    : value.match(/(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l)\b/i);
  const match = multiple ?? single;
  if (!match) return undefined;
  const count = multiple ? Number(match[1].replace(',', '.')) : 1;
  const number = Number(match[multiple ? 2 : 1].replace(',', '.'));
  if (!Number.isFinite(count) || count <= 0 || !Number.isFinite(number) || number <= 0) {
    return undefined;
  }
  const unit = match[multiple ? 3 : 2].toLowerCase();
  return count * number * (unit === 'kg' || unit === 'l' ? 1_000 : 1);
}

function serving(product: Record<string, unknown>): {
  servingLabel: string;
  servingGrams: number;
} {
  const rawLabel = text(product.serving_size).replace(/\s+/g, ' ');
  const quantity = firstAmount(product, ['serving_quantity']);
  const quantityUnit = text(product.serving_quantity_unit).toLowerCase();
  let grams = quantity;
  // The food model stores grams. A kg or litre serving needs conversion; ml is
  // treated as g for label purposes, the same approximation used by the form.
  if (grams !== undefined && (quantityUnit === 'kg' || quantityUnit === 'l')) {
    grams *= 1_000;
  }
  if (grams === undefined) grams = gramsFromText(rawLabel);
  if (grams === undefined || grams < 1 || grams > 5_000) grams = 100;

  return {
    servingLabel: (rawLabel || `${Math.round(grams)} g`).slice(0, 40),
    servingGrams: Math.round(grams),
  };
}

function nutrients(product: Record<string, unknown>): {
  values: ProductNutrients;
  hasNutrition: boolean;
} {
  const source = record(product.nutriments);
  if (!source) {
    return {
      values: { kcal: 0, p: 0, c: 0, f: 0, fiber: 0 },
      hasNutrition: false,
    };
  }

  const kcal = firstAmount(source, ['energy-kcal_100g']);
  const kilojoules = firstAmount(source, ['energy-kj_100g', 'energy_100g']);
  const protein = firstAmount(source, ['proteins_100g']);
  const carbs = firstAmount(source, ['carbohydrates_100g']);
  const fat = firstAmount(source, ['fat_100g']);
  const fiber = firstAmount(source, ['fiber_100g']);
  const sugar = firstAmount(source, ['sugars_100g']);
  const satFat = firstAmount(source, ['saturated-fat_100g']);
  const sodiumGrams = firstAmount(source, ['sodium_100g']);
  const saltGrams = firstAmount(source, ['salt_100g']);

  const calories =
    kcal !== undefined
      ? kcal
      : kilojoules !== undefined
        ? kilojoules / 4.184
        : undefined;
  const sodium =
    sodiumGrams !== undefined
      ? sodiumGrams * 1_000
      : saltGrams !== undefined
        ? saltGrams * 400
        : undefined;

  // A sodium or sugar value alone is not enough to log a food: the calorie
  // and core macro fields would become false zeros. Require one of those.
  const hasNutrition = [calories, protein, carbs, fat, fiber].every(
    (value) => value !== undefined
  );

  return {
    values: {
      kcal: bounded(calories ?? 0, 10_000),
      p: bounded(protein ?? 0, 1_000),
      c: bounded(carbs ?? 0, 1_000),
      f: bounded(fat ?? 0, 1_000),
      fiber: bounded(fiber ?? 0, 1_000),
      ...(sugar !== undefined ? { sugar: bounded(sugar, 1_000) } : {}),
      ...(satFat !== undefined ? { satFat: bounded(satFat, 1_000) } : {}),
      ...(sodium !== undefined ? { sodium: bounded(sodium, 100_000) } : {}),
    },
    hasNutrition,
  };
}

/**
 * Parse an Open Food Facts v3 product. A product with no name or no nutrition
 * is not a usable food, but a name without full nutrition can still seed the
 * local label form. The form requires the user to review and save it.
 */
export function parseOpenFoodFactsProduct(
  raw: unknown,
  expectedCode?: string
): ProductLookupResult | null {
  const data = record(raw);
  const product = record(data?.product);
  if (!data || !product) return null;
  if (data.status === 'failure') return null;

  const productType = text(product.product_type);
  if (productType && productType !== 'food') return null;

  const code = normalizeBarcode(text(product.code) || expectedCode || '');
  if (!code || (expectedCode && code !== normalizeBarcode(expectedCode))) return null;

  const name = productName(product);
  if (!name) return null;

  const servingInfo = serving(product);
  const nutrition = nutrients(product);

  return {
    code,
    name,
    servingLabel: servingInfo.servingLabel,
    servingGrams: servingInfo.servingGrams,
    per100g: nutrition.values,
    hasNutrition: nutrition.hasNutrition,
    sourceUrl: `https://world.openfoodfacts.org/product/${code}`,
  };
}

/** Convert a per-100 g product into the per-serving shape used by custom foods. */
export function productToCustomFoodInput(product: ProductLookupResult): CustomFoodInput {
  const factor = product.servingGrams / 100;
  const scaled = (value: number): number => Math.round(value * factor * 10) / 10;
  const optional = (value: number | undefined): number | undefined =>
    value === undefined ? undefined : scaled(value);

  return {
    name: product.name,
    sl: product.servingLabel,
    sg: product.servingGrams,
    kcal: scaled(product.per100g.kcal),
    p: scaled(product.per100g.p),
    c: scaled(product.per100g.c),
    f: scaled(product.per100g.f),
    fiber: scaled(product.per100g.fiber),
    sugar: optional(product.per100g.sugar),
    satFat: optional(product.per100g.satFat),
    sodium: optional(product.per100g.sodium),
  };
}

/**
 * Fetch one product by barcode. The caller must decide whether the user asked
 * for a network request; this function never runs on its own.
 */
export async function lookupOpenFoodFacts(
  rawCode: string,
  options: {
    fetchImpl?: typeof fetch;
    signal?: AbortSignal;
    timeoutMs?: number;
  } = {}
): Promise<ProductLookupResult | null> {
  const code = normalizeBarcode(rawCode);
  if (!code) throw new ProductLookupError('invalid-code');
  if (options.signal?.aborted) throw new ProductLookupError('aborted');

  const fetchImpl = options.fetchImpl ?? fetch;
  const controller = new AbortController();
  let timedOut = false;
  const timeout = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, options.timeoutMs ?? 8_000);
  const abort = (): void => controller.abort();
  options.signal?.addEventListener('abort', abort, { once: true });

  try {
    const url = `${PRODUCT_LOOKUP_URL}/${code}.json?fields=${encodeURIComponent(FIELDS)}`;
    const response = await fetchImpl(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      signal: controller.signal,
    });

    if (response.status === 404) return null;
    if (response.status === 429) throw new ProductLookupError('rate-limit');
    if (!response.ok) throw new ProductLookupError('unavailable');

    let data: unknown;
    try {
      data = await response.json();
    } catch {
      throw new ProductLookupError('invalid-response');
    }

    const result = record(data)?.result;
    if (record(result)?.id === 'product_not_found') return null;
    return parseOpenFoodFactsProduct(data, code);
  } catch (error) {
    if (options.signal?.aborted) throw new ProductLookupError('aborted');
    if (timedOut) throw new ProductLookupError('network');
    if (error instanceof ProductLookupError) throw error;
    throw new ProductLookupError('network');
  } finally {
    clearTimeout(timeout);
    options.signal?.removeEventListener('abort', abort);
  }
}
