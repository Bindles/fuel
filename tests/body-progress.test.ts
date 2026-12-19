import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { addDays, todayKey } from '../src/lib/date';
import { bodyChange, goalProgress, type BodyReadings } from '../src/lib/body-progress';
import { emptyState, hydrate } from '../src/lib/store';
import { renderProgress } from '../src/views/progress';

describe('body change over a window', () => {
  const weights = [
    { date: '2026-11-30', kg: 85 }, // older than the 30-day window
    { date: '2026-12-05', kg: 82 },
    { date: '2026-12-20', kg: 80 },
    { date: '2027-01-02', kg: 70 }, // after today, ignored
  ];
  const source: BodyReadings = { weights, vitals: [], measurements: [] };

  test('measures from the earliest reading inside the window to the latest', () => {
    // Window for 2026-12-31 is 2026-12-02 to 2026-12-31.
    const change = bodyChange('weight', source, '2026-12-31');
    expect(change).toEqual({
      readings: 2,
      latest: 80,
      latestDate: '2026-12-20',
      baseline: 82,
      baselineDate: '2026-12-05',
      change: -2,
      windowDays: 30,
    });
  });

  test('a reading exactly on the window start counts', () => {
    const change = bodyChange('weight', source, '2027-01-03');
    // Window is 2026-12-05 to 2027-01-03; the future reading is now in range.
    expect(change.readings).toBe(3);
    expect(change.baselineDate).toBe('2026-12-05');
    expect(change.latest).toBe(70);
    expect(change.change).toBe(-12);
  });

  test('one reading in the window has a latest value but no change', () => {
    const change = bodyChange(
      'weight',
      { ...source, weights: [{ date: '2026-12-20', kg: 80 }] },
      '2026-12-31'
    );
    expect(change.readings).toBe(1);
    expect(change.latest).toBe(80);
    expect(change.latestDate).toBe('2026-12-20');
    expect(change.baseline).toBe(80);
    expect(change.change).toBeNull();
  });

  test('no reading in the window keeps the latest value and has no change', () => {
    const change = bodyChange(
      'weight',
      { ...source, weights: [{ date: '2026-11-30', kg: 85 }] },
      '2026-12-31'
    );
    expect(change.readings).toBe(0);
    expect(change.latest).toBe(85);
    expect(change.latestDate).toBe('2026-11-30');
    expect(change.baseline).toBeNull();
    expect(change.change).toBeNull();
  });

  test('no readings, only future readings or a bad date give an empty result', () => {
    const none = bodyChange('weight', { weights: [], vitals: [], measurements: [] }, '2026-12-31');
    expect(none).toMatchObject({ readings: 0, latest: null, latestDate: null, baseline: null, change: null });
    const future = bodyChange(
      'weight',
      { weights: [{ date: '2027-01-05', kg: 79 }], vitals: [], measurements: [] },
      '2026-12-31'
    );
    expect(future).toMatchObject({ readings: 0, latest: null, change: null });
    expect(bodyChange('weight', source, 'not-a-date')).toMatchObject({ readings: 0, latest: null });
  });

  test('each measurement field tracks its own readings', () => {
    const measurements = [
      { date: '2026-12-03', waist: 90, hips: 104 },
      { date: '2026-12-15', waist: 88 },
      { date: '2026-12-28', hips: 103 },
    ];
    const body: BodyReadings = { weights: [], vitals: [], measurements };
    const waist = bodyChange('waist', body, '2026-12-31');
    expect(waist).toMatchObject({
      readings: 2,
      latest: 88,
      latestDate: '2026-12-15',
      baseline: 90,
      change: -2,
    });
    const hips = bodyChange('hips', body, '2026-12-31');
    expect(hips).toMatchObject({
      readings: 2,
      latest: 103,
      latestDate: '2026-12-28',
      baseline: 104,
      change: -1,
    });
    expect(bodyChange('chest', body, '2026-12-31')).toMatchObject({ readings: 0, latest: null, change: null });
  });

  test('body fat comes from vitals and ignores logs without it', () => {
    const body: BodyReadings = {
      weights: [],
      vitals: [
        { date: '2026-12-03', bodyFat: 24 },
        { date: '2026-12-10' },
        { date: '2026-12-20', bodyFat: 23.2 },
      ],
      measurements: [],
    };
    const change = bodyChange('bodyFat', body, '2026-12-31');
    expect(change.readings).toBe(2);
    expect(change.latest).toBe(23.2);
    expect(change.baseline).toBe(24);
    expect(change.change).toBeCloseTo(-0.8, 6);
  });

  test('a custom window length is respected', () => {
    const change = bodyChange('weight', source, '2026-12-31', 60);
    expect(change.windowDays).toBe(60);
    // 60 days back from 2026-12-31 is 2026-11-02, so the 2026-11-30 reading counts.
    expect(change.readings).toBe(3);
    expect(change.baseline).toBe(85);
    expect(change.change).toBe(-5);
  });
});

describe('goal progress', () => {
  test('losing weight counts the percent covered and what is left', () => {
    expect(goalProgress(90, 85, 80)).toEqual({
      percent: 50,
      remainingKg: 5,
      reached: false,
      direction: 'lose',
    });
    expect(goalProgress(90, 89, 80)?.percent).toBe(10);
  });

  test('moving away from a loss goal clamps at zero', () => {
    const progress = goalProgress(90, 93, 80)!;
    expect(progress.percent).toBe(0);
    expect(progress.remainingKg).toBe(13);
    expect(progress.reached).toBe(false);
  });

  test('reaching or passing the goal reports 100 percent and nothing left', () => {
    expect(goalProgress(90, 80, 80)).toMatchObject({ percent: 100, remainingKg: 0, reached: true });
    expect(goalProgress(90, 77.5, 80)).toMatchObject({ percent: 100, remainingKg: 0, reached: true });
  });

  test('gaining weight works in the other direction', () => {
    const progress = goalProgress(60, 63, 70)!;
    expect(progress).toMatchObject({ percent: 30, remainingKg: 7, reached: false, direction: 'gain' });
    expect(goalProgress(60, 58, 70)?.percent).toBe(0);
    expect(goalProgress(60, 70, 70)).toMatchObject({ percent: 100, remainingKg: 0, reached: true });
    expect(goalProgress(60, 71, 70)).toMatchObject({ percent: 100, remainingKg: 0, reached: true });
  });

  test('a goal equal to the start is a maintain goal', () => {
    expect(goalProgress(80, 80, 80)).toMatchObject({ percent: 100, remainingKg: 0, reached: true, direction: 'maintain' });
    expect(goalProgress(80, 81, 80)).toMatchObject({ percent: 0, remainingKg: 1, reached: false, direction: 'maintain' });
    expect(goalProgress(80, 80.01, 80)?.reached).toBe(true);
  });

  test('invalid inputs give null', () => {
    for (const bad of [0, -5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(goalProgress(bad, 80, 75)).toBeNull();
      expect(goalProgress(85, bad, 75)).toBeNull();
      expect(goalProgress(85, 80, bad)).toBeNull();
    }
    expect(goalProgress(85, 80, 0)).toBeNull();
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
  runtime.requestAnimationFrame = (callback: (time: number) => void) => {
    setTimeout(() => callback(performance.now()), 0);
    return 0;
  };
  runtime.cancelAnimationFrame = () => {};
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

function click(element: Element | null): void {
  element?.dispatchEvent(new window.Event('click', { bubbles: true }) as unknown as Event);
}

function seedBody(goalWeightKg?: number): void {
  const today = todayKey();
  const d = (offset: number): string => addDays(today, offset);
  const state = emptyState();
  if (goalWeightKg !== undefined) state.settings.profile.goalWeightKg = goalWeightKg;
  state.weights = [
    { date: d(-45), kg: 90 },
    { date: d(-20), kg: 87 },
    { date: d(-1), kg: 85 },
  ];
  state.measurements = [
    { date: d(-40), waist: 90, hips: 104 },
    { date: d(-25), waist: 89 },
    { date: d(-5), waist: 88 },
    { date: d(-3), hips: 103 },
    { date: d(-100), chest: 100 },
  ];
  state.vitals = [
    { date: d(-35), bodyFat: 24.4 },
    { date: d(-20), bodyFat: 24 },
    { date: d(-3), bodyFat: 23.2 },
  ];
  hydrate(state);
}

describe('Progress body cards', () => {
  test('shows goal progress, 30-day measurement changes and the measurement trend', () => {
    seedBody(80);
    const host = document.createElement('div');
    document.body.append(host);
    renderProgress(host, 30, () => undefined);

    // Goal progress from the earliest weigh-in (90 kg) to the goal (80 kg).
    const progress = host.querySelector('[data-goal-progress]');
    expect(progress?.textContent).toContain('50% of the way to 80.0 kg');
    expect(progress?.textContent).toContain('5.0 kg to go');

    // Measurement tiles: latest value and 30-day change.
    const tiles = [...host.querySelectorAll('.measure-grid .measure')].map((tile) => tile.textContent ?? '');
    expect(tiles.some((text) => text.includes('Waist') && text.includes('88.0 cm') && text.includes('−1.0 cm in 30 days'))).toBe(true);
    expect(tiles.some((text) => text.includes('Hips') && text.includes('103.0 cm') && text.includes('one reading in 30 days'))).toBe(true);
    expect(tiles.some((text) => text.includes('Chest') && text.includes('100.0 cm') && text.includes('no reading in 30 days'))).toBe(true);

    // Chips exist only for fields with data, and the selected field has a chart.
    const picks = [...host.querySelectorAll<HTMLButtonElement>('[data-measure-pick]')].map((chip) => chip.dataset.measurePick);
    expect(picks).toEqual(['waist', 'hips', 'chest']);
    expect(host.querySelector('[data-measure-pick="waist"]')?.classList.contains('is-on')).toBe(true);
    expect(host.querySelector('[data-measure-pick="waist"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(host.querySelector('#measure-chart-box')?.getAttribute('data-measure-metric')).toBe('waist');
    expect(host.querySelector('#measure-chart')).not.toBeNull();
    expect(host.querySelector('[data-measure-change]')?.textContent).toBe('Waist · −2.0 cm over 90 days · now 88.0 cm.');
    const axis = host.querySelector('#measure-chart-box .chart__axis');
    expect(axis?.children.length).toBe(2);

    // Vitals: body-fat 30-day change on its tile.
    const vitalTiles = [...host.querySelectorAll('.measure-grid .measure')].map((tile) => tile.textContent ?? '');
    expect(vitalTiles.some((text) => text.includes('Body fat') && text.includes('23.2%') && text.includes('−0.8% in 30 days'))).toBe(true);

    // Switching chips updates the selected state and the chart block.
    click(host.querySelector('[data-measure-pick="hips"]'));
    expect(host.querySelector('[data-measure-pick="hips"]')?.classList.contains('is-on')).toBe(true);
    expect(host.querySelector('[data-measure-pick="hips"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(host.querySelector('[data-measure-pick="waist"]')?.classList.contains('is-on')).toBe(false);
    expect(host.querySelector('#measure-chart-box')?.getAttribute('data-measure-metric')).toBe('hips');
    expect(host.querySelector('[data-measure-change]')?.textContent).toBe('Hips · −1.0 cm over 90 days · now 103.0 cm.');
    expect(host.querySelector('#measure-chart')).not.toBeNull();

    // A field with only an old reading still has a chip and a clear message.
    click(host.querySelector('[data-measure-pick="chest"]'));
    expect(host.querySelector('#measure-chart-box')?.getAttribute('data-measure-metric')).toBe('chest');
    expect(host.querySelector('#measure-chart-box')?.textContent).toContain('No chest readings in the last 90 days.');
    expect(host.querySelector('#measure-chart')).toBeNull();
  });

  test('shows one reading clearly in the 90-day chart', () => {
    const today = todayKey();
    const state = emptyState();
    state.measurements = [{ date: addDays(today, -10), arm: 34.5 }];
    hydrate(state);
    const host = document.createElement('div');
    document.body.append(host);
    renderProgress(host, 30, () => undefined);
    expect(host.querySelector('[data-measure-pick="arm"]')).not.toBeNull();
    expect(host.querySelector('[data-measure-change]')?.textContent).toBe('Arm: one reading in the last 90 days (34.5 cm).');
    expect(host.querySelectorAll('#measure-chart-box .chart__axis span').length).toBe(1);
  });

  test('draws no goal progress without a goal weight', () => {
    seedBody(undefined);
    const host = document.createElement('div');
    document.body.append(host);
    renderProgress(host, 30, () => undefined);
    expect(host.querySelector('[data-goal-progress]')).toBeNull();
    expect(host.textContent).not.toContain('% of the way');
  });

  test('says when the goal is reached or passed', () => {
    const host = document.createElement('div');
    document.body.append(host);

    seedBody(85);
    renderProgress(host, 30, () => undefined);
    expect(host.querySelector('[data-goal-progress]')?.textContent).toContain('Goal reached · 85.0 kg.');
    expect(host.querySelector('[data-goal-progress]')?.classList.contains('is-done')).toBe(true);

    seedBody(86);
    renderProgress(host, 30, () => undefined);
    const passed = host.querySelector('[data-goal-progress]');
    expect(passed?.textContent).toContain('Goal passed');
    expect(passed?.textContent).toContain('1.0 kg below your 86.0 kg goal');
  });

  test('shows goal progress from weigh-ins even when the last one is older than 30 days', () => {
    const today = todayKey();
    const state = emptyState();
    state.settings.profile.goalWeightKg = 80;
    state.weights = [
      { date: addDays(today, -60), kg: 95 },
      { date: addDays(today, -45), kg: 90 },
    ];
    hydrate(state);
    const host = document.createElement('div');
    document.body.append(host);
    renderProgress(host, 30, () => undefined);
    const progress = host.querySelector('[data-goal-progress]');
    expect(progress?.textContent).toContain('33% of the way to 80.0 kg');
    expect(progress?.textContent).toContain('10.0 kg to go');
    // No weigh-in in the 30-day trend window, so the chart is still empty.
    expect(host.querySelector('#weight-chart')).toBeNull();
  });

  test('says progress starts with the first weigh-in when a goal has no weigh-ins yet', () => {
    const state = emptyState();
    state.settings.profile.goalWeightKg = 80;
    hydrate(state);
    const host = document.createElement('div');
    document.body.append(host);
    renderProgress(host, 30, () => undefined);
    expect(host.querySelector('[data-goal-progress]')?.textContent).toBe(
      'No weigh-ins yet · progress toward 80.0 kg starts with your first weigh-in.'
    );
  });

  test('keeps the body-fat tile when the newest vitals check-in left body fat blank', () => {
    const today = todayKey();
    const state = emptyState();
    state.vitals = [
      { date: addDays(today, -20), bodyFat: 24 },
      { date: addDays(today, -3), bodyFat: 23.2 },
      { date: addDays(today, -1), sleepHours: 7.5 },
    ];
    hydrate(state);
    const host = document.createElement('div');
    document.body.append(host);
    renderProgress(host, 30, () => undefined);
    const tiles = [...host.querySelectorAll('.measure-grid .measure')].map((tile) => tile.textContent ?? '');
    expect(tiles.some((text) => text.includes('Body fat') && text.includes('23.2%') && text.includes('−0.8% in 30 days'))).toBe(true);
    expect(tiles.some((text) => text.includes('Sleep') && text.includes('7.5 h'))).toBe(true);
  });

  test('does not count a reading from before the 30-day window as a change', () => {
    const today = todayKey();
    const state = emptyState();
    state.measurements = [
      { date: addDays(today, -40), waist: 95 },
      { date: addDays(today, -2), waist: 92 },
    ];
    hydrate(state);
    const host = document.createElement('div');
    document.body.append(host);
    renderProgress(host, 30, () => undefined);
    const tile = [...host.querySelectorAll('.measure-grid .measure')].find((item) => item.textContent?.includes('Waist'));
    expect(tile?.textContent).toContain('92.0 cm');
    expect(tile?.textContent).toContain('one reading in 30 days');
    // The 90-day chart still compares both readings.
    expect(host.querySelector('[data-measure-change]')?.textContent).toBe('Waist · −3.0 cm over 90 days · now 92.0 cm.');
  });
});
