/**
 * Date helpers for logging one food into several days at once. Pure and
 * local-time, so the sheet stays simple and the rules are easy to test.
 */
import { addDays, daysBetween, fromKey, toKey } from './date';

export const MAX_LOG_DAYS = 7;

const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isDateKey(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
}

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

/** True only for a real calendar key, for callers that need the same check. */
export function isLogDate(value: string): boolean {
  return isDateKey(value) && toKey(fromKey(value)) === value;
}
