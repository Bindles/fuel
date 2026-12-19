import {
  EXERCISES,
  EXERCISE_BY_ID,
  equipmentLabel,
  exerciseEquipment,
  type Equipment,
  type Exercise,
} from '../../data/exercises';
import { dayLabel, todayKey } from '../../lib/date';
import { escapeHtml, kgToLb } from '../../lib/format';
import {
  IMPERIAL_SETUP,
  METRIC_MICRO_SETUP,
  METRIC_SETUP,
  formatPlateBreakdown,
  plateBreakdown,
  warmupRamp,
  type PlateSetup,
} from '../../lib/plates';
import {
  addStrengthSession,
  getState,
  touchStrengthTemplate,
  updateStrengthSession,
  updateStrengthTemplate,
  type StrengthExercise,
  type StrengthSession,
  type StrengthTemplate,
} from '../../lib/store';
import { lastRestSeconds, startRest } from '../../lib/rest';
import { confirmSheet, icon, must, openSheet, toast } from '../dom';

function blankExercise(exercise: Exercise): StrengthExercise {
  return {
    id: exercise.id,
    name: exercise.name,
    sets: [{ reps: 8, kg: 0 }],
  };
}

function trimWeight(value: number): string {
  return String(Math.round(value * 100) / 100);
}

function heaviestSet(exercise: StrengthExercise): number {
  let best = 0;
  for (const set of exercise.sets) if (set.kg > best) best = set.kg;
  return best;
}

interface LoadPresentation {
  column: string;
  aria: string;
  note: string;
}

/**
 * One owner for the weight column, its accessible name and its explanation.
 * Stored kg is the total load, so volume and 1RM stay correct for a dumbbell pair.
 */
function loadPresentation(equipment: Equipment | null, editingRoutine: boolean): LoadPresentation {
  if (equipment === 'dumbbell') {
    return {
      column: 'kg total',
      aria: 'total kilograms',
      note: 'Dumbbell load is the total weight in your hands. Two 20 kg dumbbells = 40 kg.',
    };
  }
  if (equipment === 'bodyweight') {
    return {
      column: 'added kg',
      aria: 'added kilograms',
      note: 'Bodyweight move. Enter added load only; leave 0 for none.',
    };
  }
  return { column: editingRoutine ? 'Target kg' : 'kg', aria: 'kilograms', note: '' };
}

export function openStrengthSheet(options?: {
  date?: string;
  from?: StrengthSession;
  template?: StrengthTemplate;
  /** Edit a saved session in place. */
  edit?: StrengthSession;
  /** Edit a routine's exercises, order and targets in place. */
  editRoutine?: StrengthTemplate;
}): void {
  const initial = options?.from;
  const routine = options?.template;
  const editingSession = options?.edit;
  const editingRoutine = options?.editRoutine;
  const editing = Boolean(editingSession || editingRoutine);
  // A repeat, a routine start and an edit all seed from a saved list. Only an
  // edit writes back to that saved record.
  let date = editingSession?.date ?? options?.date ?? todayKey();
  const seed = editingSession ?? editingRoutine ?? initial ?? routine;
  const exercises: StrengthExercise[] = seed
    ? seed.exercises.map((exercise) => ({
        id: exercise.id,
        name: exercise.name,
        sets: exercise.sets.map((set) => ({ ...set })),
      }))
    : [];
  let name = editingSession
    ? editingSession.name
    : editingRoutine
      ? editingRoutine.name
      : initial
        ? `${initial.name} copy`.slice(0, 80)
        : routine
          ? routine.name
          : 'Strength session';
  let minutes = editingSession?.minutes ?? initial?.minutes ?? 45;
  const sheetTitle = editingSession
    ? 'Edit workout'
    : editingRoutine
      ? 'Edit routine'
      : initial
        ? 'Repeat workout'
        : routine
          ? 'Start routine'
          : 'Log strength';
  const sheetSubtitle = editingRoutine ? 'Exercises, order and target loads' : 'sets, reps and load';
  const saveLabel = editingSession ? 'Save changes' : editingRoutine ? 'Save routine' : 'Save workout';
  let dirty = false;
  // Plate panel: one open at a time, target kept in display units per exercise.
  let plateOpen = -1;
  let micro = false;
  const plateTargets = new Map<number, number>();
  const imperial = (): boolean => getState().settings.profile.units === 'imperial';
  const setupFor = (): PlateSetup =>
    imperial() ? IMPERIAL_SETUP : micro ? METRIC_MICRO_SETUP : METRIC_SETUP;
  const toDisplay = (kg: number): number => (imperial() ? kgToLb(kg) : kg);

  function targetFor(index: number): number {
    const stored = plateTargets.get(index);
    if (stored !== undefined) return stored;
    const exercise = exercises[index];
    return Math.round(toDisplay(exercise ? heaviestSet(exercise) : 0) * 10) / 10;
  }

  function rampMarkup(index: number): string {
    const setup = setupFor();
    const target = targetFor(index);
    const ramp = warmupRamp(target, setup);
    if (!ramp.length) {
      return `<p class="fine fine--dim">Warm-ups need a working weight above the ${trimWeight(setup.bar)} ${setup.unit} bar.</p>`;
    }
    return `<ul class="items">${ramp
      .map(
        (step) => `<li class="item"><span class="item__main item__main--static"><span class="item__name">${trimWeight(step.weight)} ${setup.unit} x ${step.reps}</span><span class="item__sub">${escapeHtml(formatPlateBreakdown(step.breakdown))}</span></span></li>`
      )
      .join('')}</ul>`;
  }

  function platePanelMarkup(index: number): string {
    const exercise = exercises[index];
    if (!exercise || exerciseEquipment(exercise) !== 'barbell') return '';
    const setup = setupFor();
    const target = targetFor(index);
    const result = plateBreakdown(target, setup);
    return `
      <div class="strength-sets" id="plate-panel-${index}">
        <div class="row row--wrap">
          <label class="field"><span class="field__label">Target (${setup.unit})</span>
            <input class="field__input" type="number" inputmode="decimal" min="0" max="${setup.unit === 'kg' ? 1_000 : 2_200}" step="${setup.unit === 'kg' ? 0.5 : 1}" value="${trimWeight(target)}" data-plate-target="${index}" aria-label="Plate target for ${escapeHtml(exercise.name)} in ${setup.unit}" />
          </label>
          ${
            setup.unit === 'kg'
              ? `<button class="chip" type="button" data-plate-micro="${index}" aria-pressed="${micro}">${micro ? 'Microplates on' : 'Microplates'}</button>`
              : ''
          }
        </div>
        <p class="fine" id="plate-summary-${index}" aria-live="polite">${escapeHtml(formatPlateBreakdown(result))}</p>
        <div id="plate-ramp-${index}" aria-live="polite">${rampMarkup(index)}</div>
      </div>`;
  }

  const { panel, close } = openSheet({
    label: editingSession ? 'Edit strength workout' : editingRoutine ? 'Edit routine' : 'Log strength workout',
    className: 'sheet--strength',
    beforeClose: () => {
      if (!dirty) return true;
      return confirmSheet({
        title: editing ? 'Discard these changes?' : 'Discard this workout?',
        body: editing ? 'The saved version stays as it was.' : 'Sets you have entered will be lost.',
        confirm: editing ? 'Discard changes' : 'Discard workout',
        danger: true,
      });
    },
  });
  panel.innerHTML = `
    <header class="sheet__head">
      <div class="sheet__headtext">
        <h2 class="sheet__title">${sheetTitle}</h2>
        <p class="sheet__sub">${
          editingRoutine
            ? sheetSubtitle
            : `<span id="session-day">${dayLabel(date)}</span> · ${sheetSubtitle}`
        }</p>
      </div>
      <button class="iconbtn" type="button" data-close aria-label="Close">${icon('close')}</button>
    </header>
    <div class="sheet__body">
      <form id="strength-form" novalidate>
        <div class="pf__grid pf__grid--tight">
          <label class="field field--wide"><span class="field__label">${editingRoutine ? 'Routine name' : 'Session name'}</span><input class="field__input field__input--text" id="session-name" type="text" maxlength="60" value="${escapeHtml(name)}" /></label>
          ${
            editingRoutine
              ? ''
              : `<label class="field"><span class="field__label">Date</span><input class="field__input" id="session-date" type="date" value="${date}" max="${todayKey()}" /></label>
                 <label class="field"><span class="field__label">Minutes</span><input class="field__input" id="session-minutes" type="number" inputmode="numeric" min="1" max="600" step="1" value="${minutes}" /></label>`
          }
        </div>
        ${
          editingRoutine
            ? `<p class="fine fine--dim">Starting this routine copies these targets into a new workout. Workouts already logged keep their own numbers.</p>`
            : editingSession
              ? `<p class="fine fine--dim">This replaces the saved workout. Its training burn follows the minutes.</p>`
              : ''
        }

        <p class="section-label">Exercises</p>
        <div id="exercise-list" class="strength-list"></div>

        <div class="strength-add">
          <select class="field__input" id="exercise-select" aria-label="Choose an exercise">
            ${EXERCISES.map((exercise) => `<option value="${exercise.id}">${escapeHtml(exercise.name)} · ${exercise.group}</option>`).join('')}
          </select>
          <button class="btn btn--ghost" type="button" id="add-exercise">${icon('plus', 16)} Add</button>
        </div>
      </form>
    </div>
    <footer class="sheet__foot">
      <button class="btn btn--primary btn--block" type="button" id="save-session">${saveLabel}</button>
    </footer>`;

  const form = must<HTMLFormElement>(panel, '#strength-form');
  const list = must<HTMLElement>(panel, '#exercise-list');
  const select = must<HTMLSelectElement>(panel, '#exercise-select');
  const nameInput = must<HTMLInputElement>(panel, '#session-name');
  const dateInput = editingRoutine ? null : must<HTMLInputElement>(panel, '#session-date');
  const minutesInput = editingRoutine ? null : must<HTMLInputElement>(panel, '#session-minutes');

  function paintList(): void {
    if (!exercises.length) {
      list.innerHTML = `<div class="empty empty--tight"><p class="empty__body">Add your first exercise. One set is enough to start.</p></div>`;
      return;
    }
    list.innerHTML = exercises
      .map((exercise, exerciseIndex) => {
        const equipment = exerciseEquipment(exercise);
        const equipmentName = equipmentLabel(equipment);
        const load = loadPresentation(equipment, Boolean(editingRoutine));
        const barbell = equipment === 'barbell';
        return `
        <section class="strength-block">
          <div class="strength-block__head">
            <div>
              <h3 class="strength-block__title">${escapeHtml(exercise.name)}</h3>
              <span class="strength-block__meta">${exercise.sets.length} ${exercise.sets.length === 1 ? 'set' : 'sets'}${equipmentName ? ` · ${escapeHtml(equipmentName)}` : ''}</span>
            </div>
            <div class="strength-block__actions">
              ${
                editing
                  ? `<button class="iconbtn iconbtn--sm" type="button" data-move-ex="${exerciseIndex}" data-dir="-1" ${exerciseIndex === 0 ? 'disabled' : ''} aria-label="Move ${escapeHtml(exercise.name)} up" title="Move up">${icon('up', 14)}</button>
                     <button class="iconbtn iconbtn--sm" type="button" data-move-ex="${exerciseIndex}" data-dir="1" ${exerciseIndex === exercises.length - 1 ? 'disabled' : ''} aria-label="Move ${escapeHtml(exercise.name)} down" title="Move down">${icon('down', 14)}</button>`
                  : ''
              }
              <button class="iconbtn iconbtn--danger iconbtn--sm" type="button" data-remove-ex="${exerciseIndex}" aria-label="Remove ${escapeHtml(exercise.name)}">${icon('trash', 15)}</button>
            </div>
          </div>
          <div class="strength-sets ${editingRoutine ? 'strength-sets--targets' : ''}">
            <div class="strength-sets__labels"><span>Set</span><span>${load.column}</span><span>${editingRoutine ? 'Target reps' : 'reps'}</span>${editingRoutine ? '' : '<span></span>'}<span></span></div>
            ${exercise.sets
              .map(
                (set, setIndex) => `
                <div class="strength-set">
                  <span class="strength-set__n">${setIndex + 1}</span>
                  <input class="strength-set__input" type="number" inputmode="decimal" min="0" max="1000" step="0.5" value="${set.kg}" data-ex="${exerciseIndex}" data-set="${setIndex}" data-field="kg" aria-label="${escapeHtml(exercise.name)} set ${setIndex + 1} ${editingRoutine ? 'target ' : ''}${load.aria}" />
                  <input class="strength-set__input" type="number" inputmode="numeric" min="0" max="1000" step="1" value="${set.reps}" data-ex="${exerciseIndex}" data-set="${setIndex}" data-field="reps" aria-label="${escapeHtml(exercise.name)} set ${setIndex + 1} ${editingRoutine ? 'target ' : ''}reps" />
                  ${
                    editingRoutine
                      ? ''
                      : `<button class="iconbtn iconbtn--sm" type="button" data-rest-set="${exerciseIndex}:${setIndex}" aria-label="Start rest after ${escapeHtml(exercise.name)} set ${setIndex + 1}" title="Start rest">${icon('timer', 14)}</button>`
                  }
                  <button class="iconbtn iconbtn--sm" type="button" data-remove-set="${exerciseIndex}:${setIndex}" aria-label="Remove set ${setIndex + 1}">${icon('minus', 14)}</button>
                </div>`
              )
              .join('')}
          </div>
          ${load.note ? `<p class="fine fine--dim strength-block__load">${load.note}</p>` : ''}
          <div class="row row--wrap">
            <button class="linkbtn strength-block__add" type="button" data-add-set="${exerciseIndex}">${icon('plus', 14)} Add set</button>
            ${
              barbell
                ? `<button class="linkbtn" type="button" data-plates-ex="${exerciseIndex}" aria-expanded="${plateOpen === exerciseIndex}">Plates &amp; warm-up</button>`
                : ''
            }
          </div>
          ${plateOpen === exerciseIndex && barbell ? platePanelMarkup(exerciseIndex) : ''}
        </section>`;
      })
      .join('');
  }

  list.addEventListener('input', (event) => {
    const input = (event.target as HTMLElement).closest<HTMLInputElement>('[data-field]');
    if (!input) return;
    const exercise = exercises[Number(input.dataset.ex)];
    const set = exercise?.sets[Number(input.dataset.set)];
    if (!set) return;
    const value = Number(input.value);
    if (!Number.isFinite(value) || value < 0) return;
    dirty = true;
    if (input.dataset.field === 'kg') set.kg = Math.min(1_000, Math.round(value * 10) / 10);
    else set.reps = Math.min(1_000, Math.round(value));
  });

  list.addEventListener('click', (event) => {
    const target = event.target as HTMLElement;
    const platesEx = target.closest<HTMLButtonElement>('[data-plates-ex]');
    if (platesEx) {
      const index = Number(platesEx.dataset.platesEx);
      plateOpen = plateOpen === index ? -1 : index;
      if (plateOpen >= 0) {
        const exercise = exercises[plateOpen];
        plateTargets.set(
          plateOpen,
          Math.round(toDisplay(exercise ? heaviestSet(exercise) : 0) * 10) / 10
        );
      }
      paintList();
      return;
    }
    const microBtn = target.closest<HTMLButtonElement>('[data-plate-micro]');
    if (microBtn) {
      micro = !micro;
      paintList();
      return;
    }
    const restSet = target.closest<HTMLButtonElement>('[data-rest-set]');
    if (restSet) {
      const [exerciseIndex, setIndex] = String(restSet.dataset.restSet).split(':').map(Number);
      const exercise = exercises[exerciseIndex];
      if (!exercise) return;
      const seconds = lastRestSeconds();
      startRest(seconds, `${exercise.name} · set ${setIndex + 1}`);
      toast(`Rest started · ${seconds}s after ${exercise.name}`);
      return;
    }
    const moveEx = target.closest<HTMLButtonElement>('[data-move-ex]');
    if (moveEx) {
      const from = Number(moveEx.dataset.moveEx);
      const dir = Number(moveEx.dataset.dir);
      const to = from + dir;
      const moved = exercises[from];
      if (!moved || to < 0 || to >= exercises.length) return;
      exercises.splice(from, 1);
      exercises.splice(to, 0, moved);
      // Indices shifted, so a panel target would point at the wrong exercise.
      plateOpen = -1;
      plateTargets.clear();
      dirty = true;
      paintList();
      // The moved button can be disabled at an end, so focus the enabled one.
      const focusDir = to === 0 ? 1 : to === exercises.length - 1 ? -1 : dir;
      panel.querySelector<HTMLButtonElement>(`[data-move-ex="${to}"][data-dir="${focusDir}"]`)?.focus();
      return;
    }
    const removeEx = target.closest<HTMLButtonElement>('[data-remove-ex]');
    if (removeEx) {
      exercises.splice(Number(removeEx.dataset.removeEx), 1);
      // Indices shifted, so a panel target would point at the wrong exercise.
      plateOpen = -1;
      plateTargets.clear();
      dirty = true;
      paintList();
      return;
    }
    const removeSet = target.closest<HTMLButtonElement>('[data-remove-set]');
    if (removeSet) {
      const [exerciseIndex, setIndex] = String(removeSet.dataset.removeSet).split(':').map(Number);
      const exercise = exercises[exerciseIndex];
      if (!exercise) return;
      exercise.sets.splice(setIndex, 1);
      if (!exercise.sets.length) exercises.splice(exerciseIndex, 1);
      dirty = true;
      paintList();
      return;
    }
    const addSet = target.closest<HTMLButtonElement>('[data-add-set]');
    if (addSet) {
      const exercise = exercises[Number(addSet.dataset.addSet)];
      if (!exercise) return;
      const last = exercise.sets[exercise.sets.length - 1];
      exercise.sets.push(last ? { ...last } : { reps: 8, kg: 0 });
      dirty = true;
      paintList();
    }
  });

  list.addEventListener('input', (event) => {
    const input = (event.target as HTMLElement).closest<HTMLInputElement>('[data-plate-target]');
    if (!input) return;
    const index = Number(input.dataset.plateTarget);
    const display = Number(input.value);
    if (!Number.isFinite(display) || display <= 0) return;
    plateTargets.set(index, display);
    const setup = setupFor();
    const summary = panel.querySelector<HTMLElement>(`#plate-summary-${index}`);
    if (summary) summary.textContent = formatPlateBreakdown(plateBreakdown(display, setup));
    const ramp = panel.querySelector<HTMLElement>(`#plate-ramp-${index}`);
    if (ramp) ramp.innerHTML = rampMarkup(index);
  });

  panel.querySelector('#add-exercise')?.addEventListener('click', () => {
    const exercise = EXERCISE_BY_ID.get(select.value);
    if (!exercise) return;
    const existing = exercises.find((item) => item.id === exercise.id);
    if (existing) {
      const last = existing.sets[existing.sets.length - 1];
      existing.sets.push(last ? { ...last } : { reps: 8, kg: 0 });
      toast(`${exercise.name} · set added`);
    } else {
      exercises.push(blankExercise(exercise));
    }
    plateOpen = -1;
    plateTargets.clear();
    dirty = true;
    paintList();
    panel.querySelector('.sheet__body')?.scrollTo({ top: panel.querySelector('.sheet__body')?.scrollHeight ?? 0, behavior: 'smooth' });
  });

  nameInput.addEventListener('input', () => {
    name = nameInput.value.slice(0, 80);
    dirty = true;
  });
  dateInput?.addEventListener('change', () => {
    if (!dateInput?.value) return;
    date = dateInput.value;
    dirty = true;
    const day = panel.querySelector<HTMLElement>('#session-day');
    if (day) day.textContent = dayLabel(date);
  });
  minutesInput?.addEventListener('input', () => {
    const value = Number(minutesInput?.value);
    if (Number.isFinite(value) && value > 0) {
      minutes = value;
      dirty = true;
    }
  });

  panel.querySelector('#save-session')?.addEventListener('click', () => {
    if (!exercises.length) {
      toast(editingRoutine ? 'Add at least one exercise with a set' : 'Add at least one set with reps');
      return;
    }
    if (exercises.some((exercise) => exercise.sets.some((set) => !Number.isFinite(set.reps) || set.reps <= 0))) {
      toast('Give every set at least one rep, or remove the set');
      return;
    }
    if (editingRoutine && !name.trim()) {
      toast('Give the routine a name');
      nameInput.focus();
      return;
    }
    if (editingSession) {
      const saved = updateStrengthSession(editingSession.id, { date, name, minutes, exercises });
      if (!saved) {
        toast('Could not update this workout');
        return;
      }
      toast(`${saved.name} updated · ${saved.exercises.length} ${saved.exercises.length === 1 ? 'exercise' : 'exercises'}`);
      close();
      return;
    }
    if (editingRoutine) {
      const saved = updateStrengthTemplate(editingRoutine.id, { name, exercises });
      if (!saved) {
        toast('Could not update this routine');
        return;
      }
      toast(`Routine updated · ${saved.name}`);
      close();
      return;
    }
    // A workout started from a routine keeps that link so a programme day can
    // be marked done; a free log or a repeat has no routine link.
    const saved = addStrengthSession({
      date,
      name,
      minutes,
      exercises,
      ...(routine ? { templateId: routine.id } : {}),
    });
    if (!saved) {
      toast('Add at least one set with reps');
      return;
    }
    if (routine) touchStrengthTemplate(routine.id);
    toast(`${saved.name} saved · ${saved.exercises.length} ${saved.exercises.length === 1 ? 'exercise' : 'exercises'}`);
    close();
  });

  form.addEventListener('submit', (event) => event.preventDefault());
  paintList();
  // A new log focuses the name; an edit or a start keeps the existing values.
  if (!initial && !routine && !editing) nameInput.select();
}