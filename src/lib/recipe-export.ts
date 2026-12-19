/** Portable recipe file. Kept separate from recipe import so the export path stays small. */
import { recipeServings, type Recipe } from './recipes';

/**
 * Portable recipe file for moving recipes between devices. Coach trust stays
 * on the device that confirmed it and is never written here. The food name
 * lets another device match a starter food by name when a custom id is absent.
 */
export function recipeExportJson(
  recipes: readonly Recipe[],
  nameOf: (foodId: string) => string | undefined
): string {
  const payload = {
    app: 'fuel',
    kind: 'recipes',
    version: 1,
    recipes: recipes.map((recipe) => ({
      name: recipe.name,
      servings: recipeServings(recipe),
      ingredients: recipe.ingredients.map((ingredient) => ({
        foodId: ingredient.foodId,
        food: nameOf(ingredient.foodId) ?? '',
        grams: ingredient.grams,
      })),
    })),
  };
  return JSON.stringify(payload, null, 2);
}
