import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { getState, hydrate, setManualTargets, targets } from '../src/lib/store';
import { openGoalPresetSheet } from '../src/ui/sheets/goals';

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
  runtime.getComputedStyle = window.getComputedStyle.bind(window);
  runtime.requestAnimationFrame = (callback: (time: number) => void) =>
    setTimeout(() => callback(performance.now()), 0);
  runtime.cancelAnimationFrame = (id: number) => clearTimeout(id);
}

function field(id: string): HTMLInputElement {
  const input = document.querySelector<HTMLInputElement>(`#${id}`);
  if (!input) throw new Error(`Missing field ${id}`);
  return input;
}

beforeEach(() => {
  installDom();
  hydrate({});
});

afterEach(() => {
  document.querySelectorAll('dialog').forEach((dialog) => dialog.remove());
  window.close();
});

describe('goal preset sheet', () => {
  test('a blank custom field is rejected instead of becoming zero', () => {
    const before = targets();
    openGoalPresetSheet();

    for (const id of ['goal-kcal', 'goal-protein', 'goal-carbs', 'goal-fat', 'goal-fiber']) {
      field(id).value = '';
      document.querySelector<HTMLButtonElement>('#apply-custom')?.click();
      expect(targets()).toEqual(before);
      expect(document.querySelector('dialog[open]')).not.toBeNull();
    }
  });

  test('intentional custom targets start with no preset selected', () => {
    setManualTargets({ kcal: 2_222, protein: 133, carbs: 210, fat: 70, fiber: 30 });
    openGoalPresetSheet();

    const apply = document.querySelector<HTMLButtonElement>('#apply-preset');
    expect(apply?.disabled).toBe(true);
    expect(apply?.textContent).toBe('Choose a preset');
    expect(document.querySelectorAll('[data-preset][aria-pressed="true"]')).toHaveLength(0);

    const lean = document.querySelector<HTMLButtonElement>('[data-preset="lean-bulk"]');
    lean?.click();
    expect(apply?.disabled).toBe(false);
    expect(lean?.getAttribute('aria-pressed')).toBe('true');
    expect(apply?.textContent).toBe('Use Lean bulk');
  });

  test('typed custom numbers survive a preset tap', () => {
    openGoalPresetSheet();
    field('goal-kcal').value = '2500';
    field('goal-protein').value = '150';

    document.querySelector<HTMLButtonElement>('[data-preset="cut"]')?.click();

    expect(field('goal-kcal').value).toBe('2500');
    expect(field('goal-protein').value).toBe('150');
    expect(document.querySelector<HTMLButtonElement>('#apply-preset')?.textContent).toBe(
      'Use Cut'
    );
  });

  test('all five valid custom values save together and close the sheet', () => {
    openGoalPresetSheet();
    field('goal-kcal').value = '2450';
    field('goal-protein').value = '160';
    field('goal-carbs').value = '240';
    field('goal-fat').value = '75';
    field('goal-fiber').value = '34';

    document.querySelector<HTMLButtonElement>('#apply-custom')?.click();

    expect(getState().settings.manual).toBe(true);
    expect(targets()).toEqual({ kcal: 2_450, protein: 160, carbs: 240, fat: 75, fiber: 34 });
    expect(document.querySelector('dialog[open]')).toBeNull();
  });
});
