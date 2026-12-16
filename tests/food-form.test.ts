import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { emptyState, getState, hydrate } from '../src/lib/store';
import { openFoodsSheet } from '../src/ui/sheets/foods';

let window: Window;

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
  runtime.FormData = window.FormData;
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

function field(form: HTMLFormElement, name: string): HTMLInputElement {
  return form.querySelector<HTMLInputElement>(`[name="${name}"]`)!;
}

function submitForm(form: HTMLFormElement): void {
  form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
}

function openNewFoodForm(): HTMLFormElement {
  document.querySelector<HTMLButtonElement>('#new-food')?.click();
  return document.querySelector<HTMLFormElement>('#food-form')!;
}

describe('custom food label form', () => {
  test('blank optional fields stay unknown instead of becoming zero', () => {
    openFoodsSheet();
    const form = openNewFoodForm();
    field(form, 'name').value = 'Blank label';
    field(form, 'kcal').value = '120';
    field(form, 'p').value = '10';
    field(form, 'c').value = '12';
    field(form, 'f').value = '3';
    field(form, 'fiber').value = '1';
    submitForm(form);

    const food = getState().customFoods[0];
    expect(food.name).toBe('Blank label');
    expect('sugar' in food).toBe(false);
    expect('satFat' in food).toBe(false);
    expect('sodium' in food).toBe(false);
    expect(food.micros).toBeUndefined();
  });

  test('explicit zero fields stay zero, show zero when edited, and survive an edit save', () => {
    openFoodsSheet();
    let form = openNewFoodForm();
    field(form, 'name').value = 'Zero label';
    field(form, 'sg').value = '100';
    field(form, 'kcal').value = '120';
    field(form, 'p').value = '10';
    field(form, 'c').value = '12';
    field(form, 'f').value = '3';
    field(form, 'sugar').value = '0';
    field(form, 'satFat').value = '0';
    field(form, 'sodium').value = '0';
    field(form, 'micro_calcium').value = '0';
    field(form, 'micro_vitaminC').value = '0';
    submitForm(form);

    const food = getState().customFoods[0];
    expect(food.sugar).toBe(0);
    expect(food.satFat).toBe(0);
    expect(food.sodium).toBe(0);
    expect(food.micros).toEqual({ calcium: 0, vitaminC: 0 });

    document.querySelector<HTMLButtonElement>(`[data-edit-food="${food.id}"]`)?.click();
    form = document.querySelector<HTMLFormElement>('#food-form')!;
    expect(field(form, 'sugar').value).toBe('0');
    expect(field(form, 'satFat').value).toBe('0');
    expect(field(form, 'sodium').value).toBe('0');
    expect(field(form, 'micro_calcium').value).toBe('0');
    expect(field(form, 'micro_vitaminC').value).toBe('0');
    submitForm(form);

    const saved = getState().customFoods[0];
    expect(saved.sugar).toBe(0);
    expect(saved.satFat).toBe(0);
    expect(saved.sodium).toBe(0);
    expect(saved.micros).toEqual({ calcium: 0, vitaminC: 0 });
  });

  test('editing a food with unknown optional fields leaves those fields blank', () => {
    openFoodsSheet();
    let form = openNewFoodForm();
    field(form, 'name').value = 'Unknown label';
    field(form, 'kcal').value = '120';
    submitForm(form);

    const food = getState().customFoods[0];
    document.querySelector<HTMLButtonElement>(`[data-edit-food="${food.id}"]`)?.click();
    form = document.querySelector<HTMLFormElement>('#food-form')!;
    expect(field(form, 'sugar').value).toBe('');
    expect(field(form, 'satFat').value).toBe('');
    expect(field(form, 'sodium').value).toBe('');
    expect(field(form, 'micro_calcium').value).toBe('');
  });
});
