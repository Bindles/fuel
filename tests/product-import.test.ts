import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import {
  MAX_PRODUCT_FILE_BYTES,
  MAX_PRODUCT_ROWS,
  parseProductFile,
  planProductImport,
  ProductImportError,
} from '../src/lib/product-import';
import {
  addCustomFood,
  barcodeLinks,
  emptyState,
  getState,
  hydrate,
  importCustomFoods,
  lookupBarcode,
  subscribe,
} from '../src/lib/store';
import { openProductImportSheet } from '../src/ui/sheets/product-import';

const EAN = '4006381333931';
const UPC = '036000291452';
const UPC_AS_EAN = '0036000291452';

let window: Window;
let originalFileReader: unknown;

function expectCode(run: () => unknown, code: ProductImportError['code']): void {
  try {
    run();
    throw new Error('expected a ProductImportError');
  } catch (error) {
    expect(error).toBeInstanceOf(ProductImportError);
    expect((error as ProductImportError).code).toBe(code);
  }
}

function installDom(): void {
  window = new Window({ url: 'http://localhost/' });
  const runtime = globalThis as unknown as Record<string, unknown>;
  runtime.window = window;
  runtime.document = window.document;
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    writable: true,
    value: window.navigator,
  });
  runtime.localStorage = window.localStorage;
  runtime.getComputedStyle = window.getComputedStyle.bind(window);
  runtime.requestAnimationFrame = (callback: (time: number) => void) =>
    setTimeout(() => callback(performance.now()), 0);
  runtime.cancelAnimationFrame = (id: number) => clearTimeout(id);
  if (originalFileReader === undefined) originalFileReader = runtime.FileReader;
  runtime.FileReader = FakeFileReader;
}

class FakeFileReader {
  result: string | null = null;
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onabort: (() => void) | null = null;

  readAsText(file: { text?: string }): void {
    this.result = file.text ?? '';
    this.onload?.();
  }
}

type FakeFile = { name: string; size: number; text: string };

function chooseFile(text: string, name = 'products.csv', size = text.length): void {
  const input = document.querySelector<HTMLInputElement>('#product-file');
  if (!input) throw new Error('Missing product file input');
  const file: FakeFile = { name, size, text };
  Object.defineProperty(input, 'files', { configurable: true, value: [file] });
  input.dispatchEvent(new window.Event('change'));
}

function statusText(): string {
  const status = document.querySelector('#product-status');
  if (!status) throw new Error('Missing product status');
  return status.textContent ?? '';
}

beforeEach(() => {
  installDom();
  hydrate(emptyState());
});

afterEach(() => {
  document.querySelectorAll('dialog').forEach((dialog) => dialog.remove());
  window.close();
});

describe('product file parsing', () => {
  test('converts CSV values per serving to per 100 g with BOM, CRLF and aliases', () => {
    const csv =
      '\uFEFFProduct Name;Brand;EAN;Serving size (g);Serving Label;Calories;Protein (g);Carbs (g);Fat (g);Fibre (g);Sugar (g);Saturated fat (g);Sodium (mg);Calcium (mg);Vitamin D (µg)\r\n' +
      `"Oat bar, chocolate";Oaty;${EAN};40;1 bar;160;6;20;6;3;8;2.5;120;260;2.5\r\n`;
    const parsed = parseProductFile(csv);

    expect(parsed.format).toBe('csv');
    expect(parsed.rejected).toBeEmpty();
    expect(parsed.rows).toHaveLength(1);
    const product = parsed.rows[0];
    expect(product.line).toBe(2);
    expect(product.name).toBe('Oaty Oat bar, chocolate');
    expect(product.brand).toBe('Oaty');
    expect(product.code).toBe(EAN);
    expect(product.servingGrams).toBe(40);
    expect(product.servingLabel).toBe('1 bar');
    expect(product.servingKcal).toBe(160);
    expect(product.input).toMatchObject({
      name: 'Oaty Oat bar, chocolate',
      kcal: 400,
      p: 15,
      c: 50,
      f: 15,
      fiber: 7.5,
      sugar: 20,
      satFat: 6.3,
      sodium: 300,
      sg: 40,
      sl: '1 bar',
    });
    expect(product.input.micros).toEqual({ calcium: 650, vitaminD: 6.25 });
  });

  test('accepts comma CSV, defaults the serving to 100 g and normalises a UPC-A code', () => {
    const csv = `name,kcal,protein_g,carbs_g,fat_g,fiber_g,sugar,barcode
"Bean burger",200,12,18,8,5,,${UPC}
Water,0,0,0,0,0,,
Sugary,100,0,20,0,0,0,
`;
    const parsed = parseProductFile(csv);
    expect(parsed.rejected).toBeEmpty();
    expect(parsed.rows).toHaveLength(3);

    const burger = parsed.rows[0];
    expect(burger.name).toBe('Bean burger');
    expect(burger.code).toBe(UPC_AS_EAN);
    expect(burger.servingGrams).toBe(100);
    expect(burger.servingLabel).toBe('100 g');
    expect(burger.input).toMatchObject({ kcal: 200, p: 12, c: 18, f: 8, fiber: 5 });
    // Optional values that were not in the file stay unknown, not zero.
    expect('sugar' in burger.input).toBe(false);
    expect('micros' in burger.input).toBe(false);

    // An explicit zero macro is still a real value; a blank barcode is absent.
    expect(parsed.rows[1].input).toMatchObject({ kcal: 0, p: 0, c: 0, f: 0, fiber: 0 });
    expect(parsed.rows[1].code).toBeUndefined();
    expect(parsed.rows[2].input.sugar).toBe(0);
  });

  test('converts a kJ energy value to kcal', () => {
    const parsed = parseProductFile('name,kcal,protein,carbs,fat\nKJ bar,836.8 kJ,10,20,5\n');
    expect(parsed.rejected).toBeEmpty();
    expect(parsed.rows[0].input.kcal).toBe(200);
  });

  test('keeps physical line numbers after a quoted multi-line name', () => {
    const csv = `name,kcal,protein,carbs,fat
"Multi
line bar",100,1,1,1
Next bar,200,2,2,2
`;
    const parsed = parseProductFile(csv);
    expect(parsed.rows.map((row) => row.name)).toEqual(['Multi line bar', 'Next bar']);
    expect(parsed.rows.map((row) => row.line)).toEqual([2, 4]);
  });

  test('reads a JSON array and a products wrapper with camelCase keys', () => {
    const json = JSON.stringify([
      {
        name: 'Protein shake',
        servingGrams: 30,
        servingLabel: '1 scoop',
        kcal: '120 kcal',
        protein: 24,
        carbs: 3,
        fat: 1.5,
        fiber: 0,
        barcode: EAN,
        vitaminA: 90,
      },
    ]);
    const parsed = parseProductFile(json, { filename: 'products.json' });
    expect(parsed.format).toBe('json');
    expect(parsed.rejected).toBeEmpty();
    const product = parsed.rows[0];
    expect(product.line).toBe(1);
    expect(product.code).toBe(EAN);
    expect(product.input).toMatchObject({
      kcal: 400,
      p: 80,
      c: 10,
      f: 5,
      fiber: 0,
      sg: 30,
      sl: '1 scoop',
    });
    expect(product.input.micros).toEqual({ vitaminA: 300 });
    expect('sugar' in product.input).toBe(false);

    const wrapped = parseProductFile(
      JSON.stringify({
        products: [
          { name: 'Menu wrap', serving_grams: 250, kcal: 500, protein: 25, carbs: 50, fat: 20 },
        ],
      }),
      { filename: 'menu.json' }
    );
    expect(wrapped.rows).toHaveLength(1);
    expect(wrapped.rows[0].input).toMatchObject({ kcal: 200, sg: 250, sl: '250 g' });
  });

  test('rejects unreadable files with specific errors', () => {
    expectCode(() => parseProductFile('   '), 'empty');
    expectCode(() => parseProductFile('[{"name":"x"}]', { byteLength: MAX_PRODUCT_FILE_BYTES + 1 }), 'too-large');
    expectCode(() => parseProductFile('x'.repeat(MAX_PRODUCT_FILE_BYTES + 1)), 'too-large');
    expectCode(() => parseProductFile('{not json', { filename: 'products.json' }), 'bad-json');
    expectCode(() => parseProductFile('{"items": []}', { filename: 'products.json' }), 'invalid-format');
    expectCode(() => parseProductFile('[]', { filename: 'products.json' }), 'no-rows');
    expectCode(() => parseProductFile('name,kcal\nA,100\n'), 'no-columns');
    expectCode(() => parseProductFile('name,kcal,protein,carbs,fat\n'), 'no-rows');
    const many = `name,kcal,protein,carbs,fat\n${Array.from({ length: MAX_PRODUCT_ROWS + 1 }, (_, i) => `P${i},100,1,1,1`).join('\n')}`;
    expectCode(() => parseProductFile(many), 'too-many-rows');
  });

  test('collects row-specific reasons and still keeps valid rows', () => {
    const csv = `name,kcal,protein,carbs,fat,barcode,serving_grams
Good bar,200,10,20,5,,30
,100,1,1,1,,30
Bad kcal,abc,1,1,1,,30
Negative,-1,1,1,1,,30
Bad code,100,1,1,1,4006381333932,30
Bad serving,100,1,1,1,,0
Huge,500,1,1,1,,10
Too much protein,100,200,1,1,,30
`;
    const parsed = parseProductFile(csv);
    expect(parsed.rows.map((row) => row.name)).toEqual(['Good bar']);
    expect(parsed.rejected.map((row) => row.line)).toEqual([3, 4, 5, 6, 7, 8, 9]);
    const reasons = parsed.rejected.map((row) => row.reason).join('\n');
    expect(reasons).toContain('Name is required');
    expect(reasons).toContain('kcal is not a number');
    expect(reasons).toContain('kcal cannot be negative');
    expect(reasons).toContain('Barcode is not a valid 8, 12, 13 or 14 digit GTIN code');
    expect(reasons).toContain('serving_grams must be between 1 and 5000');
    expect(reasons).toContain('Energy is too high after converting to 100 g');
    expect(reasons).toContain('Protein is too high after converting to 100 g');
  });

  test('rejects non-object JSON items without losing the rest of the list', () => {
    const parsed = parseProductFile(
      JSON.stringify([
        { name: 'Good', kcal: 100, protein: 1, carbs: 1, fat: 1 },
        null,
        5,
      ]),
      { filename: 'products.json' }
    );
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.rejected.map((row) => row.line)).toEqual([2, 3]);
    expect(parsed.rejected[0].reason).toContain('object');
  });
});

describe('product import duplicates', () => {
  test('skips existing barcodes, existing custom foods and repeats in the file', () => {
    const csv = `name,barcode,serving_grams,kcal,protein,carbs,fat
Existing Bar,,30,100,1,1,1
Linked Code,${UPC},30,100,1,1,1
New Bar,${EAN},30,100,1,1,1
New Bar,,30,100,1,1,1
New Bar,,40,120,1,1,1
Other,${EAN},30,100,1,1,1
Plain,,30,100,1,1,1
`;
    const parsed = parseProductFile(csv);
    const plan = planProductImport(parsed, {
      customFoods: [{ name: 'existing bar', sg: 30 }],
      barcodes: [{ code: UPC_AS_EAN }],
    });

    expect(plan.format).toBe('csv');
    expect(plan.total).toBe(7);
    expect(plan.rejected).toBeEmpty();
    expect(plan.ready.map((row) => `${row.name}|${row.servingGrams}`)).toEqual([
      'New Bar|30',
      'New Bar|40',
      'Plain|30',
    ]);
    expect(plan.duplicates).toHaveLength(4);
    expect(plan.duplicates.map((entry) => entry.reason)).toEqual([
      'A custom food with this name and serving size already exists',
      'Barcode is already linked to a food',
      'Same name and serving size appears earlier in this file',
      'Barcode appears earlier in this file',
    ]);
  });

  test('does not treat starter foods as duplicates', () => {
    const parsed = parseProductFile(
      'name,kcal,protein,carbs,fat\nBanana,100,1,20,0.5\n'
    );
    const plan = planProductImport(parsed, { customFoods: [], barcodes: [] });
    expect(plan.ready).toHaveLength(1);
    expect(plan.duplicates).toBeEmpty();
  });
});

describe('product import batch store write', () => {
  test('imports the row limit in one commit', () => {
    hydrate(emptyState());
    const rows = Array.from(
      { length: MAX_PRODUCT_ROWS },
      (_, index) => `Product ${index},${100 + index},10,20,5`
    );
    const parsed = parseProductFile(`name,kcal,protein,carbs,fat\n${rows.join('\n')}\n`);
    const plan = planProductImport(parsed, {
      customFoods: getState().customFoods,
      barcodes: getState().barcodes,
    });
    let renders = 0;
    const unsubscribe = subscribe(() => renders++);
    const result = importCustomFoods(plan.ready.map((product) => ({ input: product.input })));
    unsubscribe();
    expect(result.foods).toHaveLength(MAX_PRODUCT_ROWS);
    expect(renders).toBe(1);
    expect(getState().customFoods).toHaveLength(MAX_PRODUCT_ROWS);
  });

  test('links barcodes in the same single commit', () => {
    hydrate(emptyState());
    const parsed = parseProductFile(
      `name,kcal,protein,carbs,fat,barcode,serving_grams\nBar,160,6,20,6,${EAN},40\n`
    );
    const plan = planProductImport(parsed, { customFoods: [], barcodes: [] });
    let commits = 0;
    const unsubscribe = subscribe(() => commits++);
    const result = importCustomFoods(
      plan.ready.map((product) => ({ input: product.input, code: product.code }))
    );
    unsubscribe();
    expect(result.linked).toBe(1);
    expect(commits).toBe(1);
    expect(lookupBarcode(EAN)?.name).toBe('Bar');
  });
});

describe('product import sheet', () => {
  test('previews a CSV, imports foods and links barcodes, then skips on a second try', () => {
    addCustomFood({ name: 'Existing bar', kcal: 100, p: 1, c: 1, f: 1, fiber: 0, sg: 30 });
    let imported = 0;
    openProductImportSheet({ onImported: () => imported++ });

    const panel = document.querySelector('.sheet--import');
    expect(panel?.textContent).toContain('Accepted columns');
    expect(panel?.textContent).toContain('serving_grams (default 100)');
    expect(panel?.textContent).toContain('does not upload it');

    const csv = [
      'name,barcode,serving_grams,kcal,protein,carbs,fat,fiber,calcium,sugar,sat_fat,sodium,vitamin_c',
      'Existing bar,,30,100,1,1,1,0,,,,,',
      `<b>Oat bar</b>,${EAN},40,160,6,20,6,3,260,,,,`,
      'Zero soda,,330,0,0,0,0,0,0,0,0,0,0,0',
      'Bad row,123,30,100,1,1,1,0,,,,,',
    ].join('\n');
    chooseFile(csv);
    const text = statusText();
    expect(text).toMatch(/2\s*products ready/);
    expect(text).toMatch(/1\s*duplicate/);
    expect(text).toMatch(/1\s*row skipped/);
    expect(text).toContain('Line 5 · Barcode is not a valid');
    const preview = document.querySelector('#product-status');
    expect(preview?.querySelector('.item__name b')).toBeNull();
    expect(preview?.querySelector('.item__name')?.textContent).toBe('<b>Oat bar</b>');

    const button = document.querySelector<HTMLButtonElement>('#product-import');
    expect(button?.disabled).toBe(false);
    expect(button?.textContent).toBe('Import 2 products');
    button?.click();

    expect(imported).toBe(1);
    expect(document.querySelector('dialog[open]')).toBeNull();
    expect(getState().customFoods).toHaveLength(3);
    expect(getState().customFoods.some((food) => food.name === 'Existing bar')).toBe(true);
    const oat = getState().customFoods.find((food) => food.name === '<b>Oat bar</b>');
    expect(oat).toBeDefined();
    expect(oat?.kcal).toBe(400);
    expect(oat?.p).toBe(15);
    expect(oat?.sg).toBe(40);
    expect(oat?.micros).toEqual({ calcium: 650 });
    expect('sugar' in (oat ?? {})).toBe(false);
    expect(lookupBarcode(EAN)?.name).toBe('<b>Oat bar</b>');
    const soda = getState().customFoods.find((food) => food.name === 'Zero soda');
    expect(soda?.kcal).toBe(0);
    expect(soda?.sugar).toBe(0);
    expect(soda?.satFat).toBe(0);
    expect(soda?.sodium).toBe(0);
    expect(soda?.sg).toBe(330);
    expect(soda?.micros).toEqual({ calcium: 0, vitaminC: 0 });
    expect(barcodeLinks().some((link) => link.code === EAN)).toBe(true);
    expect(document.querySelector('.toast')?.textContent).toContain('2 products imported');

    // The same file again has no new rows.
    openProductImportSheet({ onImported: () => imported++ });
    chooseFile(csv);
    expect(statusText()).toContain('No new products to import');
    expect(document.querySelector<HTMLButtonElement>('#product-import')?.disabled).toBe(true);
    expect(getState().customFoods).toHaveLength(3);
  });

  test('shows a readable error for a broken JSON file and keeps the sheet open', () => {
    openProductImportSheet();
    chooseFile('{oops', 'products.json');
    expect(statusText()).toContain('Could not import that file');
    expect(statusText()).toContain('JSON file could not be read');
    expect(document.querySelector('dialog[open]')).not.toBeNull();
  });

  test('refuses an oversized file before reading it', () => {
    openProductImportSheet();
    chooseFile('name,kcal,protein,carbs,fat\nA,1,1,1,1\n', 'big.csv', MAX_PRODUCT_FILE_BYTES + 1);
    expect(statusText()).toContain('larger than 2 MB');
    expect(document.querySelector<HTMLButtonElement>('#product-import')?.disabled).toBe(true);
  });
});

describe('added label nutrient columns', () => {
  test('reads the ten new columns with aliases and converts them per 100 g', () => {
    const csv = [
      'name,serving_grams,kcal,protein,carbs,fat,phosphorus,copper,manganese,selenium,vitamin_e,vitamin_k,thiamin,riboflavin,niacin,vitamin_b6',
      'Fortified flakes,50,180,6,30,2,150,0.3,1,10,3 mg,20,0.5,0.4,5,0.6',
    ].join('\n');
    const parsed = parseProductFile(csv, { filename: 'label.csv' });
    expect(parsed.rejected).toBeEmpty();
    expect(parsed.rows[0].input.micros).toEqual({
      phosphorus: 300,
      copper: 0.6,
      manganese: 2,
      selenium: 20,
      vitaminE: 6,
      vitaminK: 40,
      thiamin: 1,
      riboflavin: 0.8,
      niacin: 10,
      vitaminB6: 1.2,
    });
    // B-vitamin aliases also work and an explicit zero stays real.
    const aliased = parseProductFile(
      'name,kcal,protein,carbs,fat,vitamin_b1,vitamin_b2,vitamin_b3,vitamin_b_6\nBread,250,8,45,3,0,0.2,2,0',
      { filename: 'bread.csv' }
    );
    expect(aliased.rows[0].input.micros).toEqual({
      thiamin: 0,
      riboflavin: 0.2,
      niacin: 2,
      vitaminB6: 0,
    });
    // Values above the per-100 g ceiling for a new column are rejected the same way.
    const lastFive = parseProductFile(
      'name,kcal,protein,carbs,fat,vitamin_b5,biotin,choline,iodine,chloride\nSoup,80,4,10,2,0.5,2,30,15,300',
      { filename: 'soup.csv' }
    );
    expect(lastFive.rows[0].input.micros).toEqual({
      pantothenicAcid: 0.5,
      biotin: 2,
      choline: 30,
      iodine: 15,
      chloride: 300,
    });
    const tooHigh = parseProductFile(
      'name,kcal,protein,carbs,fat,selenium\nBar,200,5,20,8,99999',
      { filename: 'bar.csv' }
    );
    expect(tooHigh.rejected).toHaveLength(1);
    expect(tooHigh.rejected[0].reason).toContain('Selenium');
  });

  test('the import sheet lists the new columns in its accepted-columns copy', () => {
    openProductImportSheet();
    const copy = document.querySelector('.notice__body')?.textContent ?? '';
    expect(copy).toContain('Phosphorus (mg)');
    expect(copy).toContain('Selenium (µg)');
    expect(copy).toContain('Vitamin E (mg)');
    expect(copy).toContain('Thiamin (mg)');
    expect(copy).toContain('Vitamin B6 (mg)');
    expect(copy).toContain('25 extra vitamins and minerals');
    expect(copy).toContain('Pantothenic acid (mg)');
    expect(copy).toContain('Biotin (µg)');
    expect(copy).toContain('Choline (mg)');
    expect(copy).toContain('Iodine (µg)');
    expect(copy).toContain('Chloride (mg)');
  });
});
