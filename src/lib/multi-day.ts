/**
 * Date helpers for logging one food into several days at once. Pure and
 * local-time, so the sheet stays simple and the rules are easy to test.
 */
import { addDays, daysBetween, fromKey, isDateKey } from './date';

export const MAX_LOG_DAYS = 7;

const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/** Today first, then consecutive local days. At most seven, the diary batch limit. */
export function nextDateKeys(today: string, count = MAX_LOG_DAYS): string[] {
  if (!isDateKey(today)) return [];
  const total = Math.max(0, Math.min(MAX_LOG_DAYS, Math.floor(count)));
  return Array.from({ length: total }, (_, index) => addDays(today, index));
}

/** `Today`, `Tomorrow`, then a short weekday and day number such as `Mon 15`. */
export function dayChipLabel(date: string, today: string): string {
  if (!isDateKey(date) || !isDateKey(today)) return '';
  const delta = daysBetween(today, date);
  if (delta === 0) return 'Today';
  if (delta === 1) return 'Tomorrow';
  const d = fromKey(date);
  return `${WEEKDAY[d.getDay()]} ${d.getDate()}`;
}

/**
 * Add or remove one day, keeping the caller's order and never passing the
 * seven-day batch limit. Invalid keys are ignored, and duplicates collapse.
 */
export function toggleDate(dates: string[], date: string): string[] {
  const unique = [...new Set((Array.isArray(dates) ? dates : []).filter(isDateKey))];
  if (!isDateKey(date)) return unique;
  if (unique.includes(date)) return unique.filter((item) => item !== date);
  if (unique.length >= MAX_LOG_DAYS) return unique;
  return [...unique, date];
}
