import { describe, expect, test } from 'bun:test';
import {
  formatVital,
  hasVital,
  parseVitalInput,
  vitalLabel,
  vitalUnit,
  VITAL_GROUPS,
} from '../src/lib/vital-format';

describe('vital formatting', () => {
  test('formats all seven keys with their units', () => {
    expect(formatVital('bodyFat', 18.5)).toBe('18.5 %');
    expect(formatVital('restingHr', 58)).toBe('58 bpm');
    expect(formatVital('systolic', 118)).toBe('118 mmHg');
    expect(formatVital('diastolic', 76)).toBe('76 mmHg');
    expect(formatVital('sleepHours', 7.5)).toBe('7.5 h');
    expect(formatVital('glucose', 98)).toBe('98 mg/dL');
    expect(formatVital('ketones', 0.8)).toBe('0.8 mmol/L');
    expect(formatVital('ketones', 0)).toBe('0.0 mmol/L');
  });

  test('rounds whole-number metrics and keeps one decimal for the others', () => {
    expect(formatVital('glucose', 98.6)).toBe('99 mg/dL');
    expect(formatVital('restingHr', 58.4)).toBe('58 bpm');
    expect(formatVital('ketones', 0.84)).toBe('0.8 mmol/L');
    expect(formatVital('bodyFat', 18.46)).toBe('18.5 %');
    expect(formatVital('sleepHours', 7)).toBe('7.0 h');
  });

  test('labels and units stay stable for the UI', () => {
    expect(vitalLabel('bodyFat')).toBe('Body fat');
    expect(vitalLabel('glucose')).toBe('Glucose');
    expect(vitalLabel('ketones')).toBe('Ketones');
    expect(vitalUnit('glucose')).toBe('mg/dL');
    expect(vitalUnit('ketones')).toBe('mmol/L');
    expect(vitalUnit('sleepHours')).toBe('h');
  });
});

describe('hasVital', () => {
  test('accepts only finite positive numbers', () => {
    expect(hasVital(1)).toBe(true);
    expect(hasVital(0.1)).toBe(true);
    expect(hasVital(0)).toBe(false);
    expect(hasVital(0, true)).toBe(true);
    expect(hasVital(-1)).toBe(false);
    expect(hasVital(-1, true)).toBe(false);
    expect(hasVital(Number.NaN)).toBe(false);
    expect(hasVital(Number.POSITIVE_INFINITY)).toBe(false);
    expect(hasVital(Number.NEGATIVE_INFINITY)).toBe(false);
    expect(hasVital(undefined)).toBe(false);
    expect(hasVital(null)).toBe(false);
    expect(hasVital('5')).toBe(false);
  });
});

describe('parseVitalInput', () => {
  test('keeps valid form values, including a real zero ketone reading', () => {
    expect(parseVitalInput('ketones', '0.0')).toBe(0);
    expect(parseVitalInput('ketones', '0.8')).toBe(0.8);
    expect(parseVitalInput('glucose', '98')).toBe(98);
    expect(parseVitalInput('sleepHours', '7.5')).toBe(7.5);
    expect(parseVitalInput('ketones', 0)).toBe(0);
  });

  test('a blank field keeps the saved value', () => {
    expect(parseVitalInput('glucose', '', 95)).toBe(95);
    expect(parseVitalInput('ketones', '   ', 0)).toBe(0);
    expect(parseVitalInput('glucose', null, 95)).toBe(95);
    expect(parseVitalInput('glucose', '', undefined)).toBeUndefined();
  });

  test('zero and negative readings stay invalid for non-ketone vitals', () => {
    expect(parseVitalInput('glucose', '0')).toBeUndefined();
    expect(parseVitalInput('glucose', '0', 95)).toBe(95);
    expect(parseVitalInput('ketones', '-0.1')).toBeUndefined();
    expect(parseVitalInput('bodyFat', 'not a number')).toBeUndefined();
  });
});

describe('vital groups', () => {
  test('put every key in exactly one section', () => {
    expect(VITAL_GROUPS.map((group) => group.id)).toEqual(['body', 'heart', 'blood', 'sleep']);
    expect(VITAL_GROUPS.flatMap((group) => group.keys)).toEqual([
      'bodyFat',
      'restingHr',
      'systolic',
      'diastolic',
      'glucose',
      'ketones',
      'sleepHours',
    ]);
    expect(VITAL_GROUPS.find((group) => group.id === 'blood')?.keys).toEqual([
      'glucose',
      'ketones',
    ]);
  });
});
