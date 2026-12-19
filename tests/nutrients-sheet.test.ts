import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { addDays, todayKey } from '../src/lib/date';
import { hydrate, setMicroTargets } from '../src/lib/store';
import { openNutrientSheet } from '../src/ui/sheets/nutrients';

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

function bodyText(): string {
  const body = document.querySelector('#nutrient-body');
  if (!body) throw new Error('Missing nutrient body');
  return body.textContent ?? '';
}

beforeEach(() => {
  installDom();
  hydrate({
    entries: [
      {
        id: 'milk',
        date: todayKey(),
        meal: 'breakfast',
        name: 'Milk',
        kcal: 120,
        p: 8,
        c: 12,
        f: 4,
        fiber: 0,
        micros: { calcium: 600 },
        at: 1,
      },
      {
        id: 'milk-old',
        date: addDays(todayKey(), -45),
        meal: 'breakfast',
        name: 'Milk',
        kcal: 120,
        p: 8,
        c: 12,
        f: 4,
        fiber: 0,
        micros: { calcium: 400 },
        at: 2,
      },
    ],
  });
  setMicroTargets({ calcium: 800 });
});

afterEach(() => {
  document.querySelectorAll('dialog').forEach((dialog) => dialog.remove());
  window.close();
});

describe('nutrient report targets', () => {
  test('labels and percentages use the custom micronutrient target', () => {
    openNutrientSheet();
    const text = bodyText();
    expect(text).toContain('of 800 mg custom target');
    expect(text).toContain('75%');
    expect(text).toContain('1 of 20 vitamin and mineral targets is custom');
  });

  test('an empty report still offers the target editor', () => {
    hydrate({ entries: [] });
    setMicroTargets({ calcium: 800 });
    openNutrientSheet();

    const text = bodyText();
    expect(text).toContain('No entries in this range');
    expect(text).toContain('1 of 20 vitamin and mineral targets is custom');
    expect(document.querySelector('[data-edit-micro-targets]')).not.toBeNull();
  });

  test('the report editor saves a new target and repaints the report', () => {
    openNutrientSheet();
    document.querySelector<HTMLButtonElement>('[data-edit-micro-targets]')?.click();

    const calcium = document.querySelector<HTMLInputElement>('#micro-calcium');
    if (!calcium) throw new Error('Missing calcium field');
    expect(calcium.value).toBe('800');

    calcium.value = '1200';
    document.querySelector<HTMLButtonElement>('#save-micro-targets')?.click();

    const text = bodyText();
    expect(text).toContain('of 1,200 mg custom target');
    expect(text).toContain('50%');
  });
});

describe('nutrient density score', () => {
  function seedDays(days: Array<{ date: string; micros?: Record<string, number> }>, kcal = 2000): void {
    hydrate({
      entries: days.map((day, index) => ({
        id: `density-${index}`,
        date: day.date,
        meal: 'breakfast' as const,
        name: 'Test meal',
        kcal,
        p: 100,
        c: 200,
        f: 60,
        fiber: 20,
        ...(day.micros ? { micros: day.micros } : {}),
        at: index + 1,
      })),
    });
    setMicroTargets({});
  }

  const threeDays = [todayKey(), addDays(todayKey(), -1), addDays(todayKey(), -2)];

  test('shows the score, coverage and formula when data is enough', () => {
    seedDays(
      threeDays.map((date) => ({ date, micros: { calcium: 500, iron: 4, vitaminC: 45 } }))
    );
    openNutrientSheet();
    const text = bodyText();
    expect(text).toContain('Micronutrient density');
    expect(text).toContain('50 / 100');
    expect(text).toContain('Based on 3 of 20 vitamins and minerals in a window with 3 logged days');
    expect(text).toContain('How this is calculated');
    expect(text).toContain('scale to 2,000 kcal, cap at 100%, then average');
    expect(text).toContain('Missing nutrients are left out, never counted as zero');
    expect(text).toContain('Upper limits (sugars, saturated fat and sodium) are not rewarded');
    expect(text).toContain('not a health verdict');
    expect(text).not.toContain('Not enough data for a score');
  });

  test('shows coverage instead of a score when data is thin', () => {
    openNutrientSheet();
    let text = bodyText();
    expect(text).toContain('Not enough data for a score');
    expect(text).toContain('At least 3 logged days are needed; this range has 1.');
    expect(text).toContain('1 of 20 vitamins and minerals has a value in a window with 1 logged day');
    expect(text).toContain('Missing nutrients are not counted as zero');
    expect(text).not.toContain('/ 100');

    document.querySelector<HTMLButtonElement>('[data-close]')?.click();
    seedDays(threeDays.map((date) => ({ date, micros: { calcium: 500, iron: 4 } })));
    openNutrientSheet();
    text = bodyText();
    expect(text).toContain('Not enough data for a score');
    expect(text).toContain('At least 3 of the 20 vitamins and minerals need a value; this range has 2.');
    expect(text).toContain('2 of 20 vitamins and minerals have a value in a window with 3 logged days');
    expect(text).not.toContain('/ 100');
  });

  test('excludes missing nutrients from the score', () => {
    seedDays(threeDays.map((date) => ({ date, micros: { iron: 4, vitaminC: 45, zinc: 5.5 } })));
    openNutrientSheet();
    // If the seven missing nutrients were zero-filled, the mean would drop far below 50.
    expect(bodyText()).toContain('50 / 100');
    expect(bodyText()).toContain('Based on 3 of 20 vitamins and minerals');

    document.querySelector<HTMLButtonElement>('[data-close]')?.click();
    seedDays(
      threeDays.map((date) => ({
        date,
        micros: { calcium: 500, iron: 4, vitaminC: 45, zinc: 5.5 },
      }))
    );
    openNutrientSheet();
    expect(bodyText()).toContain('50 / 100');
    expect(bodyText()).toContain('Based on 4 of 20 vitamins and minerals');
  });

  test('the trend view does not show the density score', () => {
    openNutrientSheet({ view: 'trend', nutrient: 'calcium' });
    expect(bodyText()).not.toContain('Micronutrient density');
    expect(bodyText()).not.toContain('How this is calculated');
  });
});

describe('nutrient trend view', () => {
  test('shows one nutrient over 30 or 90 days with target and coverage', () => {
    openNutrientSheet({ view: 'trend', nutrient: 'calcium' });
    let text = bodyText();
    expect(text).toContain('75% of 800 mg custom target');
    expect(text).toContain('1 of 30 days');
    expect(text).toContain('1 of 1 entry carried it');
    expect(text).not.toContain('No logged food');
    const select = document.querySelector<HTMLSelectElement>('#nutrient-trend-key');
    expect(select?.value).toBe('calcium');
    const chart = document.querySelector<HTMLCanvasElement>('#nutrient-trend-chart');
    expect(chart).not.toBeNull();
    expect(chart?.getAttribute('aria-label')).toContain('Calcium for the last 30 days');

    document.querySelector<HTMLButtonElement>('[data-trend-range="90"]')?.click();
    text = bodyText();
    expect(text).toContain('2 of 90 days');
    expect(text).toContain('63% of 800 mg custom target');
    expect(text).toContain('2 of 2 entries carried it');
    expect(document.querySelector('#nutrient-trend-chart')?.getAttribute('aria-label')).toContain(
      '2 of 90 days had data'
    );
  });

  test('switches between the report and trend views', () => {
    openNutrientSheet();
    expect(bodyText()).toContain('Energy & macros');
    document.querySelector<HTMLButtonElement>('[data-nutrient-view="trend"]')?.click();
    expect(bodyText()).toContain('Coverage');
    expect(document.querySelector<HTMLElement>('#nutrient-trend-controls')?.hidden).toBe(false);
    expect(document.querySelector<HTMLElement>('#nutrient-report-controls')?.hidden).toBe(true);
    document.querySelector<HTMLButtonElement>('[data-nutrient-view="report"]')?.click();
    expect(bodyText()).toContain('Energy & macros');
    expect(document.querySelector<HTMLElement>('#nutrient-report-controls')?.hidden).toBe(false);
  });

  test('shows missing nutrient data as unknown with zero coverage', () => {
    openNutrientSheet({ view: 'trend', nutrient: 'iron' });
    const text = bodyText();
    expect(text).toContain('No logged food in this range carried Iron');
    expect(text).toContain('0 of 30 days');
    expect(text).toContain('0 of 1 entry carried it');
    expect(document.querySelector('#nutrient-trend-chart')).toBeNull();
  });

  test('the target editor updates the trend view', () => {
    openNutrientSheet({ view: 'trend', nutrient: 'calcium' });
    const edit = document.querySelector<HTMLButtonElement>('[data-edit-micro-targets]');
    edit?.focus();
    edit?.click();
    const calcium = document.querySelector<HTMLInputElement>('#micro-calcium');
    if (!calcium) throw new Error('Missing calcium field');
    calcium.value = '1200';
    document.querySelector<HTMLButtonElement>('#save-micro-targets')?.click();

    const text = bodyText();
    expect(text).toContain('50% of 1,200 mg custom target');
    expect(document.querySelector('#nutrient-trend-chart')).not.toBeNull();
    const next = document.querySelector<HTMLButtonElement>('[data-edit-micro-targets]');
    expect(next).not.toBe(edit);
    expect(document.activeElement).toBe(next);
  });

  test('changes the nutrient from the selector', () => {
    openNutrientSheet({ view: 'trend' });
    const select = document.querySelector<HTMLSelectElement>('#nutrient-trend-key');
    if (!select) throw new Error('Missing trend selector');
    expect(select.value).toBe('protein');
    select.value = 'calcium';
    select.dispatchEvent(new window.Event('change', { bubbles: true }));

    const text = bodyText();
    expect(text).toContain('75% of 800 mg custom target');
    expect(text).toContain('1 of 30 days had a value for Calcium');
    expect(document.querySelector('#nutrient-trend-chart')?.getAttribute('aria-label')).toContain(
      'Calcium for the last 30 days'
    );
  });

  test('explains sugar and upper-limit nutrients without macro copy', () => {
    openNutrientSheet({ view: 'trend', nutrient: 'sugar' });
    let text = bodyText();
    expect(text).toContain('Total sugars have no daily target');
    expect(text).not.toContain('Macro targets come from');

    document.querySelector<HTMLButtonElement>('[data-close]')?.click();
    openNutrientSheet({ view: 'trend', nutrient: 'sodium' });
    text = bodyText();
    expect(text).toContain('Sodium uses the reference upper limit');
    expect(text).toContain('upper limit');
    expect(text).not.toContain('Macro targets come from');
  });

  test('handles an empty range for both trend windows', () => {
    hydrate({ entries: [] });
    setMicroTargets({ calcium: 800 });
    openNutrientSheet({ view: 'trend', nutrient: 'calcium' });
    expect(bodyText()).toContain('No entries in the last 30 days');
    expect(bodyText()).toContain('0 of 30 days');

    document.querySelector<HTMLButtonElement>('[data-trend-range="90"]')?.click();
    expect(bodyText()).toContain('No entries in the last 90 days');
    expect(bodyText()).toContain('0 of 90 days');
    expect(document.querySelector('#nutrient-trend-chart')).toBeNull();
  });
});
