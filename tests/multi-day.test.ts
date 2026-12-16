import { describe, expect, test } from 'bun:test';
import { isDateKey } from '../src/lib/date';
import {
  dayChipLabel,
  MAX_LOG_DAYS,
  nextDateKeys,
  toggleDate,
} from '../src/lib/multi-day';

describe('multi-day date window', () => {
  test('starts on the chosen day and gives seven consecutive keys', () => {
    expect(nextDateKeys('2026-12-13')).toEqual([
      '2026-12-13',
      '2026-12-14',
      '2026-12-15',
      '2026-12-16',
      '2026-12-17',
      '2026-12-18',
      '2026-12-19',
    ]);
    expect(nextDateKeys('2026-12-13').length).toBe(MAX_LOG_DAYS);
  });

  test('crosses a month and a year without losing a day', () => {
    expect(nextDateKeys('2026-12-29')).toEqual([
      '2026-12-29',
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
      '2027-01-03',
      '2027-01-04',
    ]);
  });

  test('keeps February 29 in a leap year', () => {
    expect(nextDateKeys('2028-02-27', 4)).toEqual([
      '2028-02-27',
      '2028-02-28',
      '2028-02-29',
      '2028-03-01',
    ]);
  });

  test('does not skip or repeat a day across daylight-saving changes', () => {
    // US DST starts on 8 March 2026 and ends on 1 November 2026.
    expect(nextDateKeys('2026-03-07', 4)).toEqual([
      '2026-03-07',
      '2026-03-08',
      '2026-03-09',
      '2026-03-10',
    ]);
    expect(nextDateKeys('2026-10-31', 4)).toEqual([
      '2026-10-31',
      '2026-11-01',
      '2026-11-02',
      '2026-11-03',
    ]);
  });

  test('clamps the count and rejects impossible keys', () => {
    expect(nextDateKeys('2026-12-13', 0)).toEqual([]);
    expect(nextDateKeys('2026-12-13', -4)).toEqual([]);
    expect(nextDateKeys('2026-12-13', 3.9)).toHaveLength(3);
    expect(nextDateKeys('2026-12-13', 99)).toHaveLength(MAX_LOG_DAYS);
    expect(nextDateKeys('2026-02-30')).toEqual([]);
    expect(nextDateKeys('2026-1-1')).toEqual([]);
    expect(nextDateKeys('not-a-date')).toEqual([]);
    expect(nextDateKeys('')).toEqual([]);
  });
});

describe('multi-day labels', () => {
  test('names today and tomorrow, then uses weekday and day number', () => {
    expect(dayChipLabel('2026-12-13', '2026-12-13')).toBe('Today');
    expect(dayChipLabel('2026-12-14', '2026-12-13')).toBe('Tomorrow');
    expect(dayChipLabel('2026-12-15', '2026-12-13')).toBe('Tue 15');
    expect(dayChipLabel('2027-01-02', '2026-12-13')).toBe('Sat 2');
  });

  test('a past day gets a short label, and a bad key gets nothing', () => {
    expect(dayChipLabel('2026-12-12', '2026-12-13')).toBe('Sat 12');
    expect(dayChipLabel('2026-02-30', '2026-12-13')).toBe('');
    expect(dayChipLabel('2026-12-13', 'bad')).toBe('');
  });
});

describe('multi-day selection', () => {
  test('adds and removes one day without disturbing the rest', () => {
    expect(toggleDate(['2026-12-13'], '2026-12-14')).toEqual([
      '2026-12-13',
      '2026-12-14',
    ]);
    expect(toggleDate(['2026-12-13', '2026-12-14'], '2026-12-13')).toEqual([
      '2026-12-14',
    ]);
  });

  test('keeps the caller order when a day is added', () => {
    expect(
      toggleDate(['2026-12-15', '2026-12-13'], '2026-12-14')
    ).toEqual(['2026-12-15', '2026-12-13', '2026-12-14']);
  });

  test('never grows past seven days', () => {
    const week = nextDateKeys('2026-12-13');
    const full = toggleDate(week, '2026-12-20');
    expect(full).toHaveLength(MAX_LOG_DAYS);
    expect(full).toEqual(week);
  });

  test('removes duplicates and ignores invalid keys', () => {
    expect(
      toggleDate(['2026-12-13', 'not-a-date', '2026-12-13'], '2026-12-13')
    ).toEqual([]);
    expect(toggleDate(['2026-12-13', '2026-02-30'], '2026-12-14')).toEqual([
      '2026-12-13',
      '2026-12-14',
    ]);
    expect(toggleDate([], '2026-12-13')).toEqual(['2026-12-13']);
    expect(toggleDate(['2026-12-13'], '2026-12-32')).toEqual(['2026-12-13']);
  });

  test('checks real calendar keys', () => {
    expect(isDateKey('2024-02-29')).toBe(true);
    expect(isDateKey('2026-02-29')).toBe(false);
    expect(isDateKey('2026-04-31')).toBe(false);
    expect(isDateKey('2026-4-1')).toBe(false);
  });
});
