import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { addDays, daysBetween, todayKey, weekStartKey } from '../src/lib/date';
import { programmeEnd, programmeStatus, type Programme } from '../src/lib/programme';
import {
  activeProgramme,
  addProgramme,
  addStrengthSession,
  addStrengthTemplate,
  emptyState,
  getState,
  hydrate,
  mergeState,
  migrate,
  programmeById,
  programmesSorted,
  removeProgramme,
  removeStrengthTemplate,
  setActiveProgramme,
  stopProgramme,
  strengthTemplates,
  updateProgramme,
} from '../src/lib/store';
import { openProgrammeSheet } from '../src/ui/sheets/programme';
import { renderTrain } from '../src/views/train';

let window: Window;

const bench = { id: 'bench-press', name: 'Bench press', sets: [{ reps: 8, kg: 80 }] };
const row = { id: 'barbell-row', name: 'Barbell row', sets: [{ reps: 10, kg: 60 }] };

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

beforeEach(() => {
  installDom();
  hydrate(emptyState());
});

afterEach(() => {
  document.querySelectorAll('dialog').forEach((dialog) => dialog.remove());
  window.close();
});

const PROGRAMME: Programme = {
  id: 'p1',
  name: 'Base',
  start: '2026-12-07',
  weeks: 3,
  // Listed out of order on purpose: Monday pull, Wednesday push.
  days: [
    { weekday: 2, routineId: 'r-push' },
    { weekday: 0, routineId: 'r-pull' },
  ],
  active: true,
  createdAt: 1,
  at: 1,
};

describe('programme status', () => {
  test('ends on the Sunday of the last week', () => {
    expect(programmeEnd(PROGRAMME)).toBe('2026-12-27');
    expect(programmeEnd({ start: '2026-12-07', weeks: 1 })).toBe('2026-12-13');
  });

  test('reports upcoming, active and ended states with the right week', () => {
    const upcoming = programmeStatus(PROGRAMME, [], '2026-12-01');
    expect(upcoming.state).toBe('upcoming');
    expect(upcoming.week).toBe(1);
    expect(upcoming.weekStart).toBe('2026-12-07');
    expect(upcoming.thisWeek.map((day) => day.date)).toEqual(['2026-12-07', '2026-12-09']);
    expect(upcoming.sessionsTotal).toBe(6);
    expect(upcoming.sessionsDone).toBe(0);

    expect(programmeStatus(PROGRAMME, [], '2026-12-07')).toMatchObject({ state: 'active', week: 1 });
    expect(programmeStatus(PROGRAMME, [], '2026-12-13')).toMatchObject({ state: 'active', week: 1 });
    expect(programmeStatus(PROGRAMME, [], '2026-12-14')).toMatchObject({
      state: 'active',
      week: 2,
      weekStart: '2026-12-14',
    });
    expect(programmeStatus(PROGRAMME, [], '2026-12-27')).toMatchObject({ state: 'active', week: 3 });

    const ended = programmeStatus(PROGRAMME, [], '2026-12-28');
    expect(ended.state).toBe('ended');
    expect(ended.week).toBe(3);
    expect(ended.end).toBe('2026-12-27');
    expect(ended.weekStart).toBe('2026-12-21');
    expect(ended.thisWeek.map((day) => day.date)).toEqual(['2026-12-21', '2026-12-23']);
    expect(programmeStatus(PROGRAMME, [], '2027-03-01').state).toBe('ended');
  });

  test('marks a day done only for a linked session on that exact date and routine', () => {
    const sessions = [
      { date: '2026-12-07', templateId: 'r-pull' },
      { date: '2026-12-08', templateId: 'r-pull' }, // wrong weekday
      { date: '2026-12-07', templateId: 'r-other' }, // wrong routine
      { date: '2026-12-09' }, // unlinked session
      { date: '2026-12-16', templateId: 'r-push' }, // week 2
      { date: '2026-12-30', templateId: 'r-pull' }, // after the programme ends
    ];
    const week1 = programmeStatus(PROGRAMME, sessions, '2026-12-10');
    expect(week1.thisWeek.map((day) => [day.weekday, day.done])).toEqual([
      [0, true],
      [2, false],
    ]);
    expect(week1.daysDone).toBe(1);
    expect(week1.daysPlanned).toBe(2);
    expect(week1.sessionsDone).toBe(2);
    expect(week1.sessionsTotal).toBe(6);

    const week2 = programmeStatus(PROGRAMME, sessions, '2026-12-16');
    expect(week2.week).toBe(2);
    expect(week2.thisWeek.map((day) => day.done)).toEqual([false, true]);
    expect(week2.daysDone).toBe(1);
  });
});

function seedRoutine(name: string, exercises = [bench]) {
  const template = addStrengthTemplate({ name, exercises });
  if (!template) throw new Error('routine not saved');
  return template;
}

describe('programmes in the store', () => {
  test('adds a programme on the Monday of its start week and makes it active', () => {
    const push = seedRoutine('Push');
    const added = addProgramme({
      name: '  Winter block  ',
      start: '2026-12-10', // Thursday → week starts Monday 2026-12-07
      weeks: 4,
      days: [
        { weekday: 3, routineId: push.id },
        { weekday: 0, routineId: push.id },
        { weekday: 3, routineId: push.id },
      ],
    })!;
    expect(added.id.startsWith('programme-')).toBe(true);
    expect(added.name).toBe('Winter block');
    expect(added.start).toBe('2026-12-07');
    expect(added.weeks).toBe(4);
    expect(added.days).toEqual([
      { weekday: 0, routineId: push.id },
      { weekday: 3, routineId: push.id },
    ]);
    expect(added.active).toBe(true);
    expect(activeProgramme()?.id).toBe(added.id);

    const blank = addProgramme({
      name: '   ',
      start: '2026-12-10',
      weeks: 2,
      days: [{ weekday: 1, routineId: push.id }],
    })!;
    expect(blank.name).toBe('My programme');
    expect(programmeById(added.id)?.active).toBe(false);
    expect(activeProgramme()?.id).toBe(blank.id);
    expect(programmesSorted()[0].id).toBe(blank.id);
  });

  test('refuses bad input and leaves the list unchanged', () => {
    const push = seedRoutine('Push');
    hydrate({ templates: [push] });
    const base = { name: 'Plan', start: '2026-12-07', weeks: 4, days: [{ weekday: 0, routineId: push.id }] };
    expect(addProgramme({ ...base, days: [] })).toBeNull();
    expect(addProgramme({ ...base, days: [{ weekday: 7, routineId: push.id }] })).toBeNull();
    expect(addProgramme({ ...base, days: [{ weekday: 0, routineId: 'missing' }] })).toBeNull();
    expect(addProgramme({ ...base, start: '2026-13-40' })).toBeNull();
    expect(addProgramme({ ...base, weeks: 0 })).toBeNull();
    expect(addProgramme({ ...base, weeks: 53 })).toBeNull();
    expect(addProgramme({ ...base, weeks: Number.NaN })).toBeNull();
    expect(getState().programmes).toHaveLength(0);
    expect(addProgramme({ ...base, weeks: 52 })).not.toBeNull();
  });

  test('switches, stops and updates programmes', () => {
    const push = seedRoutine('Push');
    const first = addProgramme({ name: 'First', start: '2026-12-07', weeks: 4, days: [{ weekday: 0, routineId: push.id }] })!;
    const second = addProgramme({ name: 'Second', start: '2026-12-07', weeks: 4, days: [{ weekday: 1, routineId: push.id }] })!;
    expect(programmeById(first.id)?.active).toBe(false);
    expect(setActiveProgramme(first.id)).toBe(true);
    expect(activeProgramme()?.id).toBe(first.id);
    expect(programmeById(second.id)?.active).toBe(false);
    expect(setActiveProgramme('missing')).toBe(false);

    expect(stopProgramme(first.id)).toBe(true);
    expect(activeProgramme()).toBeUndefined();
    expect(stopProgramme(first.id)).toBe(true);
    expect(stopProgramme('missing')).toBe(false);
    expect(setActiveProgramme(second.id)).toBe(true);

    const updated = updateProgramme(second.id, {
      name: 'Second block',
      start: '2026-12-09',
      weeks: 6,
      days: [
        { weekday: 4, routineId: push.id },
        { weekday: 1, routineId: push.id },
      ],
    })!;
    expect(updated.id).toBe(second.id);
    expect(updated.createdAt).toBe(second.createdAt);
    expect(updated.active).toBe(true);
    expect(updated.name).toBe('Second block');
    expect(updated.start).toBe('2026-12-07');
    expect(updated.weeks).toBe(6);
    expect(updated.days.map((day) => day.weekday)).toEqual([1, 4]);

    expect(updateProgramme(second.id, { name: 'Bad', start: '2026-12-07', weeks: 4, days: [] })).toBeNull();
    expect(updateProgramme('missing', { name: 'X', start: '2026-12-07', weeks: 4, days: [{ weekday: 0, routineId: push.id }] })).toBeNull();
    expect(programmeById(second.id)?.name).toBe('Second block');

    expect(removeProgramme(second.id)?.name).toBe('Second block');
    expect(programmeById(second.id)).toBeUndefined();
    expect(activeProgramme()).toBeUndefined();
    expect(removeProgramme(second.id)).toBeNull();
    expect(programmeById(first.id)).toBeDefined();
  });

  test('deleting a routine prunes its programme days and drops a programme left empty', () => {
    const push = seedRoutine('Push');
    const pull = seedRoutine('Pull', [row]);
    const both = addProgramme({
      name: 'Both',
      start: '2026-12-07',
      weeks: 4,
      days: [
        { weekday: 0, routineId: push.id },
        { weekday: 2, routineId: pull.id },
      ],
    })!;
    const onlyPush = addProgramme({
      name: 'Only push',
      start: '2026-12-07',
      weeks: 4,
      days: [{ weekday: 1, routineId: push.id }],
    })!;
    removeStrengthTemplate(push.id);
    expect(strengthTemplates().map((template) => template.name)).toEqual(['Pull']);
    expect(programmeById(both.id)?.days).toEqual([{ weekday: 2, routineId: pull.id }]);
    expect(programmeById(both.id)?.active).toBe(false);
    expect(programmeById(onlyPush.id)).toBeUndefined();
    expect(programmesSorted()).toHaveLength(1);
    removeStrengthTemplate(pull.id);
    expect(programmesSorted()).toHaveLength(0);
  });

  test('a session started from a routine keeps the routine link', () => {
    const push = seedRoutine('Push');
    const linked = addStrengthSession({ date: '2026-12-07', name: 'Push', minutes: 40, exercises: [bench], templateId: push.id })!;
    const free = addStrengthSession({ date: '2026-12-07', name: 'Quick', minutes: 20, exercises: [bench] })!;
    expect(linked.templateId).toBe(push.id);
    expect('templateId' in free).toBe(false);
    hydrate({ strength: [linked, free] });
    expect(getState().strength[0].templateId).toBe(push.id);
    expect(getState().strength[1].templateId).toBeUndefined();
    // Migrate keeps a string link and drops anything else.
    const migrated = migrate({
      strength: [
        { ...linked, templateId: '  r1  ' },
        { ...linked, id: 's2', templateId: 42 },
      ],
    });
    expect(migrated.strength[0].templateId).toBe('r1');
    expect(migrated.strength[1].templateId).toBeUndefined();
  });
});

describe('programme migration and merge', () => {
  const template = { id: 'template-push', name: 'Push', exercises: [bench], createdAt: 1, at: 1 };

  test('sanitises saved programmes and keeps one active', () => {
    const state = migrate({
      templates: [template],
      programmes: [
        {
          id: 'p-old',
          name: 'Older',
          start: '2026-12-09', // Wednesday → Monday
          weeks: 99,
          days: [
            { weekday: 0, routineId: 'template-push' },
            { weekday: 0, routineId: 'template-push' },
            { weekday: 2, routineId: 'missing-routine' },
            { weekday: 8, routineId: 'template-push' },
          ],
          active: true,
          createdAt: 5,
          at: 10,
        },
        {
          id: 'p-new',
          name: '   ',
          start: '2026-12-07',
          weeks: 0,
          days: [{ weekday: 4, routineId: 'template-push' }],
          active: true,
          at: 20,
        },
        {
          id: 'p-old',
          name: 'Duplicate',
          start: '2026-12-07',
          weeks: 2,
          days: [{ weekday: 4, routineId: 'template-push' }],
          active: false,
          at: 1,
        },
        { id: 'p-empty', start: '2026-12-07', weeks: 2, days: [{ weekday: 0, routineId: 'missing-routine' }] },
        { id: 'p-bad-date', start: 'not-a-date', weeks: 2, days: [{ weekday: 0, routineId: 'template-push' }] },
        { id: '', start: '2026-12-07', weeks: 2, days: [{ weekday: 0, routineId: 'template-push' }] },
      ],
    });
    expect(state.programmes.map((programme) => programme.id)).toEqual(['p-new', 'p-old']);
    const newer = state.programmes[0];
    expect(newer).toMatchObject({
      name: 'My programme',
      start: '2026-12-07',
      weeks: 1,
      active: true,
      at: 20,
    });
    const older = state.programmes[1];
    expect(older).toMatchObject({ start: '2026-12-07', weeks: 52, active: false });
    expect(older.days).toEqual([{ weekday: 0, routineId: 'template-push' }]);
    expect(state.programmes.filter((programme) => programme.active)).toHaveLength(1);
  });

  test('merge adds new programmes once, resolves references and respects a local active programme', () => {
    hydrate({ templates: [template], programmes: [] });
    const incoming = {
      templates: [{ id: 'template-pull', name: 'Pull', exercises: [row], createdAt: 1, at: 1 }],
      programmes: [
        {
          id: 'p-in',
          name: 'Incoming',
          start: '2026-12-07',
          weeks: 3,
          days: [
            { weekday: 0, routineId: 'template-pull' },
            { weekday: 1, routineId: 'template-gone' },
          ],
          active: true,
          createdAt: 1,
          at: 1,
        },
        {
          id: 'p-broken',
          name: 'Broken',
          start: '2026-12-07',
          weeks: 3,
          days: [{ weekday: 0, routineId: 'template-gone' }],
          active: false,
          createdAt: 1,
          at: 1,
        },
      ],
    };
    const first = mergeState(incoming);
    // One new template and one new programme.
    expect(first.other).toBe(2);
    expect(programmeById('p-in')?.days).toEqual([{ weekday: 0, routineId: 'template-pull' }]);
    expect(programmeById('p-in')?.active).toBe(true);
    expect(programmeById('p-broken')).toBeUndefined();
    expect(mergeState(incoming).other).toBe(0);
    expect(getState().programmes).toHaveLength(1);

    // A programme that is already active locally keeps the active slot.
    hydrate({
      templates: [template, { id: 'template-pull', name: 'Pull', exercises: [row], createdAt: 1, at: 1 }],
      programmes: [
        {
          id: 'p-local',
          name: 'Local',
          start: '2026-12-07',
          weeks: 2,
          days: [{ weekday: 0, routineId: template.id }],
          active: true,
          createdAt: 1,
          at: 1,
        },
      ],
    });
    mergeState({
      templates: [{ id: 'template-pull', name: 'Pull', exercises: [row], createdAt: 1, at: 1 }],
      programmes: [
        {
          id: 'p-other',
          name: 'Other',
          start: '2026-12-07',
          weeks: 2,
          days: [{ weekday: 0, routineId: 'template-pull' }],
          active: true,
          createdAt: 2,
          at: 2,
        },
      ],
    });
    expect(programmeById('p-local')?.active).toBe(true);
    expect(programmeById('p-other')?.active).toBe(false);
    expect(activeProgramme()?.id).toBe('p-local');
  });
});

function click(element: Element | null): void {
  element?.dispatchEvent(new window.Event('click', { bubbles: true }) as unknown as Event);
}

async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe('programme sheet', () => {
  test('asks for a routine first when none are saved', () => {
    openProgrammeSheet();
    const sheet = document.querySelector('.sheet--programme');
    expect(sheet?.textContent).toContain('Save a workout as a routine first');
    expect(document.querySelector('[data-new-programme]')).toBeNull();
  });

  test('creates a programme, validates fields, then edits, stops and deletes it', async () => {
    const push = seedRoutine('Push');
    const pull = seedRoutine('Pull', [row]);
    openProgrammeSheet();
    click(document.querySelector('[data-new-programme]'));

    click(document.querySelector('#save-programme'));
    expect(document.querySelector('.toast__msg')?.textContent).toBe('Give the programme a name');
    expect(getState().programmes).toHaveLength(0);

    document.querySelector<HTMLInputElement>('#programme-name')!.value = 'Winter block';
    document.querySelector<HTMLInputElement>('#programme-weeks')!.value = '0';
    click(document.querySelector('#save-programme'));
    expect(document.querySelector('.toast__msg')?.textContent).toBe('Length must be 1 to 52 weeks');

    document.querySelector<HTMLInputElement>('#programme-weeks')!.value = '3';
    click(document.querySelector('#save-programme'));
    expect(document.querySelector('.toast__msg')?.textContent).toBe('Pick at least one routine day');

    document.querySelector<HTMLInputElement>('#programme-start')!.value = '2026-12-10';
    document.querySelector<HTMLSelectElement>('#programme-day-0')!.value = pull.id;
    document.querySelector<HTMLSelectElement>('#programme-day-2')!.value = push.id;
    click(document.querySelector('#save-programme'));

    expect(getState().programmes).toHaveLength(1);
    const created = getState().programmes[0];
    expect(created.name).toBe('Winter block');
    expect(created.start).toBe('2026-12-07');
    expect(created.weeks).toBe(3);
    expect(created.days).toEqual([
      { weekday: 0, routineId: pull.id },
      { weekday: 2, routineId: push.id },
    ]);
    expect(created.active).toBe(true);
    expect(document.querySelector('dialog[open]')).toBeNull();
    expect(document.querySelector('.toast__msg')?.textContent).toBe('Programme saved and active');

    openProgrammeSheet();
    expect(document.querySelector('.sheet--programme')?.textContent).toContain('Winter block');
    expect(document.querySelector('.sheet--programme')?.textContent).toContain('Active');
    expect(document.querySelector('.sheet--programme')?.textContent).toContain('3 weeks · 2 sessions a week · Mon, Wed');

    click(document.querySelector('[data-edit-programme]'));
    expect(document.querySelector<HTMLInputElement>('#programme-name')?.value).toBe('Winter block');
    const selectedDay = (weekday: number): string | null | undefined =>
      document.querySelector(`#programme-day-${weekday} option[selected]`)?.getAttribute('value');
    expect(selectedDay(0)).toBe(pull.id);
    expect(selectedDay(2)).toBe(push.id);
    expect(selectedDay(1)).toBeUndefined();
    document.querySelector<HTMLInputElement>('#programme-name')!.value = 'Spring block';
    click(document.querySelector('#save-programme'));
    expect(programmeById(created.id)?.name).toBe('Spring block');
    expect(document.querySelector('.toast__msg')?.textContent).toBe('Programme updated');

    openProgrammeSheet();
    click(document.querySelector(`[data-stop-programme="${created.id}"]`));
    expect(programmeById(created.id)?.active).toBe(false);
    expect(document.querySelector('.sheet--programme')?.textContent).not.toContain('Active');
    click(document.querySelector(`[data-activate-programme="${created.id}"]`));
    expect(programmeById(created.id)?.active).toBe(true);
    expect(document.querySelector('.toast__msg')?.textContent).toBe('Spring block is now active');

    click(document.querySelector(`[data-del-programme="${created.id}"]`));
    await settle();
    expect(document.querySelector('.sheet--confirm')?.textContent).toContain('Delete this programme?');
    click(document.querySelector('.sheet--confirm [data-ok]'));
    await settle();
    expect(programmeById(created.id)).toBeUndefined();
    expect(document.querySelector('.toast__msg')?.textContent).toBe('Programme deleted');
  });

  test('a programme started before any routine exists still appears on Train', () => {
    const today = todayKey();
    hydrate({
      templates: [{ id: 'template-push', name: 'Push', exercises: [bench], createdAt: 1, at: 1 }],
      programmes: [
        {
          id: 'p1',
          name: 'Base',
          start: weekStartKey(today),
          weeks: 2,
          days: [{ weekday: daysBetween(weekStartKey(today), today), routineId: 'template-push' }],
          active: true,
          createdAt: 1,
          at: 1,
        },
      ],
    });
    const host = document.createElement('div');
    document.body.append(host);
    renderTrain(host);
    expect(host.textContent).toContain('Base');
    expect(host.textContent).toContain('Week 1 of 2');
    expect(host.textContent).toContain('Push');
    expect(host.querySelector('[data-start-programme-day]')).not.toBeNull();
  });
});

describe('programme on Train', () => {
  test('shows the active week, marks done days and starts a planned routine', async () => {
    const today = todayKey();
    const start = weekStartKey(today);
    const todayWeekday = daysBetween(start, today);
    // A second planned day later this week when today is not Sunday.
    const futureWeekday = todayWeekday < 6 ? todayWeekday + 1 : null;
    const push = seedRoutine('Push');
    const pull = seedRoutine('Pull', [row]);
    const days = [
      { weekday: todayWeekday, routineId: push.id },
      ...(futureWeekday !== null ? [{ weekday: futureWeekday, routineId: pull.id }] : []),
    ];
    hydrate({
      templates: [push, pull],
      programmes: [
        { id: 'p1', name: 'Base', start, weeks: 2, days, active: true, createdAt: 1, at: 1 },
      ],
    });

    const host = document.createElement('div');
    document.body.append(host);
    renderTrain(host);
    expect(host.textContent).toContain('Base');
    expect(host.textContent).toContain('Week 1 of 2');
    expect(host.textContent).toContain(`0 of ${days.length * 2} sessions`);
    expect(host.textContent).toContain('0 of ' + days.length + ' done this week');
    expect(host.querySelectorAll('[data-start-programme-day]')).toHaveLength(days.length);

    // Today's planned routine opens on today's date and saves with the routine link.
    click(host.querySelector(`[data-start-programme-day="${todayWeekday}"]`));
    const sheet = document.querySelector('dialog[open]');
    expect(sheet?.textContent).toContain('Start routine');
    expect(sheet?.querySelector<HTMLInputElement>('input[type="date"]')?.value).toBe(today);
    click(document.querySelector('#save-session'));
    await settle();
    expect(getState().strength).toHaveLength(1);
    expect(getState().strength[0].templateId).toBe(push.id);
    expect(getState().strength[0].date).toBe(today);

    renderTrain(host);
    expect(host.textContent).toContain(`1 of ${days.length * 2} sessions`);
    expect(host.textContent).toContain(`1 of ${days.length} done this week`);
    expect(host.querySelector(`[data-start-programme-day="${todayWeekday}"]`)).toBeNull();
    expect(host.querySelector('.card[aria-label="Training programme"] .item__kcal[aria-label="Done"]')).not.toBeNull();
    expect(host.querySelectorAll('[data-start-programme-day]')).toHaveLength(futureWeekday !== null ? 1 : 0);

    // A planned day later this week starts on today's date; it is not done yet.
    if (futureWeekday !== null) {
      click(host.querySelector(`[data-start-programme-day="${futureWeekday}"]`));
      expect(document.querySelector<HTMLInputElement>('dialog[open] input[type="date"]')?.value).toBe(today);
      click(document.querySelector('#save-session'));
      await settle();
      const linked = getState().strength.filter((session) => session.templateId === pull.id);
      expect(linked).toHaveLength(1);
      expect(linked[0].date).toBe(addDays(start, futureWeekday) > today ? today : addDays(start, futureWeekday));
      renderTrain(host);
      expect(host.textContent).toContain(`1 of ${days.length * 2} sessions`);
    }
  });

  test('shows an empty state without a programme and opens the sheet from Train', () => {
    hydrate({});
    const host = document.createElement('div');
    document.body.append(host);
    renderTrain(host);
    expect(host.textContent).toContain('Save a workout as a routine, then build a programme');
    expect(host.querySelector('[data-open-programmes]')?.textContent).toContain('Open programmes');
    click(host.querySelector('[data-open-programmes]'));
    expect(document.querySelector('.sheet--programme')).not.toBeNull();
  });
});
