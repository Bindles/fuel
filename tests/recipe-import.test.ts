import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import {
  MAX_IMPORT_INGREDIENTS,
  MAX_RECIPE_FILE_BYTES,
  MAX_RECIPE_IMPORT,
  MAX_RECIPE_INGREDIENT_ROWS,
  parseRecipeFile,
  planRecipeImport,
  RecipeImportError,
} from '../src/lib/recipe-import';
import { recipeExportJson } from '../src/lib/recipe-export';
import { renderSettings } from '../src/views/settings';
import {
  addCustomFood,
  addRecipe,
  emptyState,
  getState,
  hydrate,
  importRecipes,
  recipeImportFoods,
  recipesAsFoods,
  subscribe,
} from '../src/lib/store';
import { openRecipeImportSheet } from '../src/ui/sheets/recipe-import';

let window: Window;
let originalFileReader: unknown;

function expectCode(run: () => unknown, code: RecipeImportError['code']): void {
  try {
    run();
    throw new Error('expected a RecipeImportError');
  } catch (error) {
    expect(error).toBeInstanceOf(RecipeImportError);
    expect((error as RecipeImportError).code).toBe(code);
  }
}

function context(existingRecipes: Array<{ name: string }> = []) {
  return { foods: recipeImportFoods(), existingRecipes };
}

describe('recipe CSV parsing and planning', () => {
  beforeEach(() => {
    hydrate(emptyState());
  });

  test('groups rows by recipe, merges foods and reports skipped rows', () => {
    const granola = addCustomFood({ name: 'House granola', kcal: 400, p: 10, c: 60, f: 15, fiber: 6, sg: 45 });
    const csv = [
      'Recipe,Servings,Ingredient,Grams',
      'Breakfast bowl,2,Banana,100',
      'Breakfast bowl,,banana,50',
      'Breakfast bowl,,"Oats, dry",40',
      'Smoothie,1,Peanut butter,200',
      'Smoothie,1,House granola,30',
      'Smoothie,1,Unicorn dust,10',
      'Bad grams,1,Banana,0',
      'Bad grams,1,Banana,abc',
      'No food,1,,50',
      'Wrong servings,4,Banana,50',
      'Wrong servings,2,Banana,50',
      'Too many servings,101,Banana,50',
      'Existing,1,Banana,50',
    ].join('\n');
    const parsed = parseRecipeFile(csv, { filename: 'recipes.csv' });
    expect(parsed.format).toBe('csv');
    expect(parsed.total).toBe(13);
    const plan = planRecipeImport(parsed, context([{ name: 'existing' }]));

    expect(plan.ready.map((recipe) => recipe.name)).toEqual(['Breakfast bowl', 'Smoothie', 'Wrong servings']);
    const bowl = plan.ready[0];
    expect(bowl.servings).toBe(2);
    expect(bowl.grams).toBe(190);
    expect(bowl.ingredients).toEqual([
      { foodId: 'banana', grams: 150 },
      { foodId: 'oats-dry', grams: 40 },
    ]);
    const smoothie = plan.ready[1];
    expect(smoothie.ingredients).toEqual([
      { foodId: 'peanut-butter', grams: 200 },
      { foodId: granola.id, grams: 30 },
    ]);
    expect(smoothie.grams).toBe(230);
    expect(plan.ready[2]).toMatchObject({ name: 'Wrong servings', servings: 4 });

    expect(plan.duplicates).toEqual([
      { line: 14, name: 'Existing', reason: 'A recipe with this name already exists.' },
    ]);
    const reasons = plan.rejectedRows.map((entry) => `${entry.line}:${entry.reason}`);
    expect(reasons).toContain('8:Grams must be a number between 1 and 5,000.');
    expect(reasons).toContain('9:Grams must be a number between 1 and 5,000.');
    expect(reasons).toContain('10:Ingredient is missing.');
    expect(reasons).toContain('12:Servings do not match earlier rows for this recipe.');
    expect(reasons).toContain('13:Servings must be a number between 1 and 100.');
    expect(reasons).toContain('7:No local food matches "Unicorn dust".');
    expect(plan.rejectedRows.find((entry) => entry.line === 12)?.name).toBe('Wrong servings');
    expect(plan.rejectedRecipes).toEqual([]);
    expect(plan.total).toBe(13);
  });

  test('accepts aliases, semicolons and food_id resolution', () => {
    const csv = [
      'recipe name;serves;food_id;ingredient;amount g',
      'Toast;2;banana;;60',
      'Toast;;;Peanut butter;20',
      'Toast;;;unknown spread;10',
    ].join('\n');
    const parsed = parseRecipeFile(csv, { filename: 'toast.csv' });
    expect(parsed.format).toBe('csv');
    const plan = planRecipeImport(parsed, context());
    expect(plan.ready).toHaveLength(1);
    expect(plan.ready[0]).toMatchObject({ name: 'Toast', servings: 2, grams: 80 });
    expect(plan.ready[0].ingredients).toEqual([
      { foodId: 'banana', grams: 60 },
      { foodId: 'peanut-butter', grams: 20 },
    ]);
    expect(plan.rejectedRows).toHaveLength(1);
    expect(plan.rejectedRows[0].reason).toContain('No local food matches "unknown spread"');
    expect(plan.rejectedRecipes).toEqual([]);
  });

  test('counts every row of a recipe dropped for too many ingredients', () => {
    const header = 'recipe,ingredient,grams';
    const giant = Array.from({ length: MAX_IMPORT_INGREDIENTS + 1 }, (_, i) => `Giant,Banana,${i + 1}`);
    const csv = [header, ...giant, 'Small,Banana,10'].join('\n');
    const plan = planRecipeImport(parseRecipeFile(csv), context());
    expect(plan.ready.map((recipe) => recipe.name)).toEqual(['Small']);
    expect(plan.total).toBe(MAX_IMPORT_INGREDIENTS + 2);
    expect(plan.rejectedRecipes).toEqual([
      { line: 2, name: 'Giant', reason: `Recipe has more than ${MAX_IMPORT_INGREDIENTS} ingredients.` },
    ]);
    expect(plan.rejectedRows).toHaveLength(MAX_IMPORT_INGREDIENTS + 1);
    expect(plan.rejectedRows.every((entry) => entry.name === 'Giant')).toBe(true);
    expect(plan.rejectedRows[0].line).toBe(2);
    expect(plan.rejectedRows[plan.rejectedRows.length - 1].line).toBe(MAX_IMPORT_INGREDIENTS + 2);
  });

  test('rejects a CSV with missing columns, no data rows or too many rows', () => {
    expectCode(() => parseRecipeFile('recipe,grams\nA,100\n'), 'no-columns');
    expectCode(() => parseRecipeFile('recipe,ingredient,grams\n'), 'no-recipes');
    const header = 'recipe,ingredient,grams';
    const rows = Array.from({ length: MAX_RECIPE_INGREDIENT_ROWS + 1 }, (_, i) => `R,banana,${i + 1}`);
    expectCode(() => parseRecipeFile([header, ...rows].join('\n')), 'too-many-rows');
    expectCode(() => parseRecipeFile(''), 'empty');
    expectCode(() => parseRecipeFile('recipe,ingredient,grams\nA,banana,10', { byteLength: MAX_RECIPE_FILE_BYTES + 1 }), 'too-large');
  });
});

describe('recipe JSON parsing and planning', () => {
  test('resolves foodId and food names, skips bad ingredients and lists counts', () => {
    const json = JSON.stringify({
      app: 'fuel',
      kind: 'recipes',
      version: 1,
      recipes: [
        {
          name: 'Porridge',
          servings: 1,
          ingredients: [
            { foodId: 'oats-dry', grams: 60 },
            { food: 'banana', grams: '80' },
            { foodId: 'gone-id', food: 'Milk, whole', grams: 150 },
            { food: 'Mystery', grams: 20 },
            { food: 'Banana', grams: 0 },
          ],
        },
        { name: 'Porridge', servings: 2, ingredients: [{ food: 'Banana', grams: 50 }] },
        { name: 'Empty plate', servings: 1, ingredients: [{ food: 'Mystery', grams: 30 }] },
        { name: '', ingredients: [{ food: 'Banana', grams: 30 }] },
        { name: 'No ingredients', servings: 1, ingredients: [] },
        { name: 'Bad servings', servings: 140, ingredients: [{ food: 'Banana', grams: 30 }] },
        {
          name: 'Too many',
          ingredients: Array.from({ length: MAX_IMPORT_INGREDIENTS + 1 }, () => ({ food: 'Banana', grams: 10 })),
        },
        'not a recipe',
      ],
    });
    const parsed = parseRecipeFile(json, { filename: 'recipes.json' });
    expect(parsed.format).toBe('json');
    expect(parsed.total).toBe(8);
    const plan = planRecipeImport(parsed, context());

    // Two recipes share the name Porridge: both import so an export round trips.
    expect(plan.ready).toHaveLength(2);
    const porridge = plan.ready[0];
    expect(porridge.servings).toBe(1);
    expect(porridge.grams).toBe(290);
    expect(porridge.ingredients).toEqual([
      { foodId: 'oats-dry', grams: 60 },
      { foodId: 'banana', grams: 80 },
      { foodId: 'milk-whole', grams: 150 },
    ]);
    expect(plan.ready[1]).toMatchObject({ name: 'Porridge', servings: 2, grams: 50 });
    expect(plan.duplicates).toEqual([]);
    const rejectedRowsText = plan.rejectedRows.map((entry) => `${entry.line}:${entry.reason}`);
    expect(rejectedRowsText).toContain('1:No local food matches "Mystery".');
    expect(rejectedRowsText).toContain('1:Grams for "Banana" must be a number between 1 and 5,000.');
    expect(rejectedRowsText).toContain('3:No local food matches "Mystery".');
    expect(rejectedRowsText).toHaveLength(3);
    const rejectedRecipesText = plan.rejectedRecipes.map((entry) => `${entry.line}:${entry.reason}`);
    expect(rejectedRecipesText).toContain('3:No ingredient matched a local food, so the recipe was skipped.');
    expect(rejectedRecipesText).toContain('4:Recipe name is missing.');
    expect(rejectedRecipesText).toContain('5:Recipe has no ingredients.');
    expect(rejectedRecipesText).toContain('6:Servings must be a number between 1 and 100.');
    expect(rejectedRecipesText).toContain(`7:Recipe has more than ${MAX_IMPORT_INGREDIENTS} ingredients.`);
    expect(rejectedRecipesText).toContain('8:Item is not a recipe object.');
    expect(rejectedRecipesText).toHaveLength(6);

    // A name that already exists is the only kind of duplicate.
    const again = planRecipeImport(parsed, context([{ name: 'porridge' }]));
    expect(again.ready).toEqual([]);
    expect(again.duplicates.map((entry) => entry.name)).toEqual(['Porridge', 'Porridge']);
  });

  test('accepts a top-level array and rejects broken or wrong-shaped JSON', () => {
    const parsed = parseRecipeFile('[{"name":"Quick","ingredients":[{"food":"Banana","grams":100}]}]', {
      filename: 'quick.json',
    });
    const plan = planRecipeImport(parsed, context());
    expect(plan.ready).toMatchObject([{ name: 'Quick', servings: 1, grams: 100 }]);

    expectCode(() => parseRecipeFile('{oops', { filename: 'x.json' }), 'bad-json');
    expectCode(() => parseRecipeFile('{"items": []}', { filename: 'x.json' }), 'invalid-format');
    expectCode(() => parseRecipeFile('{"recipes": []}', { filename: 'x.json' }), 'no-recipes');
    const many = JSON.stringify(
      Array.from({ length: MAX_RECIPE_IMPORT + 1 }, (_, i) => ({
        name: `R${i}`,
        ingredients: [{ food: 'Banana', grams: 10 }],
      }))
    );
    expectCode(() => parseRecipeFile(many, { filename: 'many.json' }), 'too-many-recipes');
  });
});

describe('recipe export round trip', () => {
  beforeEach(() => {
    hydrate(emptyState());
  });

  test('exports portable JSON without coach trust and imports it back', () => {
    const granola = addCustomFood({ name: 'House granola', kcal: 400, p: 10, c: 60, f: 15, fiber: 6, sg: 45 });
    const added = addRecipe({
      name: 'Breakfast bowl',
      servings: 2,
      ingredients: [
        { foodId: 'banana', grams: 150 },
        { foodId: granola.id, grams: 30 },
      ],
    });
    expect(added?.restrictionTrust).toBeDefined();
    const exported = recipeExportJson(getState().recipes, (id) => recipeImportFoods().find((food) => food.id === id)?.name);
    const payload = JSON.parse(exported);
    expect(payload.kind).toBe('recipes');
    expect(payload.recipes[0]).toEqual({
      name: 'Breakfast bowl',
      servings: 2,
      ingredients: [
        { foodId: 'banana', food: 'Banana', grams: 150 },
        { foodId: granola.id, food: 'House granola', grams: 30 },
      ],
    });
    expect(exported).not.toContain('restrictionTrust');

    // Same foods on this device: the whole recipe is ready with no skips.
    const same = planRecipeImport(parseRecipeFile(exported, { filename: 'fuel-recipes.json' }), context());
    expect(same.ready).toHaveLength(1);
    expect(same.ready[0]).toMatchObject({
      name: 'Breakfast bowl',
      servings: 2,
      grams: 180,
      ingredients: [
        { foodId: 'banana', grams: 150 },
        { foodId: granola.id, grams: 30 },
      ],
    });
    expect(same.rejectedRecipes).toEqual([]);
    expect(same.rejectedRows).toEqual([]);

    // Another device without the custom food keeps the banana and lists the gap.
    hydrate(emptyState());
    const other = planRecipeImport(parseRecipeFile(exported, { filename: 'fuel-recipes.json' }), context());
    expect(other.ready).toHaveLength(1);
    expect(other.ready[0].ingredients).toEqual([{ foodId: 'banana', grams: 150 }]);
    expect(other.rejectedRows).toMatchObject([
      { line: 1, name: 'Breakfast bowl', reason: 'No local food matches "House granola".' },
    ]);
    expect(other.rejectedRecipes).toEqual([]);

    // A starter food renamed on the other device still matches by foodId.
    const renamed = planRecipeImport(parseRecipeFile(exported, { filename: 'fuel-recipes.json' }), {
      foods: [{ id: 'banana', name: 'Bananas' }],
      existingRecipes: [],
    });
    expect(renamed.ready[0].ingredients).toEqual([{ foodId: 'banana', grams: 150 }]);
  });

  test('a large export with repeated names and a 60-ingredient recipe imports back whole', () => {
    const foods = recipeImportFoods();
    const ingredientsOf = (count: number) => foods.slice(0, count).map((food) => ({ foodId: food.id, grams: 10 }));
    const recipes = [
      ...Array.from({ length: 201 }, (_, i) => ({
        id: `recipe-many-${i}`,
        name: `Recipe ${i}`,
        servings: 1,
        ingredients: [{ foodId: 'banana', grams: 10 }],
        createdAt: i,
      })),
      { id: 'recipe-twin-a', name: 'Twin', servings: 1, ingredients: ingredientsOf(1), createdAt: 0 },
      { id: 'recipe-twin-b', name: 'Twin', servings: 2, ingredients: ingredientsOf(2), createdAt: 0 },
      { id: 'recipe-big', name: 'Big bowl', servings: 1, ingredients: ingredientsOf(60), createdAt: 0 },
    ];
    hydrate({ ...emptyState(), recipes });
    expect(getState().recipes).toHaveLength(204);
    const exported = recipeExportJson(getState().recipes, (id) => recipeImportFoods().find((food) => food.id === id)?.name);
    expect(exported.length).toBeLessThan(MAX_RECIPE_FILE_BYTES);
    const parsed = parseRecipeFile(exported, { filename: 'fuel-recipes.json' });
    const plan = planRecipeImport(parsed, context());
    expect(plan.ready).toHaveLength(204);
    expect(plan.duplicates).toEqual([]);
    expect(plan.rejectedRows).toEqual([]);
    expect(plan.rejectedRecipes).toEqual([]);
    expect(plan.ready.find((recipe) => recipe.name === 'Big bowl')?.ingredients).toHaveLength(60);

    // Load the export into a fresh recipe book: nothing is lost, duplicates included.
    hydrate(emptyState());
    expect(importRecipes(plan.ready)).toEqual({ added: 204 });
    const saved = getState().recipes;
    expect(saved).toHaveLength(204);
    expect(saved.filter((recipe) => recipe.name === 'Twin')).toHaveLength(2);
    expect(saved.find((recipe) => recipe.name === 'Big bowl')?.ingredients).toHaveLength(60);

    // Importing the same file again skips every name and adds nothing.
    const later = planRecipeImport(parsed, context(getState().recipes));
    expect(later.ready).toEqual([]);
    expect(later.duplicates).toHaveLength(204);
    expect(importRecipes(later.ready)).toEqual({ added: 0 });
    expect(getState().recipes).toHaveLength(204);
  });
});

describe('importRecipes store action', () => {
  beforeEach(() => {
    hydrate(emptyState());
  });

  test('adds ready recipes in one commit with unknown trust and skips repeats or gaps', () => {
    addRecipe({ name: 'Existing', servings: 1, ingredients: [{ foodId: 'banana', grams: 100 }] });
    let commits = 0;
    const unsubscribe = subscribe(() => commits++);
    const result = importRecipes([
      {
        name: 'Imported bowl',
        servings: 2,
        ingredients: [
          { foodId: 'banana', grams: 100 },
          { foodId: 'banana', grams: 50 },
          { foodId: 'missing-food', grams: 20 },
        ],
      },
      { name: 'existing', servings: 1, ingredients: [{ foodId: 'banana', grams: 40 }] },
      { name: 'Nothing local', servings: 1, ingredients: [{ foodId: 'missing-food', grams: 20 }] },
    ]);
    unsubscribe();
    expect(result).toEqual({ added: 1 });
    expect(commits).toBe(1);
    const imported = getState().recipes.find((recipe) => recipe.name === 'Imported bowl');
    expect(imported).toBeDefined();
    expect(imported?.servings).toBe(2);
    expect(imported?.ingredients).toEqual([{ foodId: 'banana', grams: 150 }]);
    expect(imported?.restrictionTrust).toBe('unknown');
    expect(imported?.id.startsWith('recipe-')).toBe(true);
    expect(getState().recipes).toHaveLength(2);
    // The imported recipe is loggable as a food right away.
    expect(recipesAsFoods().some((food) => food.name === 'Imported bowl')).toBe(true);

    expect(importRecipes([{ name: 'Imported bowl', servings: 1, ingredients: [{ foodId: 'banana', grams: 10 }] }])).toEqual({
      added: 0,
    });
    expect(getState().recipes).toHaveLength(2);
  });

  test('keeps repeated names inside one batch and skips them in later batches', () => {
    const result = importRecipes([
      { name: 'Same name', servings: 1, ingredients: [{ foodId: 'banana', grams: 10 }] },
      { name: 'Same name', servings: 2, ingredients: [{ foodId: 'banana', grams: 20 }] },
    ]);
    expect(result).toEqual({ added: 2 });
    expect(getState().recipes.filter((recipe) => recipe.name === 'Same name')).toHaveLength(2);
    expect(importRecipes([{ name: 'same name', servings: 1, ingredients: [{ foodId: 'banana', grams: 10 }] }])).toEqual({
      added: 0,
    });
    expect(getState().recipes).toHaveLength(2);
  });
});

/* ------------------------------------------------------------------ sheet -- */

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

function chooseFile(text: string, name = 'recipes.csv', size = text.length): void {
  const input = document.querySelector<HTMLInputElement>('#recipe-file');
  if (!input) throw new Error('Missing recipe file input');
  const file: FakeFile = { name, size, text };
  Object.defineProperty(input, 'files', { configurable: true, value: [file] });
  input.dispatchEvent(new window.Event('change'));
}

function statusText(): string {
  const status = document.querySelector('#recipe-status');
  if (!status) throw new Error('Missing recipe status');
  return status.textContent ?? '';
}

describe('recipe import sheet', () => {
  beforeEach(() => {
    installDom();
    hydrate(emptyState());
  });

  afterEach(() => {
    document.querySelectorAll('dialog').forEach((dialog) => dialog.remove());
    window.close();
  });

  test('previews a CSV, imports recipes, and skips them on a second try', () => {
    addCustomFood({ name: 'House granola', kcal: 400, p: 10, c: 60, f: 15, fiber: 6, sg: 45 });
    addRecipe({ name: 'Existing', servings: 1, ingredients: [{ foodId: 'banana', grams: 100 }] });
    let imported = 0;
    openRecipeImportSheet({ onImported: () => imported++ });

    const panel = document.querySelector('.sheet--import');
    expect(panel?.textContent).toContain('Accepted formats');
    expect(panel?.textContent).toContain('Up to 2,000 recipes, 200 ingredients each, 5,000 CSV rows and 2 MB.');
    expect(panel?.textContent).toContain('one row per ingredient');
    expect(panel?.textContent).toContain('does not upload it');

    const csv = [
      'recipe,servings,ingredient,grams',
      'Breakfast bowl,2,Banana,100',
      'Breakfast bowl,,House granola,30',
      'Breakfast bowl,,Unicorn dust,10',
      'Existing,1,Banana,50',
      'Bad row,1,Banana,0',
    ].join('\n');
    chooseFile(csv);
    const text = statusText();
    expect(text).toMatch(/1\s*recipe ready/);
    expect(text).toMatch(/1\s*duplicate/);
    expect(text).toMatch(/0\s*recipes skipped/);
    expect(text).toMatch(/2\s*rows skipped/);
    expect(text).toMatch(/5\s*rows in file/);
    expect(text).toContain('Recipes and rows that could not be used');
    expect(text).toContain('Line 5 · A recipe with this name already exists.');
    expect(text).toContain('Line 4 · No local food matches "Unicorn dust".');
    expect(text).toContain('Line 6 · Grams must be a number between 1 and 5,000.');
    expect(text).toContain('2 ingredients · 130 g · serves 2');

    const button = document.querySelector<HTMLButtonElement>('#recipe-import');
    expect(button?.disabled).toBe(false);
    expect(button?.textContent).toBe('Import 1 recipe');
    button?.click();

    expect(imported).toBe(1);
    expect(document.querySelector('dialog[open]')).toBeNull();
    expect(getState().recipes).toHaveLength(2);
    const bowl = getState().recipes.find((recipe) => recipe.name === 'Breakfast bowl');
    expect(bowl?.servings).toBe(2);
    expect(bowl?.ingredients).toHaveLength(2);
    expect(bowl?.restrictionTrust).toBe('unknown');
    expect(document.querySelector('.toast')?.textContent).toContain('1 recipe imported · 3 skipped');

    // The same file again has nothing new.
    openRecipeImportSheet({ onImported: () => imported++ });
    chooseFile(csv);
    expect(statusText()).toContain('No new recipes to import');
    expect(document.querySelector<HTMLButtonElement>('#recipe-import')?.disabled).toBe(true);
    expect(getState().recipes).toHaveLength(2);
  });

  test('imports a JSON file and shows a readable error for a broken one', () => {
    openRecipeImportSheet();
    chooseFile(
      JSON.stringify({
        recipes: [{ name: 'Porridge', servings: 1, ingredients: [{ food: 'Oats, dry', grams: 60 }] }],
      }),
      'recipes.json'
    );
    expect(statusText()).toMatch(/1\s*recipe ready/);
    document.querySelector<HTMLButtonElement>('#recipe-import')?.click();
    expect(getState().recipes[0]).toMatchObject({ name: 'Porridge', servings: 1 });
    expect(getState().recipes[0].ingredients).toEqual([{ foodId: 'oats-dry', grams: 60 }]);

    openRecipeImportSheet();
    chooseFile('{oops', 'recipes.json');
    expect(statusText()).toContain('Could not import that file');
    expect(statusText()).toContain('JSON file could not be read');
    expect(document.querySelector('dialog[open]')).not.toBeNull();
  });

  test('refuses an oversized file before reading it', () => {
    openRecipeImportSheet();
    chooseFile('recipe,ingredient,grams\nA,Banana,10\n', 'big.csv', MAX_RECIPE_FILE_BYTES + 1);
    expect(statusText()).toContain('larger than 2 MB');
    expect(document.querySelector<HTMLButtonElement>('#recipe-import')?.disabled).toBe(true);
  });

  test('shows a dropped oversized recipe as one skipped recipe and every skipped row', () => {
    openRecipeImportSheet();
    const giant = Array.from({ length: MAX_IMPORT_INGREDIENTS + 1 }, (_, i) => `Giant,Banana,${i + 1}`);
    chooseFile(['recipe,ingredient,grams', ...giant, 'Small,Banana,10'].join('\n'));
    const text = statusText();
    expect(text).toMatch(/1\s*recipe ready/);
    expect(text).toMatch(/1\s*recipe skipped/);
    expect(text).toMatch(/201\s*rows skipped/);
    expect(text).toMatch(/202\s*rows in file/);
    expect(text).toContain('Line 2 · Recipe has more than 200 ingredients.');
    expect(text).toContain('Plus 198 more skipped rows.');
  });
});

/* --------------------------------------------------------------- settings -- */

describe('Settings recipe file buttons', () => {
  beforeEach(() => {
    installDom();
    hydrate(emptyState());
  });

  afterEach(() => {
    document.querySelectorAll('dialog').forEach((dialog) => dialog.remove());
    document.querySelectorAll('.toast').forEach((node) => node.remove());
    window.close();
  });

  test('shows both buttons, mentions recipe files, exports a file and opens the import sheet', () => {
    addRecipe({ name: 'Bowl', servings: 1, ingredients: [{ foodId: 'banana', grams: 100 }] });
    const host = document.createElement('div');
    document.body.append(host);
    renderSettings(host);
    const data = host.querySelector('[aria-label="Data"]');
    expect(data?.textContent).toContain('recipe CSV or JSON file');
    const importButton = host.querySelector<HTMLButtonElement>('#import-recipes');
    const exportButton = host.querySelector<HTMLButtonElement>('#export-recipes');
    expect(importButton?.textContent).toContain('Import recipes');
    expect(exportButton?.textContent).toContain('Export recipes');

    let downloaded = '';
    const proto = window.HTMLAnchorElement.prototype;
    const originalClick = proto.click;
    proto.click = function (this: HTMLAnchorElement) {
      downloaded = this.download;
    };
    try {
      exportButton?.click();
    } finally {
      proto.click = originalClick;
    }
    expect(downloaded).toMatch(/^fuel-recipes-\d{4}-\d{2}-\d{2}\.json$/);
    expect(document.querySelector('.toast')?.textContent).toContain('Recipes exported');

    importButton?.click();
    expect(document.querySelector('.sheet--import')?.textContent).toContain('Import recipes');
    host.remove();
  });
});
