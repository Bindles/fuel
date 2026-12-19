import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import {
  addPlannedMeal,
  applyPlanWeek,
  emptyState,
  getState,
  hydrate,
  mergeState,
  migrate,
  planWeekById,
  planWeeksSorted,
  plannedFor,
  removePlanWeek,
  removeRecipe,
  restorePlanWeek,
  savePlanWeek,
  shoppingList,
} from '../src/lib/store';
import { openPlanWeeksSheet } from '../src/ui/sheets/plan-weeks';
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

beforeEach(() => {
  installDom();
  hydrate(emptyState());
});

afterEach(() => {
  document.querySelectorAll('dialog').forEach((dialog) => dialog.remove());
  window.close();
});

function fakeWeek(id: string, at: number, foodId = 'banana') {
  return {
    id,
    name: `Week ${id}`,
    items: [{ day: 0, meal: 'breakfast' as const, foodId, servings: 1 }],
    createdAt: at,
    at,
  };
}

describe('saved weeks in the store', () => {
  test('saves the planned meals of the shown week relative to Monday', () => {
    hydrate(emptyState());
    addPlannedMeal('2026-12-07', 'breakfast', 'banana', 2);
    addPlannedMeal('2026-12-09', 'dinner', 'banana', 1);
    addPlannedMeal('2026-12-14', 'lunch', 'banana', 1); // next week is not part of this week
    const week = savePlanWeek('  Exam week  ', '2026-12-07')!;
    expect(week.name).toBe('Exam week');
    expect(week.id.startsWith('week-')).toBe(true);
    expect(week.items).toEqual([
      { day: 0, meal: 'breakfast', foodId: 'banana', servings: 2 },
      { day: 2, meal: 'dinner', foodId: 'banana', servings: 1 },
    ]);
    expect(planWeeksSorted()).toHaveLength(1);
    expect(planWeekById(week.id)?.name).toBe('Exam week');
  });

  test('refuses an empty week or a bad date and gives a blank name a default', () => {
    hydrate(emptyState());
    expect(savePlanWeek('Empty', '2026-12-07')).toBeNull();
    expect(savePlanWeek('Bad date', 'not-a-date')).toBeNull();
    addPlannedMeal('2026-12-07', 'breakfast', 'banana', 1);
    expect(savePlanWeek('   ', '2026-12-07')?.name).toBe('My week');
    expect(savePlanWeek('x'.repeat(120), '2026-12-07')?.name).toHaveLength(80);
  });

  test('stores a recipe plan alongside single foods and keeps servings', () => {
    hydrate({ recipes: [RECIPE] });
    addPlannedMeal('2026-12-07', 'lunch', 'recipe-bowl', 2);
    addPlannedMeal('2026-12-13', 'snack', 'banana', 3);
    const week = savePlanWeek('Mixed', '2026-12-07')!;
    expect(week.items).toEqual([
      { day: 0, meal: 'lunch', recipeId: 'recipe-bowl', servings: 2 },
      { day: 6, meal: 'snack', foodId: 'banana', servings: 3 },
    ]);
  });

  test('applies a saved week to another week and adds on top of existing plans', () => {
    hydrate(emptyState());
    addPlannedMeal('2026-12-07', 'breakfast', 'banana', 2);
    const week = savePlanWeek('Base', '2026-12-07')!;
    addPlannedMeal('2026-12-14', 'dinner', 'banana', 1);

    const added = applyPlanWeek(week.id, '2026-12-14');
    expect(added).toBe(1);
    const rows = plannedFor('2026-12-14');
    expect(rows).toHaveLength(2);
    expect(rows.map((row) => row.meal)).toEqual(['breakfast', 'dinner']);
    expect(rows.find((row) => row.meal === 'breakfast')?.servings).toBe(2);
    // The source week is untouched and the saved week is not a live link.
    expect(plannedFor('2026-12-07')).toHaveLength(1);
    expect(planWeekById(week.id)?.items).toHaveLength(1);
  });

  test('replace clears only the target week before applying', () => {
    hydrate(emptyState());
    addPlannedMeal('2026-12-07', 'breakfast', 'banana', 2);
    const week = savePlanWeek('Base', '2026-12-07')!;
    addPlannedMeal('2026-12-14', 'dinner', 'oats-dry', 1);
    addPlannedMeal('2026-12-21', 'lunch', 'banana', 1); // another week stays

    expect(applyPlanWeek(week.id, '2026-12-14', true)).toBe(1);
    expect(plannedFor('2026-12-14').map((row) => row.meal)).toEqual(['breakfast']);
    expect(plannedFor('2026-12-21')).toHaveLength(1);
    expect(plannedFor('2026-12-07')).toHaveLength(1);
  });

  test('skips items whose recipe or food no longer exists, and does nothing when none resolve', () => {
    hydrate({ recipes: [RECIPE] });
    addPlannedMeal('2026-12-07', 'lunch', 'recipe-bowl', 1);
    addPlannedMeal('2026-12-07', 'snack', 'banana', 1);
    const week = savePlanWeek('Mixed', '2026-12-07')!;
    removeRecipe('recipe-bowl');

    expect(applyPlanWeek(week.id, '2026-12-14')).toBe(1);
    expect(plannedFor('2026-12-14').map((row) => row.foodId)).toEqual(['banana']);

    // A week whose only source is gone adds nothing and is not touched.
    hydrate({
      recipes: [RECIPE],
      planWeeks: [
        {
          id: 'week-gone',
          name: 'Gone',
          items: [{ day: 0, meal: 'lunch', recipeId: 'recipe-bowl', servings: 1 }],
          createdAt: 1,
          at: 1,
        },
      ],
    });
    removeRecipe('recipe-bowl');
    expect(applyPlanWeek('week-gone', '2026-12-14')).toBe(0);
    expect(planWeekById('week-gone')?.at).toBe(1);
    expect(applyPlanWeek('missing-week', '2026-12-14')).toBe(0);
    expect(applyPlanWeek(week.id, 'bad-date')).toBe(0);
  });

  test('applying updates last-used time so recent weeks sort first', () => {
    hydrate(emptyState());
    addPlannedMeal('2026-12-07', 'breakfast', 'banana', 1);
    const first = savePlanWeek('First', '2026-12-07')!;
    const second = savePlanWeek('Second', '2026-12-07')!;
    first.at = 100;
    second.at = 200;
    expect(planWeeksSorted()[0].id).toBe(second.id);
    applyPlanWeek(first.id, '2026-12-14');
    expect(planWeeksSorted()[0].id).toBe(first.id);
  });

  test('the shopping list sees applied items like any planned meal', () => {
    hydrate({ recipes: [RECIPE] });
    addPlannedMeal('2026-12-07', 'lunch', 'recipe-bowl', 2);
    addPlannedMeal('2026-12-08', 'snack', 'banana', 1);
    const week = savePlanWeek('Shopping', '2026-12-07')!;
    applyPlanWeek(week.id, '2026-12-14');
    const days = ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20'];
    const rows = shoppingList(days);
    // Recipe bowl (2 servings of 100 g banana base) + one planned banana serving (118 g).
    expect(rows.find((row) => row.foodId === 'banana')?.grams).toBe(218);
  });

  test('remove returns a snapshot and restore puts it back once', () => {
    hydrate({ planWeeks: [fakeWeek('a', 1), fakeWeek('b', 2)] });
    const removed = removePlanWeek('a')!;
    expect(removed.id).toBe('a');
    expect(planWeekById('a')).toBeUndefined();
    expect(removePlanWeek('missing')).toBeNull();
    expect(restorePlanWeek(removed)).toBe(true);
    expect(planWeekById('a')?.name).toBe('Week a');
    expect(restorePlanWeek(removed)).toBe(false);
    expect(planWeeksSorted()).toHaveLength(2);
    // A snapshot whose food is gone cannot be restored.
    expect(restorePlanWeek(fakeWeek('c', 3, 'missing-food'))).toBe(false);
  });

  test('the list is capped at 50 and drops the least recently used week', () => {
    const seeded = Array.from({ length: 50 }, (_, index) => fakeWeek(`w${index}`, index + 1));
    hydrate({ planWeeks: seeded, plan: [] });
    addPlannedMeal('2026-12-07', 'breakfast', 'banana', 1);
    const created = savePlanWeek('Newest', '2026-12-07')!;
    expect(planWeeksSorted()).toHaveLength(50);
    expect(planWeekById(created.id)).toBeDefined();
    expect(planWeekById('w0')).toBeUndefined();
    expect(planWeekById('w49')).toBeDefined();
  });
});

describe('saved weeks migration and merge', () => {
  test('drops malformed items, missing references and duplicate ids; keeps the newest copy', () => {
    const state = migrate({
      planWeeks: [
        {
          id: 'week-good',
          name: '  Good  ',
          createdAt: 1,
          at: 5,
          items: [
            { day: 0, meal: 'breakfast', foodId: 'banana', servings: 2 },
            { day: 7, meal: 'lunch', foodId: 'banana', servings: 1 },
            { day: 1, meal: 'lunch', recipeId: 'missing-recipe', servings: 1 },
            { day: 2, meal: 'snack', foodId: 'banana', recipeId: 'both', servings: 1 },
            { day: 3, meal: 'dinner', foodId: 'banana', servings: 99 },
          ],
        },
        { id: 'week-good', name: 'Older copy', at: 2, items: [{ day: 0, meal: 'lunch', foodId: 'banana', servings: 1 }] },
        { id: 'week-empty', items: [{ day: 0, meal: 'lunch', foodId: 'missing-food' }] },
        { id: '', items: [{ day: 0, meal: 'lunch', foodId: 'banana' }] },
        { id: 'week-no-items', name: 'None' },
      ],
    });
    expect(state.planWeeks).toHaveLength(1);
    const week = state.planWeeks[0];
    expect(week.name).toBe('Good');
    expect(week.items).toEqual([
      { day: 0, meal: 'breakfast', foodId: 'banana', servings: 2 },
      { day: 3, meal: 'dinner', foodId: 'banana', servings: 12 },
    ]);
  });

  test('merge brings in new saved weeks once and refuses unresolved or duplicate ids', () => {
    hydrate({ planWeeks: [fakeWeek('keep', 1, 'banana')] });
    const payload = {
      planWeeks: [
        fakeWeek('incoming', 2, 'banana'),
        fakeWeek('keep', 3, 'banana'),
        fakeWeek('broken', 4, 'not-a-food'),
      ],
    };
    const first = mergeState(payload);
    expect(first.other).toBe(1);
    expect(planWeeksSorted().map((week) => week.id).sort()).toEqual(['incoming', 'keep']);
    expect(planWeekById('keep')?.name).toBe('Week keep');
    const second = mergeState(payload);
    expect(second.other).toBe(0);
    expect(planWeeksSorted()).toHaveLength(2);
  });
});

describe('saved weeks sheet', () => {
  function click(element: Element | null): void {
    element?.dispatchEvent(new window.Event('click', { bubbles: true }) as unknown as Event);
  }

  async function settle(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }

  test('Plan opens the sheet, saves the shown week and lists it', () => {
    addPlannedMeal('2026-12-07', 'breakfast', 'banana', 2);
    const host = document.createElement('div');
    document.body.append(host);
    renderPlan(host, '2026-12-09', () => undefined);
    click(host.querySelector('[data-open-weeks]'));

    const name = document.querySelector<HTMLInputElement>('#plan-week-name')!;
    expect(name).not.toBeNull();
    expect(document.querySelector('#plan-week-hint')?.textContent).toContain('1 planned meal in this week');
    name.value = 'Exam week';
    click(document.querySelector('#save-plan-week'));
    expect(getState().planWeeks).toHaveLength(1);
    expect(getState().planWeeks[0].name).toBe('Exam week');
    expect(document.querySelector('#plan-weeks-list')?.textContent).toContain('Exam week');
    expect(document.querySelector('#plan-weeks-list')?.textContent).toContain('1 meal · 1 day');
    expect(document.querySelector('.toast__msg')?.textContent).toContain('Saved week · Exam week');
  });

  test('saving is refused with a readable message when the shown week is empty', () => {
    openPlanWeeksSheet({ weekStart: '2026-12-07' });
    const button = document.querySelector<HTMLButtonElement>('#save-plan-week')!;
    expect(button.disabled).toBe(true);
    expect(document.querySelector('#plan-week-hint')?.textContent).toContain('no planned meals yet');
    expect(document.querySelector('#plan-weeks-list')?.textContent).toContain('No saved weeks yet');
  });

  test('applies a saved week without a prompt to an empty target week', () => {
    addPlannedMeal('2026-12-07', 'breakfast', 'banana', 2);
    const week = savePlanWeek('Base', '2026-12-07')!;
    openPlanWeeksSheet({ weekStart: '2026-12-14' });
    click(document.querySelector(`[data-apply-week="${week.id}"]`));
    expect(plannedFor('2026-12-14')).toHaveLength(1);
    expect(plannedFor('2026-12-14')[0].meal).toBe('breakfast');
    expect(document.querySelector('.toast__msg')?.textContent).toBe('Applied 1 meal to this week');
    // The sheet closes on success.
    expect(document.querySelector('dialog[open]')).toBeNull();
  });

  test('asks whether to add or replace when the target week has plans; cancel changes nothing', async () => {
    addPlannedMeal('2026-12-07', 'breakfast', 'banana', 2);
    const week = savePlanWeek('Base', '2026-12-07')!;
    addPlannedMeal('2026-12-14', 'dinner', 'oats-dry', 1);
    openPlanWeeksSheet({ weekStart: '2026-12-14' });
    click(document.querySelector(`[data-apply-week="${week.id}"]`));
    await settle();

    const choice = document.querySelector('.sheet--confirm');
    expect(choice?.textContent).toContain('This week already has 1 planned meal');
    expect(choice?.textContent).toContain('adds 1');
    expect(choice?.querySelector('[data-add-week]')?.textContent).toBe('Add to week');
    expect(choice?.querySelector('[data-replace-week]')?.textContent).toBe('Replace week');
    click(choice?.querySelector('[data-cancel]') ?? null);
    await settle();
    expect(plannedFor('2026-12-14').map((row) => row.meal)).toEqual(['dinner']);

    // Add keeps the existing meal and appends the saved one.
    click(document.querySelector(`[data-apply-week="${week.id}"]`));
    await settle();
    click(document.querySelector('.sheet--confirm [data-add-week]'));
    await settle();
    expect(plannedFor('2026-12-14').map((row) => row.meal).sort()).toEqual(['breakfast', 'dinner']);
    expect(document.querySelector('.toast__msg')?.textContent).toBe('Applied 1 meal to this week');
    expect(document.querySelector('dialog[open]')).toBeNull();

    // Replace clears only the target week first.
    openPlanWeeksSheet({ weekStart: '2026-12-14' });
    click(document.querySelector(`[data-apply-week="${week.id}"]`));
    await settle();
    click(document.querySelector('.sheet--confirm [data-replace-week]'));
    await settle();
    expect(plannedFor('2026-12-14').map((row) => row.meal)).toEqual(['breakfast']);
    expect(document.querySelector('.toast__msg')?.textContent).toBe('Applied 1 meal to this week');
  });

  test('deletes a saved week after confirmation and Undo puts it back', async () => {
    addPlannedMeal('2026-12-07', 'breakfast', 'banana', 1);
    const week = savePlanWeek('Base', '2026-12-07')!;
    openPlanWeeksSheet({ weekStart: '2026-12-14' });
    click(document.querySelector(`[data-del-week="${week.id}"]`));
    await settle();
    expect(document.querySelector('.sheet--confirm')?.textContent).toContain('Delete this saved week?');
    click(document.querySelector('.sheet--confirm [data-ok]'));
    await settle();

    expect(planWeekById(week.id)).toBeUndefined();
    expect(document.querySelector('#plan-weeks-list')?.textContent).toContain('No saved weeks yet');
    expect(document.querySelector('.toast__msg')?.textContent).toBe('Saved week deleted');
    click(document.querySelector('.toast__action'));
    expect(planWeekById(week.id)?.name).toBe('Base');
    expect(document.querySelector('#plan-weeks-list')?.textContent).toContain('Base');
  });
});
