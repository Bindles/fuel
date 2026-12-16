import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import {
  ADAPTIVE_MAX_KCAL,
  ADAPTIVE_THRESHOLD_KCAL,
  suggestAdaptiveTarget,
} from '../src/lib/adaptive-target';
import { addDays, todayKey } from '../src/lib/date';
import {
  autoTargets,
  goalRateDelta,
  targetsForKcal,
  tdee,
  type Profile,
  type Targets,
} from '../src/lib/nutrition';
import {
  emptyState,
  getState,
  hydrate,
  targets,
} from '../src/lib/store';
import { renderProgress } from '../src/views/progress';

const LOSE: Profile = {
  sex: 'female',
  age: 35,
  heightCm: 165,
  weightKg: 70,
  activity: 'moderate',
  goal: 'lose',
  rateKgPerWeek: 0.5,
  units: 'metric',
};

const CURRENT: Targets = { kcal: 2300, protein: 120, carbs: 260, fat: 75, fiber: 31 };

describe('adaptive target maths', () => {
  test('goal rate uses the same 7,700 kcal per kg rule', () => {
    expect(goalRateDelta(LOSE)).toBeCloseTo(-550, 6);
    expect(goalRateDelta({ ...LOSE, goal: 'gain', rateKgPerWeek: 0.25 })).toBeCloseTo(275, 6);
    expect(goalRateDelta({ ...LOSE, goal: 'maintain', rateKgPerWeek: 1 })).toBe(0);
  });

  test('automatic targets and the shared energy helper agree', () => {
    for (const goal of ['lose', 'maintain', 'gain'] as const) {
      const profile = { ...LOSE, goal };
      expect(autoTargets(profile)).toEqual(
        targetsForKcal(profile, tdee(profile) + goalRateDelta(profile))
      );
    }
  });

  test('no suggestion without a plausible maintenance estimate', () => {
    expect(suggestAdaptiveTarget(LOSE, CURRENT, null)).toBeNull();
    expect(suggestAdaptiveTarget(LOSE, CURRENT, Number.NaN)).toBeNull();
    expect(suggestAdaptiveTarget(LOSE, CURRENT, 999)).toBeNull();
    expect(suggestAdaptiveTarget(LOSE, CURRENT, 6001)).toBeNull();
  });

  test('a current target within the threshold is left alone', () => {
    const profile = { ...LOSE, goal: 'maintain' } satisfies Profile;
    const at = (kcal: number): Targets => ({ ...CURRENT, kcal });

    expect(suggestAdaptiveTarget(profile, at(2255), 2400)).toBeNull();
    expect(suggestAdaptiveTarget(profile, at(2250), 2400)).not.toBeNull();
    expect(ADAPTIVE_THRESHOLD_KCAL).toBe(150);
  });

  test('a loss goal suggests maintenance minus the rate offset', () => {
    const suggestion = suggestAdaptiveTarget(LOSE, CURRENT, 2600);
    expect(suggestion).not.toBeNull();
    expect(suggestion?.suggested).toEqual({
      kcal: 2050,
      protein: 140,
      carbs: 260,
      fat: 50,
      fiber: 29,
    });
    expect(suggestion?.goalDelta).toBeCloseTo(-550, 6);
    expect(suggestion?.deltaKcal).toBe(-250);
    expect(suggestion?.floored).toBe(false);
    expect(suggestion?.capped).toBe(false);
    expect(suggestion?.reason).toContain('Observed maintenance is 2,600 kcal/day.');
    expect(suggestion?.reason).toContain('losing fat at 0.50 kg/week');
    expect(suggestion?.reason).toContain('2,050 kcal');
    expect(suggestion?.reason).toContain('550 kcal below maintenance');
    expect(suggestion?.reason).toContain('250 kcal lower than your current 2,300 kcal target');
  });

  test('maintaining suggests observed maintenance with recomputed macros', () => {
    const suggestion = suggestAdaptiveTarget(
      { ...LOSE, goal: 'maintain' },
      { ...CURRENT, kcal: 2000 },
      2400
    );
    expect(suggestion?.suggested).toEqual({
      kcal: 2400,
      protein: 126,
      carbs: 341,
      fat: 59,
      fiber: 34,
    });
    expect(suggestion?.goalDelta).toBe(0);
    expect(suggestion?.deltaKcal).toBe(400);
    expect(suggestion?.reason).toContain('For maintaining');
    expect(suggestion?.reason).toContain('400 kcal higher than your current 2,000 kcal target');
    expect(suggestion?.reason).not.toContain('above maintenance');
  });

  test('a gain goal suggests maintenance plus the rate offset', () => {
    const suggestion = suggestAdaptiveTarget(
      { ...LOSE, goal: 'gain', rateKgPerWeek: 0.25 },
      { ...CURRENT, kcal: 2400 },
      2400
    );
    expect(suggestion?.suggested.kcal).toBe(2675);
    expect(suggestion?.suggested.protein).toBe(126);
    expect(suggestion?.suggested.fat).toBe(65);
    expect(suggestion?.suggested.carbs).toBe(397);
    expect(suggestion?.suggested.fiber).toBe(37);
    expect(suggestion?.goalDelta).toBeCloseTo(275, 6);
    expect(suggestion?.deltaKcal).toBe(275);
    expect(suggestion?.reason).toContain('building muscle at 0.25 kg/week');
    expect(suggestion?.reason).toContain('275 kcal above maintenance');
    expect(suggestion?.reason).toContain('275 kcal higher');
  });

  test('the intake floor limits a low suggestion and says so', () => {
    const female = suggestAdaptiveTarget(
      { ...LOSE, rateKgPerWeek: 1 },
      CURRENT,
      2000
    );
    expect(female?.suggested.kcal).toBe(1200);
    expect(female?.floored).toBe(true);
    expect(female?.reason).toContain('1,200 kcal intake floor');
    expect(female?.deltaKcal).toBe(-1100);

    const male = suggestAdaptiveTarget(
      { ...LOSE, sex: 'male', rateKgPerWeek: 1 },
      CURRENT,
      2000
    );
    expect(male?.suggested.kcal).toBe(1500);
    expect(male?.floored).toBe(true);
    expect(male?.reason).toContain('1,500 kcal intake floor');
  });

  test('the custom-target ceiling limits a high suggestion and says so', () => {
    const suggestion = suggestAdaptiveTarget(
      { ...LOSE, sex: 'male', goal: 'gain', rateKgPerWeek: 1 },
      { ...CURRENT, kcal: 5000 },
      5800
    );
    expect(ADAPTIVE_MAX_KCAL).toBe(6000);
    expect(suggestion?.suggested.kcal).toBe(6000);
    expect(suggestion?.capped).toBe(true);
    expect(suggestion?.floored).toBe(false);
    expect(suggestion?.reason).toContain('6,000 kcal upper bound');
    expect(suggestion?.reason).toContain('1,100 kcal above maintenance');
  });

  test('suggested macros reconcile with the calorie target', () => {
    for (const goal of ['lose', 'maintain', 'gain'] as const) {
      const profile = { ...LOSE, goal };
      const suggestion = suggestAdaptiveTarget(profile, { ...CURRENT, kcal: 1000 }, 2500);
      expect(suggestion).not.toBeNull();
      const t = suggestion!.suggested;
      const fromMacros = t.protein * 4 + t.carbs * 4 + t.fat * 9;
      expect(Math.abs(fromMacros - t.kcal)).toBeLessThan(40);
      expect(t.fiber).toBe(Math.round((t.kcal / 1000) * 14));
      expect(t.protein).toBe(Math.round(profile.weightKg * (goal === 'lose' ? 2 : 1.8)));
    }
  });

  test('the pure suggestion never mutates its inputs', () => {
    const profile = { ...LOSE };
    const current = { ...CURRENT };
    const profileBefore = { ...profile };
    const currentBefore = { ...current };

    suggestAdaptiveTarget(profile, current, 2600);

    expect(profile).toEqual(profileBefore);
    expect(current).toEqual(currentBefore);
  });
});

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

/** Ten 2,400 kcal days and two equal 80 kg weigh-ins ten days apart. */
function seedMaintenanceDiary(): void {
  const state = emptyState();
  const today = todayKey();
  for (let index = 0; index < 10; index++) {
    state.entries.push({
      id: `meal-${index}`,
      date: addDays(today, -index),
      meal: 'breakfast',
      name: 'Test day',
      kcal: 2400,
      p: 120,
      c: 300,
      f: 80,
      fiber: 30,
      at: index,
    });
  }
  state.weights = [
    { date: addDays(today, -10), kg: 80 },
    { date: today, kg: 80 },
  ];
  hydrate(state);
}

beforeEach(() => {
  installDom();
  hydrate(emptyState());
});

afterEach(() => {
  document.querySelectorAll('dialog').forEach((dialog) => dialog.remove());
  document.body.replaceChildren();
  window.close();
});

describe('Progress adaptive target suggestion', () => {
  test('shows no suggestion until enough logged days and weigh-ins exist', () => {
    const host = document.createElement('div');
    document.body.append(host);

    renderProgress(host, 7, () => undefined);

    expect(host.querySelector('[data-adaptive-target]')).toBeNull();
    expect(host.querySelector('[data-apply-adaptive-target]')).toBeNull();
    expect(host.textContent).toContain('Maintenance estimate appears after 10 logged days');
  });

  test('shows the suggested target and applies it only when the button is pressed', () => {
    seedMaintenanceDiary();
    const expected = suggestAdaptiveTarget(
      getState().settings.profile,
      targets(),
      2400
    );
    expect(expected).not.toBeNull();
    const profileBefore = JSON.parse(JSON.stringify(getState().settings.profile));

    const host = document.createElement('div');
    document.body.append(host);
    let renders = 0;
    const setDays = (next: 7 | 30): void => {
      renders++;
      renderProgress(host, next, setDays);
    };
    renderProgress(host, 7, setDays);

    const panel = host.querySelector<HTMLElement>('[data-adaptive-target]');
    expect(panel).not.toBeNull();
    expect(panel?.textContent).toContain(`Suggested target: ${expected!.suggested.kcal.toLocaleString('en-US')} kcal`);
    expect(panel?.textContent).toContain(`Protein ${expected!.suggested.protein} g`);
    expect(panel?.textContent).toContain(`carbs ${expected!.suggested.carbs} g`);
    expect(panel?.textContent).toContain(`fat ${expected!.suggested.fat} g`);
    expect(panel?.textContent).toContain(`fibre ${expected!.suggested.fiber} g`);
    expect(panel?.textContent).toContain('Observed maintenance is 2,400 kcal/day.');
    expect(panel?.textContent).toContain('Nothing changes unless you apply it');
    expect(panel?.textContent).toContain('applying saves these as manual targets');

    // Rendering the suggestion must not change targets or the profile.
    expect(getState().settings.manual).toBe(false);
    expect(targets()).toEqual(autoTargets(getState().settings.profile));
    expect(JSON.parse(JSON.stringify(getState().settings.profile))).toEqual(profileBefore);

    const button = panel!.querySelector<HTMLButtonElement>('[data-apply-adaptive-target]');
    expect(button?.textContent).toBe('Use suggested target');
    button!.click();

    expect(getState().settings.manual).toBe(true);
    expect(targets()).toEqual(expected!.suggested);
    expect(JSON.parse(JSON.stringify(getState().settings.profile))).toEqual(profileBefore);
    expect(renders).toBe(1);
    // The repaint sees targets that match the suggestion, so the offer is gone.
    expect(host.querySelector('[data-adaptive-target]')).toBeNull();
    expect(host.textContent).toContain('Estimated maintenance 2,400 kcal');
  });
});
