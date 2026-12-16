import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import {
  HealthImportError,
  MAX_HEALTH_FILE_BYTES,
  MAX_HEALTH_ROWS,
  parseHealthCsv,
  planHealthImport,
} from '../src/lib/health-import';
import {
  applyHealthImport,
  emptyState,
  getState,
  hydrate,
  saveVitals,
  setWeight,
  subscribe,
  vitalsFor,
  weightsSorted,
} from '../src/lib/store';
import { openHealthImportSheet } from '../src/ui/sheets/health-import';

let window: Window;

class FakeFileReader {
  result: string | null = null;
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onabort: (() => void) | null = null;

  readAsText(file: { text?: string }): void {
    this.result = file.text ?? '';
    this.onload?.();
  }
}

type FakeFile = { name: string; size: number; text: string };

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
  runtime.FileReader = FakeFileReader;
}

function chooseFile(text: string, name = 'health.csv', size = text.length): void {
  const input = document.querySelector<HTMLInputElement>('#health-file');
  if (!input) throw new Error('Missing health file input');
  const file: FakeFile = { name, size, text };
  Object.defineProperty(input, 'files', { configurable: true, value: [file] });
  input.dispatchEvent(new window.Event('change'));
}

function statusText(): string {
  const status = document.querySelector('#health-status');
  if (!status) throw new Error('Missing health status');
  return status.textContent ?? '';
}

function expectHealthError(run: () => unknown, code: HealthImportError['code']): void {
  try {
    run();
    throw new Error('expected a HealthImportError');
  } catch (error) {
    expect(error).toBeInstanceOf(HealthImportError);
    expect((error as HealthImportError).code).toBe(code);
  }
}

beforeEach(() => {
  installDom();
  hydrate(emptyState());
});

afterEach(() => {
  document.querySelectorAll('dialog').forEach((dialog) => dialog.remove());
  window.close();
});

describe('health CSV parsing', () => {
  test('parses a full row with aliases, units, BOM and CRLF, and keeps zero ketones', () => {
    const csv =
      '\uFEFFDate,Weight (kg),Body fat %,Resting HR,Systolic,Diastolic,Sleep hours,Glucose (mg/dL),Ketones (mmol/L)\r\n' +
      '2026-12-01,72.4 kg,18.5,58 bpm,118,76,7.5,98,\r\n' +
      '2026-12-02,72.1,18.4,57,116,74,8,95,0.0\r\n';
    const parsed = parseHealthCsv(csv, { today: '2026-12-15' });

    expect(parsed.rejected).toEqual([]);
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.rows[0]).toEqual({
      line: 2,
      date: '2026-12-01',
      weightKg: 72.4,
      vitals: {
        bodyFat: 18.5,
        restingHr: 58,
        systolic: 118,
        diastolic: 76,
        sleepHours: 7.5,
        glucose: 98,
      },
    });
    expect(parsed.rows[1]).toEqual({
      line: 3,
      date: '2026-12-02',
      weightKg: 72.1,
      vitals: {
        bodyFat: 18.4,
        restingHr: 57,
        systolic: 116,
        diastolic: 74,
        sleepHours: 8,
        glucose: 95,
        ketones: 0,
      },
    });
  });

  test('accepts semicolons, pound weights, slash and timestamp dates and rounded HR', () => {
    const csv =
      'Date;weight_lb;resting_hr;sleep_h;ketones_mmol_l\n' +
      '2026/11/30T07:30:00;160;60.6;7;0.0\n' +
      '2026-11-29;154;\n';
    const parsed = parseHealthCsv(csv, { today: '2026-12-15' });
    expect(parsed.rejected).toEqual([]);
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.rows[0]).toEqual({
      line: 2,
      date: '2026-11-30',
      weightKg: 72.6,
      vitals: { restingHr: 61, sleepHours: 7, ketones: 0 },
    });
    expect(parsed.rows[1]).toEqual({
      line: 3,
      date: '2026-11-29',
      weightKg: 69.9,
    });
  });

  test('reads a generic weight column as kilograms', () => {
    const parsed = parseHealthCsv('date,weight\n2026-12-01,70\n', { today: '2026-12-15' });
    expect(parsed.rows).toEqual([{ line: 2, date: '2026-12-01', weightKg: 70 }]);
  });

  test('rejects bad rows with line reasons and keeps the valid rows', () => {
    const csv = [
      'Date,Weight (kg),weight_lb,Resting HR,Systolic,Diastolic,Ketones (mmol/L),Sleep hours',
      'bad-date,70,,60,,,,7',
      '2026-12-01,10,,60,,,,7',
      '2026-12-02,70,,0,,,,7',
      '2026-12-03,70,,60,120,,,7',
      '2026-12-04,70,154,60,,,,',
      '2026-12-05,,,60,,,0,7',
      '2026-12-06,70,,,,,,-1',
      '2026-12-07,,,,,,,',
      '2026-12-08,70,,abc,,,,7',
      '2999-01-01,70,,60,,,,7',
      '2026-12-09,,,60,,,,7',
    ].join('\n');
    const parsed = parseHealthCsv(csv, { today: '2026-12-15' });
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.rows[0]).toEqual({
      line: 7,
      date: '2026-12-05',
      vitals: { restingHr: 60, ketones: 0, sleepHours: 7 },
    });
    expect(parsed.rows[1]).toEqual({
      line: 12,
      date: '2026-12-09',
      vitals: { restingHr: 60, sleepHours: 7 },
    });
    expect(parsed.rejected).toHaveLength(9);
    const reasonAt = (line: number): string =>
      parsed.rejected.find((row) => row.line === line)?.reason ?? '';
    expect(reasonAt(2)).toContain('YYYY-MM-DD');
    expect(reasonAt(3)).toContain('between 20 and 500');
    expect(reasonAt(4)).toContain('Resting heart rate must be between');
    expect(reasonAt(5)).toContain('Systolic and diastolic must be given together');
    expect(reasonAt(6)).toContain('Both weight kg and weight lb');
    expect(reasonAt(8)).toContain('Sleep hours must be between');
    expect(reasonAt(9)).toContain('No weight or vital values');
    expect(reasonAt(10)).toContain('Resting heart rate is not a number');
    expect(reasonAt(11)).toContain('future');
    expect(parsed.rejected.find((row) => row.line === 11)?.date).toBe('2999-01-01');
  });

  test('reports file-level problems with specific errors', () => {
    expectHealthError(() => parseHealthCsv('   \n'), 'empty');
    expectHealthError(() => parseHealthCsv('Weight (kg)\n70\n'), 'no-date-column');
    expectHealthError(() => parseHealthCsv('date\n2026-12-01\n'), 'no-metric-columns');
    expectHealthError(() => parseHealthCsv('date,weight\n'), 'no-rows');
    expectHealthError(
      () =>
        parseHealthCsv('date,weight\n2026-12-01,70\n', {
          byteLength: MAX_HEALTH_FILE_BYTES + 1,
        }),
      'too-large'
    );
    expectHealthError(
      () => parseHealthCsv('x'.repeat(MAX_HEALTH_FILE_BYTES + 1)),
      'too-large'
    );
    const many =
      'date,weight\n' +
      Array.from({ length: MAX_HEALTH_ROWS + 1 }, () => '2025-01-01,70').join('\n');
    expectHealthError(() => parseHealthCsv(many, { today: '2026-12-15' }), 'too-many-rows');
  });
});

describe('health import planning', () => {
  test('never overwrites existing weights or vital fields; fills only empty fields', () => {
    const parsed = parseHealthCsv(
      'date,weight_kg,resting_hr,sleep_hours\n' +
        '2026-12-01,72,58,7.5\n' +
        '2026-12-02,71,60,8\n',
      { today: '2026-12-15' }
    );
    const plan = planHealthImport(parsed, {
      weights: [{ date: '2026-12-01', kg: 73 }],
      vitals: [
        { date: '2026-12-01', restingHr: 61 },
        { date: '2026-12-02', sleepHours: 8 },
      ],
    });

    expect(plan.apply).toEqual([
      { date: '2026-12-01', vitals: { sleepHours: 7.5 } },
      { date: '2026-12-02', weightKg: 71, vitals: { restingHr: 60 } },
    ]);
    expect(plan.addedWeights).toBe(1);
    expect(plan.addedVitals).toBe(2);
    expect(plan.skippedWeights).toBe(1);
    expect(plan.skippedVitals).toBe(2);
    expect(plan.duplicateValues).toBe(0);
    expect(plan.keptExisting).toEqual([
      { date: '2026-12-01', fields: ['weight', 'resting HR'] },
      { date: '2026-12-02', fields: ['sleep'] },
    ]);
    expect(plan.rows).toBe(2);
    expect(plan.total).toBe(2);
    expect(plan.rejected).toEqual([]);
  });

  test('merges several rows for one date and keeps the first value for repeats', () => {
    const parsed = parseHealthCsv(
      'date,weight_kg,resting_hr,sleep_hours\n' +
        '2026-12-01,70,60,\n' +
        '2026-12-01,71,62,7\n',
      { today: '2026-12-15' }
    );
    const plan = planHealthImport(parsed, { weights: [], vitals: [] });
    expect(plan.apply).toEqual([
      { date: '2026-12-01', weightKg: 70, vitals: { restingHr: 60, sleepHours: 7 } },
    ]);
    expect(plan.addedWeights).toBe(1);
    expect(plan.addedVitals).toBe(2);
    expect(plan.skippedWeights).toBe(1);
    expect(plan.skippedVitals).toBe(1);
    expect(plan.duplicateValues).toBe(2);
    expect(plan.keptExisting).toEqual([]);
  });

  test('sorts dates oldest first and reports nothing to apply when all values conflict', () => {
    const parsed = parseHealthCsv(
      'date,weight_kg\n' +
        '2026-12-05,70\n' +
        '2026-12-01,71\n' +
        '2026-12-03,72\n',
      { today: '2026-12-15' }
    );
    const sorted = planHealthImport(parsed, {
      weights: [{ date: '2026-12-03', kg: 72 }],
      vitals: [],
    });
    expect(sorted.apply.map((row) => row.date)).toEqual(['2026-12-01', '2026-12-05']);

    const none = planHealthImport(parsed, {
      weights: [
        { date: '2026-12-01', kg: 70 },
        { date: '2026-12-03', kg: 72 },
        { date: '2026-12-05', kg: 74 },
      ],
      vitals: [],
    });
    expect(none.apply).toEqual([]);
    expect(none.addedWeights).toBe(0);
    expect(none.skippedWeights).toBe(3);
    expect(none.keptExisting).toHaveLength(3);
  });

  test('carries rejected rows and the file total into the plan', () => {
    const parsed = parseHealthCsv('date,weight_kg\n2026-12-01,70\nbad-date,71\n', {
      today: '2026-12-15',
    });
    const plan = planHealthImport(parsed, { weights: [], vitals: [] });
    expect(plan.rows).toBe(1);
    expect(plan.total).toBe(2);
    expect(plan.rejected).toHaveLength(1);
    expect(plan.apply).toHaveLength(1);
  });
});

describe('health import batch store write', () => {
  test('applies many dates in one commit and keeps existing values', () => {
    hydrate(emptyState());
    setWeight('2026-12-01', 73);
    saveVitals('2026-12-01', { restingHr: 61 });
    const dateAt = (offset: number): string =>
      new Date(Date.UTC(2026, 0, 1 + offset)).toISOString().slice(0, 10);
    const rows = Array.from({ length: 200 }, (_, index) => ({
      date: dateAt(index),
      weightKg: 75 + index * 0.1,
      ...(index === 5 ? { vitals: { sleepHours: 7.5 } } : {}),
    }));
    let commits = 0;
    const unsubscribe = subscribe(() => commits++);
    const added = applyHealthImport([
      ...rows,
      { date: '2026-12-01', weightKg: 70, vitals: { restingHr: 50, sleepHours: 7 } },
    ]);
    const kept = applyHealthImport([
      { date: '2026-12-01', weightKg: 70, vitals: { restingHr: 50 } },
    ]);
    unsubscribe();
    expect(added.weights).toBe(200);
    expect(added.vitals).toBe(2);
    expect(kept).toEqual({ weights: 0, vitals: 0 });
    expect(commits).toBe(1);
    expect(getState().weights).toHaveLength(201);
    expect(getState().settings.profile.weightKg).toBe(73);
    expect(weightsSorted().at(-1)).toMatchObject({ date: '2026-12-01', kg: 73 });
    expect(vitalsFor('2026-12-01')).toEqual({
      date: '2026-12-01',
      restingHr: 61,
      sleepHours: 7,
    });
    expect(vitalsFor(dateAt(5))).toEqual({ date: dateAt(5), sleepHours: 7.5 });
  });
});

describe('health import sheet', () => {
  const CSV = [
    'date,weight_kg,resting_hr,sleep_hours,ketones',
    '2026-12-01,72,58,7.5,',
    '2026-12-02,71.5,,8,0.0',
    'bad-date,70,,7,',
  ].join('\n');

  test('previews, merges into empty fields, keeps existing values and skips existing weights', () => {
    setWeight('2026-12-01', 73);
    saveVitals('2026-12-01', { restingHr: 61 });
    let imported = 0;
    openHealthImportSheet({ onImported: () => imported++ });

    expect(document.querySelector('.sheet--import')?.textContent).toContain('Accepted columns');
    expect(document.querySelector('.sheet--import')?.textContent).toContain(
      'nothing is uploaded'
    );

    chooseFile(CSV);
    const text = statusText();
    expect(text).toMatch(/2\s*dates ready/);
    expect(text).toMatch(/1\s*weigh-in/);
    expect(text).toMatch(/3\s*vital values/);
    expect(text).toMatch(/1\s*row skipped/);
    expect(text).toContain('2 existing values were kept');
    expect(text).toContain('2026-12-01');
    expect(text).toContain('Sleep 7.5 h');
    expect(text).toContain('Line 4');
    expect(text).not.toContain('bad-date');

    const button = document.querySelector<HTMLButtonElement>('#health-import');
    expect(button?.disabled).toBe(false);
    expect(button?.textContent).toBe('Import 2 dates');
    button?.click();

    expect(imported).toBe(1);
    expect(document.querySelector('dialog[open]')).toBeNull();
    expect(weightsSorted()).toEqual([
      { date: '2026-12-01', kg: 73, profileBefore: 75 },
      { date: '2026-12-02', kg: 71.5, profileBefore: 73 },
    ]);
    expect(vitalsFor('2026-12-01')).toEqual({ date: '2026-12-01', restingHr: 61, sleepHours: 7.5 });
    expect(vitalsFor('2026-12-02')).toEqual({
      date: '2026-12-02',
      sleepHours: 8,
      ketones: 0,
    });
    expect(getState().settings.profile.weightKg).toBe(71.5);
    expect(document.querySelector('.toast')?.textContent ?? '').toContain('Imported');
  });

  test('a second try with the same file finds nothing new and changes nothing', () => {
    openHealthImportSheet();
    chooseFile(CSV);
    document.querySelector<HTMLButtonElement>('#health-import')?.click();
    const weightsAfter = weightsSorted();
    const vitalsAfter = getState().vitals.length;

    openHealthImportSheet();
    chooseFile(CSV);
    expect(statusText()).toContain('No new health data to import');
    expect(document.querySelector<HTMLButtonElement>('#health-import')?.disabled).toBe(true);
    expect(weightsSorted()).toEqual(weightsAfter);
    expect(getState().vitals).toHaveLength(vitalsAfter);
  });

  test('reports existing kept values apart from repeated values in the same file', () => {
    hydrate(emptyState());
    setWeight('2026-11-30', 74);
    saveVitals('2026-11-30', { restingHr: 61 });
    openHealthImportSheet();
    chooseFile(
      [
        'date,weight_kg,resting_hr',
        '2026-11-30,73,60',
        '2026-12-01,72,58',
        '2026-12-01,71,59',
      ].join('\n')
    );
    const text = statusText();
    expect(text).toMatch(/1\s*date ready/);
    expect(text).toMatch(/1\s*weigh-in/);
    expect(text).toMatch(/1\s*vital value/);
    expect(text).toContain('2 existing values were kept');
    expect(text).toContain('2 repeated values were skipped');
    expect(text).not.toContain('4 existing values');
  });

  test('shows a readable error for an invalid file and stays open', () => {
    openHealthImportSheet();
    chooseFile('name,value\nfoo,1\n');
    expect(statusText()).toContain('Could not import that file');
    expect(statusText()).toContain('date column');
    expect(document.querySelector('dialog[open]')).not.toBeNull();
    expect(document.querySelector<HTMLButtonElement>('#health-import')?.disabled).toBe(true);

    chooseFile('   ');
    expect(statusText()).toContain('That file is empty');
  });

  test('refuses an oversized file before reading it', () => {
    openHealthImportSheet();
    chooseFile(CSV, 'big.csv', MAX_HEALTH_FILE_BYTES + 1);
    expect(statusText()).toContain('larger than 2 MB');
    expect(document.querySelector<HTMLButtonElement>('#health-import')?.disabled).toBe(true);
  });
});
