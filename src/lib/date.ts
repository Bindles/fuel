/** Local, dependency-free date helpers. All keys are local-time YYYY-MM-DD. */

export const DAY_MS = 86_400_000;

export function toKey(date: Date): string {
  const y = date.getFullYear();
  const m = `${date.getMonth() + 1}`.padStart(2, '0');
  const d = `${date.getDate()}`.padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function fromKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function todayKey(): string {
  return toKey(new Date());
}

const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** True only for a real calendar key such as 2026-12-13, not 2026-02-31. */
export function isDateKey(value: string): boolean {
  return DATE_KEY_RE.test(value) && toKey(fromKey(value)) === value;
}

export function addDays(key: string, delta: number): string {
  const date = fromKey(key);
  date.setDate(date.getDate() + delta);
  return toKey(date);
}

export function daysBetween(a: string, b: string): number {
  return Math.round((fromKey(b).getTime() - fromKey(a).getTime()) / DAY_MS);
}

/** Monday-based start of the week containing `key`. */
export function weekStartKey(key: string): string {
  const date = fromKey(key);
  const offset = (date.getDay() + 6) % 7;
  date.setDate(date.getDate() - offset);
  return toKey(date);
}

const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Today" / "Yesterday" / "Fri, Nov 28" */
export function dayLabel(key: string): string {
  const delta = daysBetween(key, todayKey());
  if (delta === 0) return 'Today';
  if (delta === 1) return 'Yesterday';
  if (delta === -1) return 'Tomorrow';
  const d = fromKey(key);
  const base = `${WEEKDAY[d.getDay()]}, ${MONTH[d.getMonth()]} ${d.getDate()}`;
  return d.getFullYear() === new Date().getFullYear() ? base : `${base}, ${d.getFullYear()}`;
}

export function longDate(key: string): string {
  const d = fromKey(key);
  return `${WEEKDAY[d.getDay()]}, ${MONTH[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
}

export function monthDay(key: string): string {
  const d = fromKey(key);
  return `${MONTH[d.getMonth()]} ${d.getDate()}`;
}
