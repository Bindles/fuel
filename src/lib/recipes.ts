/**
 * Recipes: a named list of ingredients with grams. Nutrition is derived, never
 * typed in, so a recipe stays correct when an ingredient's values change.
 * Pure functions only — the store owns persistence.
 */
import type { Food } from '../data/foods';
import { EXTRA_MICRO_KEYS, type ExtraMicros, type Macro } from './nutrition';

export interface RecipeIngredient {
  foodId: string;
  grams: number;
}

export interface Recipe {
  id: string;
  name: string;
  servings: number;
  ingredients: RecipeIngredient[];
  createdAt: number;
  /** `unknown` for legacy or imported recipes; only complete recipes are coachable. */
  restrictionTrust?: 'complete' | 'unknown';
}

export type FoodLookup = (id: string) => Food | undefined;

export interface RecipeNutrition {
  /** total edible weight */
  grams: number;
  /** raw totals for the whole recipe */
  total: Macro;
  /** rounded per 100 g, ready for a Food */
  per100: Macro;
  /** per-100 g extra vitamins and minerals, present only where every value is known */
  microsPer100: ExtraMicros;
}

function round(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

export function recipeServings(recipe: Pick<Recipe, 'servings'>): number {
  const value = Math.round(recipe.servings);
  return Number.isFinite(value) ? Math.min(100, Math.max(1, value)) : 1;
}

export function recipeNutrition(
  recipe: Pick<Recipe, 'ingredients' | 'servings'>,
  lookup: FoodLookup
): RecipeNutrition | null {
  let grams = 0;
  let kcal = 0;
  let p = 0;
  let c = 0;
  let f = 0;
  let fiber = 0;
  const micros: Partial<Record<(typeof EXTRA_MICRO_KEYS)[number], number>> = {};
  const microComplete = new Map(EXTRA_MICRO_KEYS.map((key) => [key, true]));

  for (const ingredient of recipe.ingredients) {
    const amount = ingredient.grams;
    if (!Number.isFinite(amount) || amount <= 0) continue;
    // Fail closed: a recipe with a missing ingredient is not the dish its name
    // promises. It must be repaired before it can be logged or suggested.
    const food = lookup(ingredient.foodId);
    if (!food) return null;
    const k = amount / 100;
    grams += amount;
    kcal += food.kcal * k;
    p += food.p * k;
    c += food.c * k;
    f += food.f * k;
    fiber += food.fiber * k;
    for (const key of EXTRA_MICRO_KEYS) {
      const value = food.micros?.[key];
      if (typeof value === 'number' && Number.isFinite(value)) {
        micros[key] = (micros[key] ?? 0) + value * k;
      } else {
        // One ingredient without a value makes the recipe total unknown for
        // that nutrient, never a lower number that looks complete.
        microComplete.set(key, false);
      }
    }
  }

  if (grams <= 0) return null;

  const microsPer100: ExtraMicros = {};
  for (const key of EXTRA_MICRO_KEYS) {
    const value = micros[key];
    if (microComplete.get(key) && typeof value === 'number' && Number.isFinite(value) && value > 0) {
      microsPer100[key] = round((value / grams) * 100, 2);
    }
  }

  return {
    grams,
    total: { kcal, p, c, f, fiber },
    per100: {
      kcal: round((kcal / grams) * 100, 2),
      p: round((p / grams) * 100, 2),
      c: round((c / grams) * 100, 2),
      f: round((f / grams) * 100, 2),
      fiber: round((fiber / grams) * 100, 2),
    },
    microsPer100,
  };
}

/**
 * A recipe as a loggable Food: per-100 g values, with one default serving.
 * Returning null means it has an unresolved ingredient and cannot be logged.
 */
export function recipeFood(recipe: Recipe, lookup: FoodLookup): Food | null {
  const nutrition = recipeNutrition(recipe, lookup);
  if (!nutrition) return null;
  const servings = recipeServings(recipe);
  const servingGrams = nutrition.grams / servings;

  return {
    id: recipe.id,
    name: recipe.name,
    kcal: nutrition.per100.kcal,
    p: nutrition.per100.p,
    c: nutrition.per100.c,
    f: nutrition.per100.f,
    fiber: nutrition.per100.fiber,
    ...(Object.keys(nutrition.microsPer100).length ? { micros: nutrition.microsPer100 } : {}),
    sg: Math.max(1, Math.round(servingGrams)),
    sl: servings === 1 ? '1 batch' : '1 serving',
    cat: 'recipes',
  };
}