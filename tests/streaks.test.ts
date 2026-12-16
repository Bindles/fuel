import { describe, expect, test } from 'bun:test';
import { addDays } from '../src/lib/date';
import { streakSummary } from '../src/lib/streaks';
import type { Entry } from '../src/lib/store';

const TODAY = '2026-12-13';
let seq = 0;

function entry(date: string, kcal = 2_000): Entry {
  seq += 1;
  return {
    id: `streak-${seq}`,
    date,
    meal: 'breakfast',
    name: 'Test food',
    kcal,
    p: 0,
    c: 0,
    f: 0,
    fiber: 0,
    at: seq,
  };
}

function on(dates: string[], kcal = 2_000): Entry[] {
  return dates.map((date) => entry(date, kcal));
}

describe('streakSummary', () => {
  test('an empty diary has no streak and a full window of empty cells', () => {
    const summary = streakSummary([], { today: TODAY, targetKcal: 2_000 });
    expect(summary).toMatchObject({
      current: 0,
      best: 0,
      loggedDays: 0,
      windowDays: 90,
      thisMonth: 0,
      todayLogged: false,
    });
    expect(summary.cells).toHaveLength(90);
    expect(summary.cells[0]?.date).toBe(addDays(TODAY, -89));
    expect(summary.cells.at(-1)?.date).toBe(TODAY);
    expect(summary.cells.every((cell) => !cell.logged && cell.kcal === 0)).toBe(true);
  });

  test('counts a run that includes today', () => {
    const summary = streakSummary(on(['2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13']), {
      today: TODAY,
      targetKcal: 2_000,
    });
    expect(summary.current).toBe(4);
    expect(summary.best).toBe(4);
    expect(summary.todayLogged).toBe(true);
    expect(summary.loggedDays).toBe(4);
  });

  test('today is a grace day when yesterday is logged', () => {
    const summary = streakSummary(on(['2026-12-10', '2026-12-11', '2026-12-12']), {
      today: TODAY,
      targetKcal: 2_000,
    });
    expect(summary.current).toBe(3);
    expect(summary.best).toBe(3);
    expect(summary.todayLogged).toBe(false);
    expect(summary.cells.at(-1)).toMatchObject({ date: TODAY, logged: false });
  });

  test('a gap resets the current run and the best records the longer side', () => {
    const summary = streakSummary(
      on(['2026-12-01', '2026-12-02', '2026-12-04', '2026-12-05', '2026-12-06']),
      { today: '2026-12-06', targetKcal: 2_000 }
    );
    expect(summary.current).toBe(3);
    expect(summary.best).toBe(3);
    expect(summary.loggedDays).toBe(5);
  });

  test('best can sit outside the display window', () => {
    const old = ['2026-01-01', '2026-01-02', '2026-01-03', '2026-01-04', '2026-01-05'];
    const summary = streakSummary(on([...old, '2026-12-12', '2026-12-13']), {
      today: TODAY,
      targetKcal: 2_000,
      windowDays: 7,
    });
    expect(summary.windowDays).toBe(7);
    expect(summary.best).toBe(5);
    expect(summary.current).toBe(2);
    expect(summary.loggedDays).toBe(2);
    expect(summary.cells).toHaveLength(7);
  });

  test('current and this month cross a month boundary correctly', () => {
    const summary = streakSummary(
      on(['2026-11-29', '2026-11-30', '2026-12-01']),
      { today: '2026-12-01', targetKcal: 2_000 }
    );
    expect(summary.current).toBe(3);
    expect(summary.best).toBe(3);
    expect(summary.thisMonth).toBe(1);
    expect(summary.todayLogged).toBe(true);
  });

  test('targetHit includes both 90% and 110% edges', () => {
    const empty = streakSummary([], { today: TODAY, targetKcal: 2_000, windowDays: 4 });
    expect(empty.cells.every((cell) => !cell.targetHit)).toBe(true);

    const edges = streakSummary(
      [
        entry('2026-12-10', 1_799),
        entry('2026-12-11', 1_800),
        entry('2026-12-12', 2_200),
        entry('2026-12-13', 2_201),
      ],
      { today: TODAY, targetKcal: 2_000, windowDays: 4 }
    );
    expect(edges.cells.map((cell) => cell.targetHit)).toEqual([false, true, true, false]);
  });

  test('targetHit is false when there is no target', () => {
    const summary = streakSummary(on([TODAY]), { today: TODAY, targetKcal: 0 });
    expect(summary.cells.at(-1)?.targetHit).toBe(false);
  });

  test('unsorted and duplicate entries are summed by day', () => {
    const summary = streakSummary(
      [entry('2026-12-10', 1_000), entry('2026-12-10', 500), entry('2026-12-08', 2_000)],
      { today: TODAY, targetKcal: 2_000 }
    );
    expect(summary.loggedDays).toBe(2);
    const cell = summary.cells.find((item) => item.date === '2026-12-10');
    expect(cell).toMatchObject({ logged: true, kcal: 1_500, targetHit: false });
    expect(summary.best).toBe(1);
  });

  test('impossible and malformed dates are ignored', () => {
    const summary = streakSummary(
      [entry('not-a-date'), entry('2026-02-31'), entry('2026-12-13')],
      { today: TODAY, targetKcal: 2_000 }
    );
    expect(summary.current).toBe(1);
    expect(summary.best).toBe(1);
    expect(summary.loggedDays).toBe(1);
  });

  test('future planned entries do not count until their day', () => {
    const summary = streakSummary(
      on([addDays(TODAY, -1), TODAY, addDays(TODAY, 1), addDays(TODAY, 2)]),
      { today: TODAY, targetKcal: 2_000 }
    );
    expect(summary.current).toBe(2);
    expect(summary.best).toBe(2);
    expect(summary.thisMonth).toBe(2);
    expect(summary.loggedDays).toBe(2);
  });

  test('windowDays is capped and defaults to 90', () => {
    expect(streakSummary([], { today: TODAY, targetKcal: 2_000 }).windowDays).toBe(90);
    expect(
      streakSummary([], { today: TODAY, targetKcal: 2_000, windowDays: 1_000 }).cells
    ).toHaveLength(365);
    expect(
      streakSummary([], { today: TODAY, targetKcal: 2_000, windowDays: 0 }).cells
    ).toHaveLength(1);
  });
});
