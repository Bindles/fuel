import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { scaleFood } from '../src/lib/nutrition';
import {
  addCustomFood,
  addPlannedMeal,
  emptyState,
  findFood,
  getState,
  hydrate,
  logPlannedDay,
  logPlannedMeal,
  mergeState,
  migrate,
  plannedFood,
  plannedFor,
  removeCustomFood,
  removeRecipe,
  shoppingList,
} from '../src/lib/store';
import { openPlanSheet } from '../src/ui/sheets/plan';
import { renderPlan } from '../src/views/plan';

let window: Window;

const RECIPE = {
  id: 'recipe-bowl',
  name: 'Banana bowl',
  servings: 2,
  ingredients: [{ foodId: 'banana', grams: 100 }],
  createdAt: 0,
};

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
}

function seedRecipe(): void {
  hydrate({ recipes: [RECIPE] });
}

beforeEach(() => {
  installDom();
  hydrate(emptyState());
});

afterEach(() => {
  document.querySelectorAll('dialog').forEach((dialog) => dialog.remove());
  window.close();
});

describe('planning a single food', () => {
  test('stores a food plan, resolves it with its serving grams and clamps servings', () => {
    hydrate(emptyState());
    const banana = findFood('banana')!;
    expect(addPlannedMeal('2026-12-01', 'breakfast', 'banana', 2)).toBe(true);
    const rows = plannedFor('2026-12-01');
    expect(rows).toHaveLength(1);
    expect(rows[0].foodId).toBe('banana');
    expect(rows[0].recipeId).toBeUndefined();
    expect(rows[0].servings).toBe(2);

    const resolved = plannedFood(rows[0])!;
    expect(resolved.food.id).toBe('banana');
    expect(resolved.grams).toBe(banana.sg * 2);
    expect(resolved.macros).toEqual(scaleFood(banana, banana.sg * 2));

    addPlannedMeal('2026-12-02', 'lunch', 'banana', 0);
    addPlannedMeal('2026-12-03', 'dinner', 'banana', 99);
    addPlannedMeal('2026-12-05', 'snack', 'banana', Number.NaN);
    expect(plannedFor('2026-12-02')[0].servings).toBe(1);
    expect(plannedFor('2026-12-03')[0].servings).toBe(12);
    expect(plannedFor('2026-12-05')[0].servings).toBe(1);
    expect(addPlannedMeal('2026-12-04', 'snack', 'not-a-food')).toBe(false);
    expect(plannedFor('2026-12-04')).toEqual([]);
  });

  test('keeps recipe plans unchanged: recipeId is stored, never foodId', () => {
    seedRecipe();
    expect(addPlannedMeal('2026-12-01', 'dinner', 'recipe-bowl', 1)).toBe(true);
    const [row] = plannedFor('2026-12-01');
    expect(row.recipeId).toBe('recipe-bowl');
    expect(row.foodId).toBeUndefined();
    expect(plannedFood(row)?.food.name).toBe('Banana bowl');
  });

  test('logs a planned food as a snapshot entry and removes only that row', () => {
    hydrate(emptyState());
    const banana = findFood('banana')!;
    addPlannedMeal('2026-12-01', 'breakfast', 'banana', 2);
    addPlannedMeal('2026-12-01', 'lunch', 'banana', 1);
    const [first, second] = plannedFor('2026-12-01');
    const entry = logPlannedMeal(first.id)!;
    expect(entry.name).toBe('Banana');
    expect(entry.foodId).toBe('banana');
    expect(entry.date).toBe('2026-12-01');
    expect(entry.meal).toBe('breakfast');
    expect(entry.grams).toBe(Math.round(banana.sg * 2));
    expect(entry.kcal).toBe(scaleFood(banana, banana.sg * 2).kcal);
    expect(entry.p).toBe(scaleFood(banana, banana.sg * 2).p);
    expect(plannedFor('2026-12-01').map((row) => row.id)).toEqual([second.id]);
    expect(getState().entries).toHaveLength(1);
  });

  test('logs a whole day of foods and recipes and clears those plans', () => {
    seedRecipe();
    addPlannedMeal('2026-12-03', 'lunch', 'banana', 1);
    addPlannedMeal('2026-12-03', 'dinner', 'recipe-bowl', 1);
    expect(logPlannedDay('2026-12-03')).toBe(2);
    const entries = getState().entries.filter((entry) => entry.date === '2026-12-03');
    expect(entries.map((entry) => entry.name).sort()).toEqual(['Banana', 'Banana bowl']);
    expect(plannedFor('2026-12-03')).toEqual([]);
  });

  test('keeps unresolved plan rows when logging a day', () => {
    hydrate(emptyState());
    addPlannedMeal('2026-12-03', 'lunch', 'banana', 1);
    getState().plan.push({
      id: 'ghost-plan',
      date: '2026-12-03',
      meal: 'dinner',
      foodId: 'ghost',
      servings: 1,
    });

    expect(logPlannedDay('2026-12-03')).toBe(1);
    expect(plannedFor('2026-12-03').map((row) => row.id)).toEqual(['ghost-plan']);
  });

  test('aggregates planned foods and recipe ingredients in the shopping list', () => {
    seedRecipe();
    const banana = findFood('banana')!;
    addPlannedMeal('2026-12-01', 'breakfast', 'recipe-bowl', 1); // half of 100 g banana
    addPlannedMeal('2026-12-01', 'snack', 'banana', 1);
    addPlannedMeal('2026-12-02', 'snack', 'banana', 2);
    addPlannedMeal('2026-12-09', 'snack', 'banana', 3); // outside the requested week

    expect(shoppingList(['2026-12-01', '2026-12-02'])).toEqual([
      {
        foodId: 'banana',
        name: banana.name,
        grams: Math.round(50 + banana.sg * 3),
      },
    ]);
  });

  test('a missing planned food is safe for reads, logging and the shopping list', () => {
    hydrate(emptyState());
    const custom = addCustomFood({
      name: 'Temp bar',
      kcal: 200,
      p: 10,
      c: 20,
      f: 5,
      fiber: 2,
      sg: 40,
    });
    addPlannedMeal('2026-12-01', 'snack', custom.id, 1);
    const row = plannedFor('2026-12-01')[0];
    expect(plannedFood(row)?.food.name).toBe('Temp bar');

    removeCustomFood(custom.id);
    expect(plannedFood(row)).toBeNull();
    expect(logPlannedMeal(row.id)).toBeNull();
    expect(logPlannedDay('2026-12-01')).toBe(0);
    expect(shoppingList(['2026-12-01'])).toEqual([]);
    expect(getState().entries).toEqual([]);
  });

  test('deleting a recipe still removes its dangling plan rows', () => {
    seedRecipe();
    addPlannedMeal('2026-12-02', 'lunch', 'recipe-bowl', 1);
    addPlannedMeal('2026-12-02', 'snack', 'banana', 1);
    removeRecipe('recipe-bowl');
    expect(plannedFor('2026-12-02').map((row) => row.foodId)).toEqual(['banana']);
  });
});

describe('plan migration and merge', () => {
  test('old recipe plans and new food plans both load; unknown refs are dropped', () => {
    const state = migrate({
      recipes: [RECIPE],
      plan: [
        { id: 'old-recipe', date: '2026-12-01', meal: 'breakfast', recipeId: 'recipe-bowl', servings: 1 },
        { id: 'new-food', date: '2026-12-01', meal: 'lunch', foodId: 'banana', servings: 2 },
        { id: 'ghost-food', date: '2026-12-01', meal: 'dinner', foodId: 'not-a-food', servings: 1 },
        { id: 'ghost-recipe', date: '2026-12-01', meal: 'snack', recipeId: 'missing', servings: 1 },
        { id: 'both', date: '2026-12-02', meal: 'dinner', recipeId: 'recipe-bowl', foodId: 'banana', servings: 99 },
      ],
    });
    expect(state.plan.map((row) => row.id)).toEqual(['old-recipe', 'new-food', 'both']);
    expect(state.plan[0].recipeId).toBe('recipe-bowl');
    expect(state.plan[1].foodId).toBe('banana');
    expect(state.plan[1].recipeId).toBeUndefined();
    expect(state.plan[2].recipeId).toBe('recipe-bowl');
    expect(state.plan[2].foodId).toBeUndefined();
    expect(state.plan[2].servings).toBe(12);
  });

  test('merge import keeps a food plan only when its reference resolves', () => {
    hydrate(emptyState());
    mergeState({
      plan: [
        { id: 'p-food', date: '2026-12-02', meal: 'breakfast', foodId: 'banana', servings: 1 },
        { id: 'p-ghost', date: '2026-12-02', meal: 'lunch', foodId: 'ghost', servings: 1 },
      ],
    });
    expect(getState().plan.map((row) => row.id)).toEqual(['p-food']);
  });

  test('hydrate accepts a saved food plan and resolves it after reload', () => {
    hydrate({
      plan: [
        { id: 'saved-food', date: '2026-12-02', meal: 'snack', foodId: 'banana', servings: 1 },
      ],
    });
    const row = plannedFor('2026-12-02')[0];
    expect(row?.foodId).toBe('banana');
    expect(plannedFood(row)?.food.id).toBe('banana');
  });
});

describe('plan sheet with foods and recipes', () => {
  test('switches to Foods, searches and adds a single food to the plan', () => {
    hydrate(emptyState());
    openPlanSheet({ date: '2026-12-01', meal: 'breakfast' });

    const recipesTab = document.querySelector<HTMLButtonElement>('[data-plan-tab="recipes"]');
    const foodsTab = document.querySelector<HTMLButtonElement>('[data-plan-tab="foods"]');
    expect(recipesTab?.classList.contains('is-on')).toBe(true);
    expect(document.querySelector('#plan-query')?.getAttribute('placeholder')).toBe(
      'Search recipes'
    );

    foodsTab?.click();
    expect(foodsTab?.classList.contains('is-on')).toBe(true);
    expect(recipesTab?.classList.contains('is-on')).toBe(false);
    const input = document.querySelector<HTMLInputElement>('#plan-query')!;
    expect(input.getAttribute('placeholder')).toBe('Search foods');
    expect(document.querySelector('#plan-body')?.textContent).toContain('Banana');

    input.value = 'banana';
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    document.querySelector<HTMLButtonElement>('#plan-body [data-pick="banana"]')?.click();
    expect(document.querySelector('#plan-foot')?.textContent).toContain('Banana');
    document.querySelector<HTMLButtonElement>('[data-servings="2"]')?.click();
    document.querySelector<HTMLButtonElement>('#add-plan')?.click();

    expect(document.querySelector('dialog[open]')).toBeNull();
    const rows = plannedFor('2026-12-01');
    expect(rows).toHaveLength(1);
    expect(rows[0].foodId).toBe('banana');
    expect(rows[0].meal).toBe('breakfast');
    expect(rows[0].servings).toBe(2);
  });

  test('Foods tab tolerates a typo like Log food does', () => {
    hydrate(emptyState());
    openPlanSheet({ date: '2026-12-01', meal: 'lunch' });
    document.querySelector<HTMLButtonElement>('[data-plan-tab="foods"]')?.click();
    const input = document.querySelector<HTMLInputElement>('#plan-query')!;
    input.value = 'chikn';
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    const body = document.querySelector('#plan-body');
    expect(body?.textContent?.toLowerCase()).toContain('chicken');
    expect(body?.querySelector('[data-pick]')).not.toBeNull();
  });

  test('initialRecipeId opens Recipes with the recipe selected and still plans it', () => {
    seedRecipe();
    openPlanSheet({ date: '2026-12-01', meal: 'dinner', initialRecipeId: 'recipe-bowl' });
    expect(document.querySelector('[data-plan-tab="recipes"]')?.classList.contains('is-on')).toBe(
      true
    );
    expect(document.querySelector('#plan-foot')?.textContent).toContain('Banana bowl');

    document.querySelector<HTMLButtonElement>('[data-plan-tab="foods"]')?.click();
    expect(document.querySelector('#add-plan')).toBeNull();
    document.querySelector<HTMLButtonElement>('[data-plan-tab="recipes"]')?.click();
    expect(document.querySelector('#plan-foot')?.textContent).toBe('');

    document.querySelector<HTMLButtonElement>('#plan-body [data-pick="recipe-bowl"]')?.click();
    document.querySelector<HTMLButtonElement>('#add-plan')?.click();
    const row = plannedFor('2026-12-01')[0];
    expect(row.recipeId).toBe('recipe-bowl');
    expect(row.foodId).toBeUndefined();
  });

  test('resets servings to one when switching tabs', () => {
    seedRecipe();
    openPlanSheet({ date: '2026-12-01', meal: 'dinner', initialRecipeId: 'recipe-bowl' });
    document.querySelector<HTMLButtonElement>('[data-servings="3"]')?.click();
    expect(document.querySelector('[data-servings="3"]')?.classList.contains('is-on')).toBe(true);

    document.querySelector<HTMLButtonElement>('[data-plan-tab="foods"]')?.click();
    const input = document.querySelector<HTMLInputElement>('#plan-query')!;
    input.value = 'banana';
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    document.querySelector<HTMLButtonElement>('#plan-body [data-pick="banana"]')?.click();
    expect(document.querySelector('[data-servings="1"]')?.classList.contains('is-on')).toBe(true);
    expect(document.querySelector('[data-servings="3"]')?.classList.contains('is-on')).toBe(false);
    document.querySelector<HTMLButtonElement>('#add-plan')?.click();
    expect(plannedFor('2026-12-01').find((row) => row.foodId === 'banana')?.servings).toBe(1);
  });

  test('shows a readable no-match message and clears the selection on tab switch', () => {
    seedRecipe();
    openPlanSheet({ date: '2026-12-01', meal: 'dinner', initialRecipeId: 'recipe-bowl' });
    const input = document.querySelector<HTMLInputElement>('#plan-query')!;
    input.value = 'zzzz';
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    expect(document.querySelector('#plan-body')?.textContent).toContain('No recipe matches');
    expect(document.querySelector('#plan-foot')?.innerHTML).toBe('');
  });
});

describe('plan view with a single food', () => {
  test('renders a planned food, shows it in the shopping list and logs it', () => {
    seedRecipe();
    addPlannedMeal('2026-12-01', 'breakfast', 'recipe-bowl', 1);
    addPlannedMeal('2026-12-01', 'lunch', 'banana', 1);
    const host = document.createElement('div');
    renderPlan(host, '2026-12-01', () => {});

    expect(host.textContent).toContain('Banana bowl');
    expect(host.textContent).toContain('Banana');
    expect(host.textContent).not.toContain('Missing recipe');

    const bananaRow = plannedFor('2026-12-01').find((row) => row.foodId === 'banana')!;
    const logButton = host.querySelector<HTMLButtonElement>(
      `[data-log-plan="${bananaRow.id}"]`
    );
    expect(logButton).not.toBeNull();
    logButton?.click();

    const entries = getState().entries.filter((entry) => entry.date === '2026-12-01');
    expect(entries).toHaveLength(1);
    expect(entries[0].name).toBe('Banana');
    expect(entries[0].meal).toBe('lunch');
    expect(plannedFor('2026-12-01').map((row) => row.recipeId)).toEqual(['recipe-bowl']);
  });

  test('removes a planned food from the day', () => {
    hydrate(emptyState());
    addPlannedMeal('2026-12-01', 'lunch', 'banana', 1);
    const host = document.createElement('div');
    renderPlan(host, '2026-12-01', () => {});
    const row = plannedFor('2026-12-01')[0];
    host.querySelector<HTMLButtonElement>(`[data-remove-plan="${row.id}"]`)?.click();
    expect(plannedFor('2026-12-01')).toEqual([]);
    expect(getState().entries).toEqual([]);
  });
});
