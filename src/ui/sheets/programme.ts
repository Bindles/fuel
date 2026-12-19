import { isDateKey, monthDay, todayKey, weekStartKey } from '../../lib/date';
import { escapeHtml } from '../../lib/format';
import { WEEKDAY_LONG, type Programme, type ProgrammeDay } from '../../lib/programme';
import {
  addProgramme,
  programmeById,
  programmesSorted,
  removeProgramme,
  setActiveProgramme,
  stopProgramme,
  strengthTemplates,
  updateProgramme,
} from '../../lib/store';
import { confirmSheet, icon, must, openSheet, toast } from '../dom';

/**
 * Programmes: build a multi-week plan from saved routines, set one active so
 * it shows on Train, edit it, or remove it.
 */
export function openProgrammeSheet(): void {
  const { panel, close } = openSheet({ label: 'Programmes', className: 'sheet--programme' });
  let view: 'list' | 'form' = 'list';
  let editing: Programme | null = null;

  function bindClose(): void {
    panel.querySelector('[data-close]')?.addEventListener('click', close);
  }

  function listMarkup(): string {
    const routines = strengthTemplates();
    const programmes = programmesSorted();
    return `
      <header class="sheet__head">
        <div class="sheet__headtext">
          <h2 class="sheet__title">Programmes</h2>
          <p class="sheet__sub">A multi-week plan built from your routines</p>
        </div>
        <button class="iconbtn" type="button" data-close aria-label="Close">${icon('close')}</button>
      </header>
      <div class="sheet__body">
        ${
          !routines.length
            ? `<div class="empty empty--tight"><p class="empty__body">Save a workout as a routine first, on the Train tab. A programme then puts routines on chosen weekdays for a set number of weeks.</p></div>`
            : programmes.length
              ? `<ul class="session-list">${programmes
                  .map(
                    (programme) => `
                    <li class="session">
                      <div class="session__main">
                        <div class="session__top">
                          <span class="session__name">${escapeHtml(programme.name)}</span>
                          <span class="session__date">${programme.active ? 'Active' : `Starts ${escapeHtml(monthDay(programme.start))}`}</span>
                        </div>
                        <p class="session__stats">${programme.weeks} ${programme.weeks === 1 ? 'week' : 'weeks'} · ${programme.days.length} ${programme.days.length === 1 ? 'session' : 'sessions'} a week · ${programme.days.map((day) => WEEKDAY_LONG[day.weekday].slice(0, 3)).join(', ')}</p>
                        <div class="row row--wrap">
                          <button class="linkbtn" type="button" data-edit-programme="${escapeHtml(programme.id)}" aria-label="Edit ${escapeHtml(programme.name)}">Edit</button>
                          ${
                            programme.active
                              ? `<button class="linkbtn" type="button" data-stop-programme="${escapeHtml(programme.id)}" aria-label="Stop ${escapeHtml(programme.name)}">Stop</button>`
                              : `<button class="linkbtn" type="button" data-activate-programme="${escapeHtml(programme.id)}" aria-label="Make ${escapeHtml(programme.name)} active">Make active</button>`
                          }
                        </div>
                      </div>
                      <button class="iconbtn iconbtn--danger iconbtn--sm" type="button" data-del-programme="${escapeHtml(programme.id)}" aria-label="Delete ${escapeHtml(programme.name)}">${icon('trash', 15)}</button>
                    </li>`
                  )
                  .join('')}</ul>`
              : `<div class="empty empty--tight"><p class="empty__body">No programmes yet. Pick a routine for each weekday and how many weeks to run it.</p></div>`
        }
        <p class="fine fine--dim">One programme is active at a time. Its planned days show on Train, and a workout started from that day’s routine marks it done.</p>
      </div>
      ${
        routines.length
          ? `<footer class="sheet__foot"><button class="btn btn--primary btn--block" type="button" data-new-programme>${icon('plus', 16)} New programme</button></footer>`
          : ''
      }`;
  }

  function formMarkup(editingProgramme: Programme | null): string {
    const routines = strengthTemplates();
    const start = editingProgramme?.start ?? weekStartKey(todayKey());
    const weeks = editingProgramme?.weeks ?? 4;
    const days = editingProgramme?.days ?? [];
    const dayFor = (weekday: number): string => days.find((day) => day.weekday === weekday)?.routineId ?? '';
    return `
      <header class="sheet__head">
        <div class="sheet__headtext">
          <h2 class="sheet__title">${editingProgramme ? 'Edit programme' : 'New programme'}</h2>
          <p class="sheet__sub">Choose a routine for each weekday you train</p>
        </div>
        <button class="iconbtn" type="button" data-close aria-label="Close">${icon('close')}</button>
      </header>
      <div class="sheet__body">
        <label class="field field--wide">
          <span class="field__label">Programme name</span>
          <input class="field__input field__input--text" id="programme-name" type="text" maxlength="80" placeholder="e.g. Push / Pull / Legs" value="${escapeHtml(editingProgramme?.name ?? '')}" autocomplete="off" />
        </label>
        <div class="row row--wrap">
          <label class="field">
            <span class="field__label">Start week</span>
            <input class="field__input" id="programme-start" type="date" value="${escapeHtml(start)}" />
          </label>
          <label class="field">
            <span class="field__label">Weeks (1–52)</span>
            <input class="field__input" id="programme-weeks" type="number" min="1" max="52" step="1" inputmode="numeric" value="${weeks}" />
          </label>
        </div>
        <p class="section-label">Weekly schedule</p>
        <div class="programme-days">
          ${WEEKDAY_LONG.map(
            (label, weekday) => `
            <label class="programme-day">
              <span class="programme-day__label">${label}</span>
              <select class="field__input" id="programme-day-${weekday}" data-programme-day="${weekday}" aria-label="${label} routine">
                <option value="">Rest</option>
                ${routines
                  .map(
                    (routine) =>
                      `<option value="${escapeHtml(routine.id)}"${dayFor(weekday) === routine.id ? ' selected' : ''}>${escapeHtml(routine.name)}</option>`
                  )
                  .join('')}
              </select>
            </label>`
          ).join('')}
        </div>
        <p class="fine fine--dim">The start date snaps to the Monday of its week. Sessions saved before the programme starts do not count; a workout marks a day done only when it is saved on that date from the planned routine.</p>
      </div>
      <footer class="sheet__foot">
        <button class="btn btn--ghost" type="button" data-cancel-programme>Cancel</button>
        <button class="btn btn--primary" type="button" id="save-programme">${editingProgramme ? 'Save changes' : 'Save programme'}</button>
      </footer>`;
  }

  function paint(): void {
    panel.innerHTML = view === 'form' ? formMarkup(editing) : listMarkup();
    bindClose();
    if (view === 'list') bindList();
    else bindForm();
    if (view === 'form') panel.querySelector<HTMLInputElement>('#programme-name')?.focus();
  }

  function bindList(): void {
    panel.querySelector('[data-new-programme]')?.addEventListener('click', () => {
      editing = null;
      view = 'form';
      paint();
    });
    panel.querySelectorAll<HTMLButtonElement>('[data-edit-programme]').forEach((button) => {
      button.addEventListener('click', () => {
        editing = programmeById(button.dataset.editProgramme ?? '') ?? null;
        if (!editing) return;
        view = 'form';
        paint();
      });
    });
    panel.querySelectorAll<HTMLButtonElement>('[data-activate-programme]').forEach((button) => {
      button.addEventListener('click', () => {
        const programme = programmeById(button.dataset.activateProgramme ?? '');
        if (!programme || !setActiveProgramme(programme.id)) return;
        paint();
        toast(`${programme.name} is now active`);
      });
    });
    panel.querySelectorAll<HTMLButtonElement>('[data-stop-programme]').forEach((button) => {
      button.addEventListener('click', () => {
        const programme = programmeById(button.dataset.stopProgramme ?? '');
        if (!programme || !stopProgramme(programme.id)) return;
        paint();
        toast('Programme stopped');
      });
    });
    panel.querySelectorAll<HTMLButtonElement>('[data-del-programme]').forEach((button) => {
      button.addEventListener('click', async () => {
        const programme = programmeById(button.dataset.delProgramme ?? '');
        if (!programme) return;
        const ok = await confirmSheet({
          title: 'Delete this programme?',
          body: `“${escapeHtml(programme.name)}” will be removed. Routines and logged workouts stay.`,
          confirm: 'Delete programme',
          danger: true,
        });
        if (!ok || !removeProgramme(programme.id)) return;
        paint();
        toast('Programme deleted');
      });
    });
  }

  function bindForm(): void {
    const nameInput = must<HTMLInputElement>(panel, '#programme-name');
    const startInput = must<HTMLInputElement>(panel, '#programme-start');
    const weeksInput = must<HTMLInputElement>(panel, '#programme-weeks');
    const editingProgramme = editing;

    panel.querySelector('[data-cancel-programme]')?.addEventListener('click', () => {
      editing = null;
      view = 'list';
      paint();
    });

    const save = (): void => {
      const name = nameInput.value.trim();
      if (!name) {
        toast('Give the programme a name');
        nameInput.focus();
        return;
      }
      if (!isDateKey(startInput.value)) {
        toast('Choose a valid start week');
        startInput.focus();
        return;
      }
      const weeks = Number(weeksInput.value);
      if (!Number.isFinite(weeks) || Math.round(weeks) < 1 || Math.round(weeks) > 52) {
        toast('Length must be 1 to 52 weeks');
        weeksInput.focus();
        return;
      }
      const days: ProgrammeDay[] = [];
      for (let weekday = 0; weekday < 7; weekday++) {
        const select = panel.querySelector<HTMLSelectElement>(`[data-programme-day="${weekday}"]`);
        const routineId = select?.value ?? '';
        if (routineId) days.push({ weekday, routineId });
      }
      if (!days.length) {
        toast('Pick at least one routine day');
        return;
      }
      const input = { name, start: startInput.value, weeks: Math.round(weeks), days };
      const saved = editingProgramme
        ? updateProgramme(editingProgramme.id, input)
        : addProgramme(input);
      if (!saved) {
        toast(
          editingProgramme
            ? 'Could not update this programme'
            : 'Could not save that programme — pick at least one routine day'
        );
        return;
      }
      close();
      toast(editingProgramme ? 'Programme updated' : 'Programme saved and active');
    };

    panel.querySelector('#save-programme')?.addEventListener('click', save);
    panel.querySelectorAll<HTMLSelectElement>('[data-programme-day]').forEach((select) => {
      select.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          save();
        }
      });
    });
    nameInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        save();
      }
    });
  }

  paint();
}
