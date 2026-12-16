import { describe, expect, test } from 'bun:test';
import {
  lookupOpenFoodFacts,
  parseOpenFoodFactsProduct,
  productToCustomFoodInput,
  ProductLookupError,
} from '../src/lib/product-lookup';

const CODE = '3017620422003';

function nutella(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    status: 'success',
    result: { id: 'product_found' },
    product: {
      code: CODE,
      product_type: 'food',
      product_name: 'Nutella',
      brands: 'Ferrero, Nutella',
      serving_size: '15 g',
      serving_quantity: '15',
      serving_quantity_unit: 'g',
      nutriments: {
        'energy-kcal_100g': 539,
        'energy_100g': 2252,
        'proteins_100g': 6.3,
        'carbohydrates_100g': 57.5,
        'fat_100g': 30.9,
        'fiber_100g': 0,
        'sugars_100g': 56.3,
        'saturated-fat_100g': 10.6,
        'sodium_100g': 0.0428,
      },
      ...overrides,
    },
  };
}

function response(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('Open Food Facts mapping', () => {
  test('maps a product to a named, servable local food', () => {
    const product = parseOpenFoodFactsProduct(nutella(), CODE);
    expect(product).not.toBeNull();
    expect(product).toMatchObject({
      code: CODE,
      name: 'Ferrero Nutella',
      servingLabel: '15 g',
      servingGrams: 15,
      hasNutrition: true,
    });
    expect(product!.per100g).toMatchObject({
      kcal: 539,
      p: 6.3,
      c: 57.5,
      f: 30.9,
      fiber: 0,
      sugar: 56.3,
      satFat: 10.6,
      sodium: 42.8,
    });

    const input = productToCustomFoodInput(product!);
    expect(input).toMatchObject({
      name: 'Ferrero Nutella',
      sl: '15 g',
      sg: 15,
      kcal: 80.9,
      p: 0.9,
      c: 8.6,
      f: 4.6,
      fiber: 0,
      sugar: 8.4,
      satFat: 1.6,
      sodium: 6.4,
    });
  });

  test('falls back to kJ and salt when kcal or sodium is absent', () => {
    const product = parseOpenFoodFactsProduct(
      nutella({
        nutriments: {
          'energy_100g': 1000,
          'proteins_100g': 5,
          'carbohydrates_100g': 10,
          'fat_100g': 2,
          'salt_100g': 1.25,
        },
      }),
      CODE
    );
    expect(product?.per100g.kcal).toBe(239);
    expect(product?.per100g.sodium).toBe(500);
  });

  test('keeps a product name even when the label has no nutrition', () => {
    const product = parseOpenFoodFactsProduct(
      nutella({ nutriments: {}, serving_size: '1 bar' }),
      CODE
    );
    expect(product).not.toBeNull();
    expect(product?.name).toBe('Ferrero Nutella');
    expect(product?.hasNutrition).toBe(false);
    expect(product?.servingGrams).toBe(15);
  });

  test('treats null, empty and whitespace nutriments as missing, not zero', () => {
    const valid = parseOpenFoodFactsProduct(
      nutella({
        nutriments: {
          'energy-kcal_100g': 500,
          'proteins_100g': 10,
          'carbohydrates_100g': 50,
          'fat_100g': 15,
          'fiber_100g': 0,
          'sugars_100g': null,
          'saturated-fat_100g': '  ',
          'sodium_100g': '',
          'salt_100g': null,
        },
      }),
      CODE
    );
    expect(valid?.hasNutrition).toBe(true);
    expect(valid?.per100g).toEqual({ kcal: 500, p: 10, c: 50, f: 15, fiber: 0 });

    const missing = parseOpenFoodFactsProduct(
      nutella({
        nutriments: {
          'energy-kcal_100g': 500,
          'proteins_100g': 10,
          'carbohydrates_100g': '  ',
          'fat_100g': null,
          'fiber_100g': '',
        },
      }),
      CODE
    );
    expect(missing?.hasNutrition).toBe(false);
  });

  test('parses a serving from the size text when there is no quantity', () => {
    const product = parseOpenFoodFactsProduct(
      nutella({ serving_quantity: undefined, serving_size: '1 pot (125 g)' }),
      CODE
    );
    expect(product?.servingGrams).toBe(125);
    expect(product?.servingLabel).toBe('1 pot (125 g)');

    const kilograms = parseOpenFoodFactsProduct(
      nutella({ serving_quantity: '0.25', serving_quantity_unit: 'kg', serving_size: '250 g' }),
      CODE
    );
    expect(kilograms?.servingGrams).toBe(250);

    const multiple = parseOpenFoodFactsProduct(
      nutella({
        serving_quantity: undefined,
        serving_quantity_unit: undefined,
        serving_size: '2 x 30 g',
      }),
      CODE
    );
    expect(multiple?.servingGrams).toBe(60);
  });

  test('rejects wrong product types, missing names, mismatched codes and failures', () => {
    expect(parseOpenFoodFactsProduct(nutella({ product_type: 'beauty' }), CODE)).toBeNull();
    expect(parseOpenFoodFactsProduct(nutella({ product_name: '' }), CODE)).toBeNull();
    expect(parseOpenFoodFactsProduct(nutella({ code: '4006381333931' }), CODE)).toBeNull();
    expect(parseOpenFoodFactsProduct({ status: 'failure', product: nutella().product }, CODE)).toBeNull();
    expect(parseOpenFoodFactsProduct({}, CODE)).toBeNull();
    expect(
      parseOpenFoodFactsProduct(
        nutella({ nutriments: { 'energy-kcal_100g': 400 } }),
        CODE
      )?.hasNutrition
    ).toBe(false);
    expect(
      parseOpenFoodFactsProduct(
        nutella({
          nutriments: {
            'energy-kcal_100g': 400,
            'proteins_100g': 10,
            'carbohydrates_100g': 50,
            'fat_100g': 15,
          },
        }),
        CODE
      )?.hasNutrition
    ).toBe(false);
  });
});

describe('Open Food Facts request', () => {
  test('requests only the needed fields for the canonical code', async () => {
    let requested = '';
    const fetchImpl = (async (input: RequestInfo | URL) => {
      requested = String(input);
      return response(nutella());
    }) as typeof fetch;

    const product = await lookupOpenFoodFacts(CODE, { fetchImpl });
    expect(product?.code).toBe(CODE);
    expect(requested).toContain(`/api/v3/product/${CODE}.json`);
    expect(requested).toContain('fields=');
    expect(requested).toContain('nutriments');
  });

  test('returns null for a missing product', async () => {
    const fetchImpl = (async () => response({ status: 'failure' }, 404)) as typeof fetch;
    await expect(lookupOpenFoodFacts(CODE, { fetchImpl })).resolves.toBeNull();
  });

  test('reports rate limits and unavailable responses', async () => {
    const rateLimited = (async () => response({}, 429)) as typeof fetch;
    await expect(lookupOpenFoodFacts(CODE, { fetchImpl: rateLimited })).rejects.toMatchObject({
      reason: 'rate-limit',
    });

    const unavailable = (async () => response({}, 503)) as typeof fetch;
    await expect(lookupOpenFoodFacts(CODE, { fetchImpl: unavailable })).rejects.toMatchObject({
      reason: 'unavailable',
    });
  });

  test('reports network failures and refuses an invalid code', async () => {
    const offline = (async () => {
      throw new TypeError('network down');
    }) as typeof fetch;
    await expect(lookupOpenFoodFacts(CODE, { fetchImpl: offline })).rejects.toBeInstanceOf(
      ProductLookupError
    );

    await expect(lookupOpenFoodFacts('nope')).rejects.toMatchObject({ reason: 'invalid-code' });
  });

  test('stops when the caller closes the sheet', async () => {
    const controller = new AbortController();
    const pending = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () =>
          reject(new DOMException('aborted', 'AbortError'))
        );
      });
    }) as typeof fetch;

    const request = lookupOpenFoodFacts(CODE, {
      fetchImpl: pending,
      signal: controller.signal,
    });
    controller.abort();
    await expect(request).rejects.toMatchObject({ reason: 'aborted' });
  });
});
