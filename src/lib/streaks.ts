import { addDays, daysBetween, fromKey, toKey } from './date';
import type { Entry } from './store';

export interface StreakCell {
  date: string;
  logged: boolean;
  kcal: number;
  targetHit: boolean;
}

export interface StreakSummary {
  /** Consecutive logged days ending today, or yesterday while today is still open. */
  current: number;
  /** Longest consecutive run anywhere in the diary. */
  best: number;
  /** Logged days inside the window. */
  loggedDays: number;
  windowDays: number;
  /** Logged days in the current calendar month. */
  thisMonth: number;
  todayLogged: boolean;
  /** Oldest first, ending today. */
  cells: StreakCell[];
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Reject impossible keys such as 2026-02-31, not just malformed ones. */
function isDateKey(value: string): boolean {
  return DATE_RE.test(value) && toKey(fromKey(value)) === value;
}

/**
 * A day counts when it has at least one entry. Today is a grace day: if it is
 * still empty, the current run ends yesterday instead of dropping to zero.
 */
export function streakSummary(
  entries: Entry[],
  options: { today: string; targetKcal: number; windowDays?: number }
): StreakSummary {
  const requested = options.windowDays ?? 90;
  const windowDays = Number.isFinite(requested)
    ? Math.min(365, Math.max(1, Math.floor(requested)))
    : 90;

  const today = options.today;
  const kcalByDay = new Map<string, number>();
  for (const entry of entries) {
    if (!isDateKey(entry.date) || !Number.isFinite(entry.kcal)) continue;
    // A planned future meal is in the diary, but it is not a streak yet.
    if (entry.date > today) continue;
    kcalByDay.set(entry.date, (kcalByDay.get(entry.date) ?? 0) + entry.kcal);
  }

  const todayLogged = kcalByDay.has(today);

  let cursor = todayLogged ? today : addDays(today, -1);
  let current = 0;
  // The cap only protects against a corrupted clock; real diaries are shorter.
  while (kcalByDay.has(cursor) && current < 3_650) {
    current++;
    cursor = addDays(cursor, -1);
  }

  const dates = [...kcalByDay.keys()].sort();
  let best = 0;
  let run = 0;
  let previous: string | null = null;
  for (const date of dates) {
    run = previous && daysBetween(previous, date) === 1 ? run + 1 : 1;
    if (run > best) best = run;
    previous = date;
  }

  const cells: StreakCell[] = [];
  let loggedDays = 0;
  const monthPrefix = `${today.slice(0, 7)}-`;
  let thisMonth = 0;
  for (const date of dates) {
    if (date.startsWith(monthPrefix)) thisMonth++;
  }

  for (let offset = windowDays - 1; offset >= 0; offset--) {
    const date = addDays(today, -offset);
    const logged = kcalByDay.has(date);
    const kcal = kcalByDay.get(date) ?? 0;
    if (logged) loggedDays++;
    cells.push({
      date,
      logged,
      kcal,
      targetHit:
        logged &&
        options.targetKcal > 0 &&
        kcal >= options.targetKcal * 0.9 &&
        kcal <= options.targetKcal * 1.1,
    });
  }

  return {
    current,
    best,
    loggedDays,
    windowDays,
    thisMonth,
    todayLogged,
    cells,
  };
}
