/**
 * Import and export recipes as a local CSV or JSON file.
 *
 * Pure text in, resolved ingredient lists out: no DOM, no network and no
 * recipe fetch. An ingredient must match a starter food or a custom food by
 * id or exact name; recipes never contain other recipes. Unknown or invalid
 * ingredient rows are reported and skipped, never guessed.
 */
import { parseCsvRecords } from './csv';
import type { RecipeIngredient } from './recipes';

// Limits sit well above anything the app's own JSON export can hold within the
// 2 MB file ceiling, so an exported recipe book always imports back.
export const MAX_RECIPE_FILE_BYTES = 2 * 1024 * 1024;
export const MAX_RECIPE_IMPORT = 2_000;
export const MAX_RECIPE_INGREDIENT_ROWS = 5_000;
export const MAX_IMPORT_INGREDIENTS = 200;
const MAX_GRAMS = 5_000;

export type RecipeImportErrorCode =
  | 'empty'
  | 'too-large'
  | 'too-many-recipes'
  | 'too-many-rows'
  | 'invalid-format'
  | 'bad-json'
  | 'no-columns'
  | 'no-recipes';

export class RecipeImportError extends Error {
  code: RecipeImportErrorCode;

  constructor(code: RecipeImportErrorCode, message?: string) {
    const fallback =
      code === 'empty'
        ? 'That file is empty.'
        : code === 'too-large'
          ? 'That file is larger than 2 MB. Split it into smaller files and try again.'
          : code === 'too-many-recipes'
            ? `That file has more than ${MAX_RECIPE_IMPORT} recipes. Split it into smaller files and try again.`
            : code === 'too-many-rows'
              ? `That file has more than ${MAX_RECIPE_INGREDIENT_ROWS} ingredient rows. Split it into smaller files and try again.`
              : code === 'bad-json'
                ? 'That JSON file could not be read. Check the brackets and commas and try again.'
                : code === 'no-columns'
                  ? 'The CSV needs recipe, ingredient (or food_id) and grams columns.'
                  : code === 'no-recipes'
                    ? 'No recipes were found in that file.'
                    : 'That file is not a recipe CSV or JSON list Fuel can read.';
    super(message ?? fallback);
    this.name = 'RecipeImportError';
    this.code = code;
  }
}

export type RecipeSourceFormat = 'csv' | 'json';

export interface RawIngredient {
  line: number;
  foodId?: string;
  food?: string;
  /** Undefined when the file value is missing or not a number. */
  grams?: number;
}

export interface RawRecipe {
  /** Source line for a CSV file, or item number for a JSON list (1-based). */
  line: number;
  name: string;
  /** Null when omitted; invalid values reject the recipe during parsing. */
  servings: number | null;
  ingredients: RawIngredient[];
}

export interface RecipeRejection {
  line: number;
  name?: string;
  reason: string;
}

export interface ParsedRecipes {
  format: RecipeSourceFormat;
  recipes: RawRecipe[];
  /** Whole recipes rejected while reading the file. */
  rejectedRecipes: RecipeRejection[];
  /** Ingredient rows (CSV) rejected while reading the file. */
  rejectedRows: RecipeRejection[];
  /** Ingredient rows for CSV, recipe items for JSON (1-based item count). */
  total: number;
}

export interface RecipeFoodRef {
  id: string;
  name: string;
}

export interface ImportedRecipe {
  line: number;
  name: string;
  servings: number;
  ingredients: RecipeIngredient[];
  /** Total edible weight in grams. */
  grams: number;
}

export interface RecipeDuplicate {
  line: number;
  name: string;
  reason: string;
}

export interface RecipeImportPlan {
  format: RecipeSourceFormat;
  ready: ImportedRecipe[];
  duplicates: RecipeDuplicate[];
  /** Whole recipes that could not be used. */
  rejectedRecipes: RecipeRejection[];
  /** Ingredient rows for CSV or ingredients for JSON that were skipped. */
  rejectedRows: RecipeRejection[];
  /** Ingredient rows for CSV, recipe items for JSON. */
  total: number;
}

function normalise(value: string): string {
  return value
    .replace(/^\uFEFF/, '')
    .replace(/[µμ]/g, 'u')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const COLUMN_ALIASES: Record<string, readonly string[]> = {
  recipe: ['recipe', 'recipe name', 'dish'],
  servings: ['servings', 'serves'],
  ingredient: ['ingredient', 'food', 'food name', 'ingredient name', 'item'],
  foodId: ['food id', 'foodid', 'ingredient id'],
  grams: ['grams', 'gram', 'g', 'weight g', 'amount g', 'quantity g', 'grams g'],
};

function columnIndex(normalized: string[], key: keyof typeof COLUMN_ALIASES): number {
  const aliases = COLUMN_ALIASES[key];
  return normalized.findIndex((value) => aliases.includes(value));
}

function rawGrams(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value !== 'string' || value.trim() === '') return undefined;
  const parsed = Number(value.trim());
  return Number.isFinite(parsed) ? parsed : undefined;
}

function validName(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 80) return null;
  return trimmed;
}

interface ParsedServings {
  value: number | null;
  valid: boolean;
}

function parseServings(value: unknown): ParsedServings {
  if (value === undefined || value === null || value === '') return { value: null, valid: true };
  const parsed = typeof value === 'number' ? value : Number(String(value).trim());
  if (!Number.isFinite(parsed)) return { value: null, valid: false };
  const rounded = Math.round(parsed);
  if (rounded < 1 || rounded > 100) return { value: null, valid: false };
  return { value: rounded, valid: true };
}

function fileLooksJson(text: string, filename?: string): boolean {
  if (filename && /\.json$/i.test(filename)) return true;
  if (filename && /\.(csv|tsv|txt)$/i.test(filename)) return false;
  const first = text.replace(/^\uFEFF/, '').trimStart()[0];
  return first === '{' || first === '[';
}

function parseJsonRecipes(text: string): ParsedRecipes {
  let raw: unknown;
  try {
    raw = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    throw new RecipeImportError('bad-json');
  }
  let list: unknown;
  if (Array.isArray(raw)) list = raw;
  else if (raw && typeof raw === 'object' && Array.isArray((raw as { recipes?: unknown }).recipes)) {
    list = (raw as { recipes: unknown[] }).recipes;
  } else {
    throw new RecipeImportError('invalid-format');
  }
  const items = list as unknown[];
  if (!items.length) throw new RecipeImportError('no-recipes');
  if (items.length > MAX_RECIPE_IMPORT) throw new RecipeImportError('too-many-recipes');

  const recipes: RawRecipe[] = [];
  const rejectedRecipes: RecipeRejection[] = [];
  items.forEach((item, index) => {
    const line = index + 1;
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      rejectedRecipes.push({ line, reason: 'Item is not a recipe object.' });
      return;
    }
    const data = item as Record<string, unknown>;
    const name = validName(data.name);
    if (!name) {
      const rawName = typeof data.name === 'string' ? data.name.trim() : '';
      rejectedRecipes.push({
        line,
        ...(rawName ? { name: rawName.slice(0, 40) } : {}),
        reason: rawName
          ? 'Recipe name is longer than 80 characters.'
          : 'Recipe name is missing.',
      });
      return;
    }
    const servings = parseServings(data.servings);
    if (!servings.valid) {
      rejectedRecipes.push({ line, name, reason: 'Servings must be a number between 1 and 100.' });
      return;
    }
    if (!Array.isArray(data.ingredients) || !data.ingredients.length) {
      rejectedRecipes.push({ line, name, reason: 'Recipe has no ingredients.' });
      return;
    }
    if (data.ingredients.length > MAX_IMPORT_INGREDIENTS) {
      rejectedRecipes.push({
        line,
        name,
        reason: `Recipe has more than ${MAX_IMPORT_INGREDIENTS} ingredients.`,
      });
      return;
    }
    const ingredients: RawIngredient[] = data.ingredients.map((entry) => {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
        return { line };
      }
      const row = entry as Record<string, unknown>;
      const id = typeof row.foodId === 'string' ? row.foodId.trim() : '';
      const food = [row.food, row.ingredient, row.name]
        .find((value): value is string => typeof value === 'string' && value.trim() !== '')
        ?.trim();
      return { line, foodId: id || undefined, food, grams: rawGrams(row.grams) };
    });
    recipes.push({ line, name, servings: servings.value, ingredients });
  });
  return { format: 'json', recipes, rejectedRecipes, rejectedRows: [], total: items.length };
}

function parseCsvRecipeFile(text: string): ParsedRecipes {
  const records = parseCsvRecords(text);
  if (!records.length) throw new RecipeImportError('empty');
  const header = records[0].cells.map(normalise);
  const recipeCol = columnIndex(header, 'recipe');
  const servingsCol = columnIndex(header, 'servings');
  const ingredientCol = columnIndex(header, 'ingredient');
  const foodIdCol = columnIndex(header, 'foodId');
  const gramsCol = columnIndex(header, 'grams');
  if (recipeCol < 0 || gramsCol < 0 || (ingredientCol < 0 && foodIdCol < 0)) {
    throw new RecipeImportError('no-columns');
  }
  const dataRows = records.slice(1);
  if (!dataRows.length) throw new RecipeImportError('no-recipes');
  if (dataRows.length > MAX_RECIPE_INGREDIENT_ROWS) throw new RecipeImportError('too-many-rows');

  const cell = (cells: string[], index: number): string => (index >= 0 ? (cells[index] ?? '').trim() : '');
  const rejectedRecipes: RecipeRejection[] = [];
  const rejectedRows: RecipeRejection[] = [];
  const tooMany = `Recipe has more than ${MAX_IMPORT_INGREDIENTS} ingredients, so its rows were skipped.`;
  const groups = new Map<
    string,
    {
      line: number;
      name: string;
      servings: number | null;
      ingredients: RawIngredient[];
      rows: number[];
      dropped: boolean;
    }
  >();
  for (const record of dataRows) {
    const rawName = cell(record.cells, recipeCol);
    if (!rawName) {
      rejectedRows.push({ line: record.line, reason: 'Recipe name is missing.' });
      continue;
    }
    if (rawName.length > 80) {
      rejectedRows.push({
        line: record.line,
        name: rawName.slice(0, 40),
        reason: 'Recipe name is longer than 80 characters.',
      });
      continue;
    }
    const key = rawName.toLowerCase();
    const group = groups.get(key);
    if (group?.dropped) {
      rejectedRows.push({ line: record.line, name: rawName, reason: tooMany });
      continue;
    }
    const rowFoodId = cell(record.cells, foodIdCol);
    const rowIngredient = cell(record.cells, ingredientCol);
    if (!rowFoodId && !rowIngredient) {
      rejectedRows.push({ line: record.line, name: rawName, reason: 'Ingredient is missing.' });
      continue;
    }
    const grams = rawGrams(cell(record.cells, gramsCol));
    if (grams === undefined || grams <= 0 || Math.round(grams) < 1 || Math.round(grams) > MAX_GRAMS) {
      rejectedRows.push({
        line: record.line,
        name: rawName,
        reason: 'Grams must be a number between 1 and 5,000.',
      });
      continue;
    }
    const servings = parseServings(servingsCol >= 0 ? cell(record.cells, servingsCol) : '');
    if (!servings.valid) {
      rejectedRows.push({ line: record.line, name: rawName, reason: 'Servings must be a number between 1 and 100.' });
      continue;
    }
    if (group && servings.value !== null && group.servings !== null && group.servings !== servings.value) {
      rejectedRows.push({
        line: record.line,
        name: rawName,
        reason: 'Servings do not match earlier rows for this recipe.',
      });
      continue;
    }
    let active = group;
    if (!active) {
      if (groups.size >= MAX_RECIPE_IMPORT) throw new RecipeImportError('too-many-recipes');
      active = { line: record.line, name: rawName, servings: null, ingredients: [], rows: [], dropped: false };
      groups.set(key, active);
    }
    if (servings.value !== null && active.servings === null) active.servings = servings.value;
    if (active.ingredients.length >= MAX_IMPORT_INGREDIENTS) {
      active.dropped = true;
      rejectedRecipes.push({
        line: active.line,
        name: active.name,
        reason: `Recipe has more than ${MAX_IMPORT_INGREDIENTS} ingredients.`,
      });
      for (const line of active.rows) rejectedRows.push({ line, name: active.name, reason: tooMany });
      rejectedRows.push({ line: record.line, name: rawName, reason: tooMany });
      continue;
    }
    active.rows.push(record.line);
    active.ingredients.push({
      line: record.line,
      foodId: rowFoodId || undefined,
      food: rowIngredient || undefined,
      grams,
    });
  }
  const recipes: RawRecipe[] = [...groups.values()]
    .filter((group) => !group.dropped)
    .map((group) => ({
      line: group.line,
      name: group.name,
      servings: group.servings,
      ingredients: group.ingredients,
    }));
  return { format: 'csv', recipes, rejectedRecipes, rejectedRows, total: dataRows.length };
}

/**
 * Read a recipe CSV or JSON file. Throws RecipeImportError for a file that
 * cannot be read at all; individual bad recipes or rows come back listed.
 */
export function parseRecipeFile(
  text: string,
  options: { filename?: string; byteLength?: number } = {}
): ParsedRecipes {
  const bytes = options.byteLength ?? new TextEncoder().encode(text).length;
  if (bytes > MAX_RECIPE_FILE_BYTES) throw new RecipeImportError('too-large');
  const body = text.replace(/^\uFEFF/, '');
  if (!body.trim()) throw new RecipeImportError('empty');
  return fileLooksJson(body, options.filename) ? parseJsonRecipes(body) : parseCsvRecipeFile(body);
}

export interface RecipeImportContext {
  /** Starter and custom foods. Custom foods should come first so they win name ties. */
  foods: readonly RecipeFoodRef[];
  existingRecipes: ReadonlyArray<{ name: string }>;
}

/**
 * Resolve ingredients to local food ids and split the file into recipes that
 * are ready, duplicate names, and skipped recipes or ingredient rows.
 */
export function planRecipeImport(parsed: ParsedRecipes, context: RecipeImportContext): RecipeImportPlan {
  const byId = new Map<string, string>();
  const byName = new Map<string, string>();
  for (const food of context.foods) {
    const id = food.id.trim().toLowerCase();
    if (id && !byId.has(id)) byId.set(id, food.id);
    const name = food.name.trim().toLowerCase();
    if (name && !byName.has(name)) byName.set(name, food.id);
  }
  const existing = new Set(context.existingRecipes.map((recipe) => recipe.name.trim().toLowerCase()));
  const ready: ImportedRecipe[] = [];
  const duplicates: RecipeDuplicate[] = [];
  const rejectedRecipes: RecipeRejection[] = [...parsed.rejectedRecipes];
  const rejectedRows: RecipeRejection[] = [...parsed.rejectedRows];

  for (const raw of parsed.recipes) {
    const nameKey = raw.name.trim().toLowerCase();
    // Only names already saved are duplicates. Repeated names inside one file
    // stay separate recipes so a Fuel export with duplicate names round trips.
    if (existing.has(nameKey)) {
      duplicates.push({ line: raw.line, name: raw.name, reason: 'A recipe with this name already exists.' });
      continue;
    }
    const merged = new Map<string, number>();
    const order: string[] = [];
    const skipped: RecipeRejection[] = [];
    for (const item of raw.ingredients) {
      const label = item.food?.trim() || item.foodId?.trim() || 'Ingredient';
      if (!item.food && !item.foodId) {
        skipped.push({ line: item.line, name: raw.name, reason: 'Ingredient is missing.' });
        continue;
      }
      const grams = item.grams;
      if (grams === undefined || !Number.isFinite(grams) || Math.round(grams) < 1 || Math.round(grams) > MAX_GRAMS) {
        skipped.push({
          line: item.line,
          name: raw.name,
          reason: `Grams for "${label}" must be a number between 1 and 5,000.`,
        });
        continue;
      }
      let foodId = item.foodId ? byId.get(item.foodId.trim().toLowerCase()) : undefined;
      if (!foodId && item.food) foodId = byName.get(item.food.trim().toLowerCase());
      if (!foodId) {
        skipped.push({
          line: item.line,
          name: raw.name,
          reason: `No local food matches "${label}".`,
        });
        continue;
      }
      if (!merged.has(foodId)) order.push(foodId);
      merged.set(foodId, Math.min(MAX_GRAMS, (merged.get(foodId) ?? 0) + Math.round(grams)));
    }
    rejectedRows.push(...skipped);
    if (!merged.size) {
      rejectedRecipes.push({
        line: raw.line,
        name: raw.name,
        reason: skipped.length
          ? 'No ingredient matched a local food, so the recipe was skipped.'
          : 'Recipe has no ingredients.',
      });
      continue;
    }
    const ingredients = order.map((foodId) => ({ foodId, grams: merged.get(foodId) ?? 0 }));
    const grams = ingredients.reduce((sum, item) => sum + item.grams, 0);
    ready.push({
      line: raw.line,
      name: raw.name,
      servings: raw.servings ?? 1,
      ingredients,
      grams,
    });
  }

  rejectedRecipes.sort((a, b) => a.line - b.line);
  rejectedRows.sort((a, b) => a.line - b.line);
  return { format: parsed.format, ready, duplicates, rejectedRecipes, rejectedRows, total: parsed.total };
}

