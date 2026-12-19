import { addDays, dayLabel, monthDay, toKey, todayKey } from '../lib/date';
import {
  epley1RM,
  personalBests,
  sessionSets,
  sessionVolume,
} from '../data/exercises';
import { lastRestSeconds, readRest, restClock, restRemaining, startRest, stopRest } from '../lib/rest';
import { EXERCISE_HISTORY_LIMIT, exerciseHistoryKey } from '../lib/exercise-history';
import { escapeHtml, kcal as fmtKcal, kg as fmtKg, pct } from '../lib/format';
import { programmeStatus, WEEKDAY_SHORT } from '../lib/programme';
import {
  activeProgramme,
  addStrengthTemplate,
  addWorkout,
  getState,
  lastStrengthSession,
  removeStrengthSession,
  removeStrengthTemplate,
  removeWorkout,
  renameStrengthTemplate,
  strengthSorted,
  strengthTemplateById,
  strengthTemplates,
  type StrengthSession,
  type StrengthTemplate,
} from '../lib/store';
import { confirmSheet, icon, must, openSheet, toast } from '../ui/dom';
import { openActivitySheet } from '../ui/sheets/activity';
import { openExerciseHistorySheet } from '../ui/sheets/exercise-history';
import { openProgrammeSheet } from '../ui/sheets/programme';
import { openStrengthSheet } from '../ui/sheets/strength';

function setLabel(count: number): string {
  return `${count} ${count === 1 ? 'set' : 'sets'}`;
}

function exerciseLabel(count: number): string {
  return `${count} ${count === 1 ? 'exercise' : 'exercises'}`;
}

function templateSets(exercises: StrengthSession['exercises']): number {
  return exercises.reduce((sum, exercise) => sum + exercise.sets.length, 0);
}

/** Small sheet that names a finished session and saves it as a routine. */
function openRoutineSheet(session: StrengthSession): void {
  const { panel, close } = openSheet({ label: 'Save routine' });
  panel.innerHTML = `
    <header class="sheet__head">
      <div class="sheet__headtext">
        <h2 class="sheet__title">Save routine</h2>
        <p class="sheet__sub">${escapeHtml(session.name)} · ${exerciseLabel(session.exercises.length)} · ${setLabel(templateSets(session.exercises))}</p>
      </div>
      <button class="iconbtn" type="button" data-close aria-label="Close">${icon('close')}</button>
    </header>
    <div class="sheet__body">
      <label class="field field--wide">
        <span class="field__label">Routine name</span>
        <input class="field__input field__input--text" id="routine-name" type="text" maxlength="80" value="${escapeHtml(session.name)}" />
      </label>
      <p class="fine fine--dim">The loads in this session become starting targets. Starting the routine copies them into a new workout, so this session and the routine stay separate.</p>
    </div>
    <footer class="sheet__foot">
      <button class="btn btn--primary btn--block" type="button" id="save-routine">Save routine</button>
    </footer>`;
  const input = must<HTMLInputElement>(panel, '#routine-name');
  const save = (): void => {
    const name = input.value.trim();
    if (!name) {
      toast('Give the routine a name');
      input.focus();
      return;
    }
    const created = addStrengthTemplate({ name, exercises: session.exercises });
    if (!created) {
      toast('This workout has no sets to save');
      return;
    }
    toast(`Routine saved · ${created.name}`);
    close();
  };
  panel.querySelector('[data-close]')?.addEventListener('click', close);
  panel.querySelector('#save-routine')?.addEventListener('click', save);
  input.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    save();
  });
  input.select();
}

/** Rename a saved routine without opening the whole strength builder. */
function openRenameRoutineSheet(routine: StrengthTemplate): void {
  const { panel, close } = openSheet({ label: 'Rename routine' });
  panel.innerHTML = `
    <header class="sheet__head">
      <div class="sheet__headtext">
        <h2 class="sheet__title">Rename routine</h2>
        <p class="sheet__sub">${exerciseLabel(routine.exercises.length)} · ${setLabel(templateSets(routine.exercises))}</p>
      </div>
      <button class="iconbtn" type="button" data-close aria-label="Close">${icon('close')}</button>
    </header>
    <div class="sheet__body">
      <label class="field field--wide">
        <span class="field__label">Routine name</span>
        <input class="field__input field__input--text" id="rename-routine" type="text" maxlength="80" value="${escapeHtml(routine.name)}" />
      </label>
      <p class="fine fine--dim">The exercises and target loads stay the same.</p>
    </div>
    <footer class="sheet__foot">
      <button class="btn btn--primary btn--block" type="button" id="rename-save">Save name</button>
    </footer>`;
  const input = must<HTMLInputElement>(panel, '#rename-routine');
  const save = (): void => {
    if (!renameStrengthTemplate(routine.id, input.value)) {
      toast('Give the routine a name');
      input.focus();
      return;
    }
    close();
    toast('Routine renamed');
  };
  panel.querySelector('[data-close]')?.addEventListener('click', close);
  panel.querySelector('#rename-save')?.addEventListener('click', save);
  input.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    save();
  });
  input.select();
}

let showAllSessions = false;
let restTicker = 0;

export function renderTrain(host: HTMLElement): void {
  const state = getState();
  const today = todayKey();
  const weekStart = addDays(today, -6);
  const sessions = strengthSorted();
  const week = sessions.filter((session) => session.date >= weekStart);
  const workouts = state.workouts.filter((workout) => workout.date >= weekStart);
  const volume = week.reduce((sum, session) => sum + sessionVolume(session), 0);
  const sets = week.reduce((sum, session) => sum + sessionSets(session), 0);
  const minutes =
    week.reduce((sum, session) => sum + session.minutes, 0) +
    workouts.reduce((sum, workout) => sum + workout.minutes, 0);
  const cardioKcal = workouts.reduce((sum, workout) => sum + workout.kcal, 0);
  const burned = week.reduce((sum, session) => sum + session.kcal, 0) + cardioKcal;
  const cardioToday = state.workouts
    .filter((workout) => workout.date === today)
    .reduce((sum, workout) => sum + workout.kcal, 0);
  const allBests = personalBests(sessions);
  const bests = allBests.slice(0, 5);
  const last = lastStrengthSession();
  const routines = strengthTemplates();
  const programme = activeProgramme();
  const programmeInfo = programme ? programmeStatus(programme, sessions, today) : null;
  const recent = showAllSessions ? sessions : sessions.slice(0, 5);
  const rest = readRest();
  const restLeft = rest ? restRemaining(rest) : 0;

  host.innerHTML = `
    <header class="head">
      <div class="head__line">
        <h1 class="head__title">Train</h1>
        <button class="btn btn--primary btn--head" type="button" data-start-strength>${icon('plus', 16)} Workout</button>
      </div>
    </header>

    <div class="kpis">
      <div class="kpi"><span class="kpi__k">Workouts</span><b class="kpi__v">${week.length + workouts.length}</b><span class="kpi__u">last 7 days</span></div>
      <div class="kpi"><span class="kpi__k">Volume</span><b class="kpi__v">${fmtKcal(volume)}<i> kg</i></b><span class="kpi__u">${sets} ${sets === 1 ? 'set' : 'sets'}</span></div>
      <div class="kpi"><span class="kpi__k">Time</span><b class="kpi__v">${minutes}<i> min</i></b><span class="kpi__u">${fmtKcal(burned)} kcal burned</span></div>
      <div class="kpi"><span class="kpi__k">Personal bests</span><b class="kpi__v">${allBests.length}</b><span class="kpi__u">heaviest sets tracked</span></div>
    </div>

    ${
      !sessions.length && !workouts.length
        ? `<div class="notice">
             <p class="notice__title">Strength, recorded properly.</p>
             <p class="notice__body">Log sets, reps and load. Fuel keeps the volume, recent sessions and personal bests. Save a session as a routine when you want to run it again.</p>
             <div class="row row--wrap">
               <button class="btn btn--primary" type="button" data-start-strength>${icon('plus', 16)} Start a workout</button>
               <button class="btn btn--ghost" type="button" data-add-cardio>${icon('activity', 16)} Log cardio</button>
             </div>
           </div>`
        : ''
    }

    ${
      last
        ? `<section class="card card--repeat" aria-label="Repeat last workout">
             <div class="repeat-line">
               <div>
                 <span class="card__kicker">Next session</span>
                 <h2 class="repeat-line__name">${escapeHtml(last.name)}</h2>
                 <p class="fine">${setLabel(sessionSets(last))} · ${fmtKcal(sessionVolume(last))} kg volume · ${exerciseLabel(last.exercises.length)}</p>
                 <div class="row row--wrap">
                   <button class="linkbtn" type="button" data-save-routine="${escapeHtml(last.id)}" aria-label="Save ${escapeHtml(last.name)} as a routine">Save as routine</button>
                   <button class="linkbtn" type="button" data-edit-session="${escapeHtml(last.id)}" aria-label="Edit ${escapeHtml(last.name)}">Edit</button>
                 </div>
               </div>
               <button class="btn btn--ghost" type="button" data-repeat>${icon('copy', 16)} Repeat</button>
             </div>
           </section>`
        : ''
    }

    ${
      routines.length || sessions.length
        ? `<section class="card" aria-label="Saved routines">
             <div class="card__head">
               <h2 class="card__title">${icon('copy', 16)} Routines</h2>
               <span class="card__meta">${routines.length ? `${routines.length} saved` : 'none saved'}</span>
             </div>
             ${
               routines.length
                 ? `<ul class="session-list">${routines
                     .map(
                       (routine) => `
                       <li class="session">
                         <div class="session__main">
                           <div class="session__top">
                             <span class="session__name">${escapeHtml(routine.name)}</span>
                             <span class="session__date">${routine.at ? escapeHtml(dayLabel(toKey(new Date(routine.at)))) : 'not used yet'}</span>
                           </div>
                           <p class="session__stats">${exerciseLabel(routine.exercises.length)} · ${setLabel(templateSets(routine.exercises))}</p>
                           <div class="row row--wrap">
                             <button class="linkbtn" type="button" data-edit-routine="${escapeHtml(routine.id)}" aria-label="Edit ${escapeHtml(routine.name)}">Edit</button>
                             <button class="linkbtn" type="button" data-rename-routine="${escapeHtml(routine.id)}" aria-label="Rename ${escapeHtml(routine.name)}">Rename</button>
                           </div>
                         </div>
                         <button class="btn btn--ghost btn--sm" type="button" data-start-routine="${escapeHtml(routine.id)}" aria-label="Start ${escapeHtml(routine.name)}">Start</button>
                         <button class="iconbtn iconbtn--danger iconbtn--sm" type="button" data-del-routine="${escapeHtml(routine.id)}" aria-label="Delete ${escapeHtml(routine.name)}">${icon('trash', 15)}</button>
                       </li>`
                     )
                     .join('')}</ul>`
                 : `<div class="empty empty--tight"><p class="empty__body">Save a workout as a routine, then start it again in one tap. The loads you used come with it.</p></div>`
             }
           </section>`
        : ''
    }

    <section class="card" aria-label="Training programme">
      <div class="card__head">
        <h2 class="card__title">${icon('calendar', 16)} Programme</h2>
        <span class="card__meta">${
          programme && programmeInfo
            ? programmeInfo.state === 'active'
              ? `Week ${programmeInfo.week} of ${programmeInfo.weeks}`
              : programmeInfo.state === 'upcoming'
                ? `Starts ${escapeHtml(monthDay(programmeInfo.start))}`
                : 'Finished'
            : state.programmes.length
              ? `${state.programmes.length} saved · none active`
              : 'none yet'
        }</span>
      </div>
      ${
        programme && programmeInfo
          ? `<div class="session__top">
               <span class="session__name">${escapeHtml(programme.name)}</span>
               <span class="session__date">${programmeInfo.sessionsDone} of ${programmeInfo.sessionsTotal} sessions</span>
             </div>
             <div class="macro macro--p">
               <div class="macro__top"><span>Sessions done</span><b>${pct(programmeInfo.sessionsDone, programmeInfo.sessionsTotal)}<i>%</i></b></div>
               <div class="macro__bar" aria-hidden="true"><i style="width:${pct(programmeInfo.sessionsDone, programmeInfo.sessionsTotal)}%"></i></div>
             </div>
             <p class="fine fine--dim">${
               programmeInfo.state === 'upcoming'
                 ? `Week 1 starts ${escapeHtml(monthDay(programmeInfo.start))}.`
                 : programmeInfo.state === 'ended'
                   ? `Ended ${escapeHtml(monthDay(programmeInfo.end))}.`
                   : `Week ${programmeInfo.week} of ${programmeInfo.weeks} · ${programmeInfo.daysDone} of ${programmeInfo.daysPlanned} done this week.`
             }</p>
             <ul class="items">${programmeInfo.thisWeek
               .map((day) => {
                 const routine = strengthTemplateById(day.routineId);
                 const routineName = routine?.name ?? 'Routine';
                 const tags = [
                   day.date === today && programmeInfo.state === 'active' ? 'Today' : '',
                   day.done ? 'Done' : '',
                 ]
                   .filter(Boolean)
                   .join(' · ');
                 return `<li class="item">
                   <div class="item__main item__main--static">
                     <span class="item__name">${WEEKDAY_SHORT[day.weekday]} · ${escapeHtml(routineName)}</span>
                     <span class="item__sub">${escapeHtml(monthDay(day.date))}${tags ? ` · ${tags}` : ''}</span>
                   </div>
                   ${
                     day.done
                       ? `<span class="item__kcal" aria-label="Done">${icon('check', 15)}</span>`
                       : !routine
                         ? ''
                         : programmeInfo.state === 'active'
                           ? `<button class="btn btn--ghost btn--sm" type="button" data-start-programme-day="${day.weekday}" aria-label="Start ${escapeHtml(routineName)} for ${escapeHtml(monthDay(day.date))}">Start</button>`
                           : ''
                   }
                 </li>`;
               })
               .join('')}</ul>
             <p class="fine fine--dim">A day is marked done when a workout is saved on that date from the planned routine.${
               programmeInfo.state === 'active' ? ' A future day in this week starts today.' : ''
             }</p>`
          : `<div class="empty empty--tight"><p class="empty__body">${
              routines.length
                ? 'Build a programme to put your routines on weekdays for a set number of weeks. Planned days show here with a Start button.'
                : 'Save a workout as a routine, then build a programme to schedule it across weeks.'
            }</p></div>`
      }
      <button class="btn btn--ghost btn--block" type="button" data-open-programmes>${programme ? 'Manage programmes' : routines.length ? 'Build programme' : 'Open programmes'}</button>
    </section>

    <section class="card rest-card ${rest && restLeft === 0 ? 'is-done' : ''}" aria-label="Rest timer">
      <div class="card__head">
        <h2 class="card__title">${icon('timer', 16)} Rest</h2>
        <span class="card__meta" id="rest-state">${rest ? (restLeft > 0 ? 'counting' : 'ready') : 'not started'}</span>
      </div>
      <div class="rest">
        <b class="rest__clock" id="rest-clock">${rest ? restClock(restLeft) : restClock(lastRestSeconds() * 1_000)}</b>
        <div class="chips chips--wrap">
          ${[60, 90, 120, 180]
            .map((seconds) => `<button class="chip" type="button" data-rest="${seconds}">${seconds < 120 ? `${seconds}s` : `${seconds / 60}m`}</button>`)
            .join('')}
          <button class="iconbtn iconbtn--sm" type="button" data-rest-stop aria-label="Stop rest timer">${icon('close', 14)}</button>
        </div>
      </div>
      <p class="fine fine--dim">${rest ? `After ${escapeHtml(rest.label)}. ` : ''}Tap a length between sets, or use the timer button beside a set. It keeps running when you change tabs or reload, with no sound or vibration.</p>
    </section>

    <section class="card" aria-label="Recent strength sessions">
      <div class="card__head">
        <h2 class="card__title">${icon('dumbbell', 16)} Strength</h2>
        <span class="card__meta">${sessions.length} ${sessions.length === 1 ? 'session' : 'sessions'} all time</span>
      </div>
      ${
        recent.length
          ? `<ul class="session-list">${recent
              .map(
                (session) => `
                <li class="session">
                  <div class="session__main">
                    <div class="session__top">
                      <span class="session__name">${escapeHtml(session.name)}</span>
                      <span class="session__date">${escapeHtml(dayLabel(session.date))}</span>
                    </div>
                    <p class="session__meta">${session.exercises.map((exercise) => escapeHtml(exercise.name)).join(' · ')}</p>
                    <p class="session__stats">${setLabel(sessionSets(session))} · ${fmtKcal(sessionVolume(session))} kg · ${session.minutes} min · ${fmtKcal(session.kcal)} kcal</p>
                    <button class="linkbtn" type="button" data-save-routine="${escapeHtml(session.id)}" aria-label="Save ${escapeHtml(session.name)} as a routine">Save as routine</button>
                  </div>
                  <button class="iconbtn iconbtn--sm" type="button" data-edit-session="${escapeHtml(session.id)}" aria-label="Edit ${escapeHtml(session.name)}">${icon('edit', 15)}</button>
                  <button class="iconbtn iconbtn--danger iconbtn--sm" type="button" data-del-session="${escapeHtml(session.id)}" aria-label="Delete ${escapeHtml(session.name)}">${icon('trash', 15)}</button>
                </li>`
              )
              .join('')}</ul>`
          : `<div class="empty empty--tight"><p class="empty__body">No strength sessions yet. Sets you log here count toward your daily training burn.</p></div>`
      }
      ${sessions.length > 5 ? `<button class="btn btn--ghost btn--block" type="button" data-toggle-sessions>${showAllSessions ? 'Show recent sessions' : `Show all ${sessions.length} sessions`}</button>` : ''}
      <div class="strength-actions">
        ${
          sessions.length
            ? `<button class="btn btn--ghost" type="button" data-exercise-history aria-label="View exercise history">${icon('chart', 16)} Lift history</button>`
            : ''
        }
        <button class="btn btn--ghost" type="button" data-start-strength>${icon('plus', 16)} Log strength</button>
      </div>
    </section>

    ${
      bests.length
        ? `<section class="card" aria-label="Personal bests">
             <div class="card__head"><h2 class="card__title">${icon('bolt', 16)} Personal bests</h2><span class="card__meta">heaviest set</span></div>
             <ul class="bests">${bests
               .map(
                 (best) => `<li><button class="best" type="button" data-exercise-history="${escapeHtml(exerciseHistoryKey({ id: best.exerciseId, name: best.name }))}" aria-label="View history for ${escapeHtml(best.name)}"><span class="best__name">${escapeHtml(best.name)}</span><span class="best__value">${fmtKg(best.weightKg)} <i>kg × ${best.reps}</i></span><span class="best__date">${escapeHtml(monthDay(best.date))}</span><span class="best__chevron">${icon('right', 12)}</span><span class="best__est">top-set est. 1RM ${fmtKg(epley1RM(best.weightKg, best.reps))} kg</span></button></li>`
               )
               .join('')}</ul>
             <p class="fine fine--dim bests__hint">Tap a lift to see its last ${EXERCISE_HISTORY_LIMIT} sessions.</p>
           </section>`
        : ''
    }

    <section class="card" aria-label="Cardio">
      <div class="card__head">
        <h2 class="card__title">${icon('activity', 16)} Cardio</h2>
        <span class="card__meta">${fmtKcal(cardioToday)} kcal today</span>
      </div>
      ${
        workouts.length
          ? `<ul class="items">${workouts
              .slice()
              .reverse()
              .map(
                (workout) => `
                <li class="item">
                  <div class="item__main item__main--static"><span class="item__name">${escapeHtml(workout.name)}</span><span class="item__sub">${escapeHtml(dayLabel(workout.date))} · ${workout.minutes} min</span></div>
                  <span class="item__kcal">${fmtKcal(workout.kcal)}</span>
                  <button class="item__del" type="button" data-del-cardio="${escapeHtml(workout.id)}" aria-label="Remove ${escapeHtml(workout.name)}">${icon('close', 15)}</button>
                </li>`
              )
              .join('')}</ul>`
          : `<p class="fine">Walking, running, cycling — any sustained movement can be logged with an estimated burn.</p>`
      }
      <button class="btn btn--ghost btn--block" type="button" data-add-cardio>${icon('plus', 16)} Add cardio</button>
    </section>

    <p class="fine fine--dim page-note">Strength loads are stored in kilograms. Training burn uses the standard MET equation and the minutes saved with each session.</p>`;

  host.querySelectorAll<HTMLButtonElement>('[data-start-strength]').forEach((button) => {
    button.addEventListener('click', () => openStrengthSheet({ date: today }));
  });
  host.querySelectorAll<HTMLButtonElement>('[data-exercise-history]').forEach((button) => {
    button.addEventListener('click', () =>
      openExerciseHistorySheet(button.dataset.exerciseHistory || undefined)
    );
  });

  const restClockNode = host.querySelector<HTMLElement>('#rest-clock');
  const restStateNode = host.querySelector<HTMLElement>('#rest-state');
  const restCard = host.querySelector<HTMLElement>('.rest-card');
  const paintRest = (): void => {
    if (!restClockNode || !host.contains(restClockNode)) {
      clearInterval(restTicker);
      return;
    }
    const current = readRest();
    if (!current) {
      restClockNode.textContent = restClock(lastRestSeconds() * 1_000);
      if (restStateNode) restStateNode.textContent = 'not started';
      restCard?.classList.remove('is-done');
      return;
    }
    const left = restRemaining(current);
    restClockNode.textContent = restClock(left);
    if (restStateNode) restStateNode.textContent = left > 0 ? 'counting' : 'ready';
    restCard?.classList.toggle('is-done', left === 0);
  };
  host.querySelectorAll<HTMLButtonElement>('[data-rest]').forEach((button) => {
    button.addEventListener('click', () => {
      startRest(Number(button.dataset.rest));
      paintRest();
    });
  });
  host.querySelector('[data-rest-stop]')?.addEventListener('click', () => {
    stopRest();
    paintRest();
  });
  clearInterval(restTicker);
  restTicker = 0;
  if (restClockNode) {
    restTicker = window.setInterval(paintRest, 1_000);
  }
  host.querySelector('[data-toggle-sessions]')?.addEventListener('click', () => {
    showAllSessions = !showAllSessions;
    renderTrain(host);
  });
  host.querySelector('[data-repeat]')?.addEventListener('click', () => {
    if (last) openStrengthSheet({ from: last });
  });
  host.querySelectorAll<HTMLButtonElement>('[data-save-routine]').forEach((button) => {
    button.addEventListener('click', () => {
      const session = sessions.find((item) => item.id === button.dataset.saveRoutine);
      if (session) openRoutineSheet(session);
    });
  });
  host.querySelectorAll<HTMLButtonElement>('[data-start-routine]').forEach((button) => {
    button.addEventListener('click', () => {
      const routine = strengthTemplateById(button.dataset.startRoutine ?? '');
      if (!routine) return;
      // The used date moves only when the new session is saved, not on a tap.
      openStrengthSheet({ date: today, template: routine });
    });
  });
  host.querySelectorAll<HTMLButtonElement>('[data-open-programmes]').forEach((button) => {
    button.addEventListener('click', () => openProgrammeSheet());
  });
  host.querySelectorAll<HTMLButtonElement>('[data-start-programme-day]').forEach((button) => {
    button.addEventListener('click', () => {
      if (!programme || !programmeInfo) return;
      const weekday = Number(button.dataset.startProgrammeDay);
      const day = programmeInfo.thisWeek.find((item) => item.weekday === weekday && !item.done);
      if (!day) return;
      const routine = strengthTemplateById(day.routineId);
      if (!routine) return;
      // A planned day later this week logs on today; a past day keeps its date.
      openStrengthSheet({ date: day.date <= today ? day.date : today, template: routine });
    });
  });
  host.querySelectorAll<HTMLButtonElement>('[data-edit-routine]').forEach((button) => {
    button.addEventListener('click', () => {
      const routine = strengthTemplateById(button.dataset.editRoutine ?? '');
      if (routine) openStrengthSheet({ editRoutine: routine });
    });
  });
  host.querySelectorAll<HTMLButtonElement>('[data-rename-routine]').forEach((button) => {
    button.addEventListener('click', () => {
      const routine = strengthTemplateById(button.dataset.renameRoutine ?? '');
      if (routine) openRenameRoutineSheet(routine);
    });
  });
  host.querySelectorAll<HTMLButtonElement>('[data-del-routine]').forEach((button) => {
    button.addEventListener('click', async () => {
      const routine = strengthTemplateById(button.dataset.delRoutine ?? '');
      if (!routine) return;
      const ok = await confirmSheet({
        title: 'Delete this routine?',
        body: `${escapeHtml(routine.name)} will be removed. Workouts you logged from it stay in your history.`,
        confirm: 'Delete routine',
        danger: true,
      });
      if (!ok) return;
      const snapshot = {
        name: routine.name,
        exercises: routine.exercises.map((exercise) => ({
          ...exercise,
          sets: exercise.sets.map((set) => ({ ...set })),
        })),
      };
      removeStrengthTemplate(routine.id);
      toast('Routine removed', {
        label: 'Undo',
        run: () => {
          addStrengthTemplate(snapshot);
          toast('Routine restored');
        },
      });
    });
  });
  host.querySelectorAll<HTMLButtonElement>('[data-add-cardio]').forEach((button) => {
    button.addEventListener('click', () => openActivitySheet({ date: today }));
  });
  host.querySelectorAll<HTMLButtonElement>('[data-del-cardio]').forEach((button) => {
    button.addEventListener('click', () => {
      const id = button.dataset.delCardio ?? '';
      const workout = getState().workouts.find((item) => item.id === id);
      if (!workout) return;
      removeWorkout(id);
      toast(`${workout.name} removed`, {
        label: 'Undo',
        run: () => {
          addWorkout({
            date: workout.date,
            name: workout.name,
            minutes: workout.minutes,
            kcal: workout.kcal,
          });
          toast('Restored');
        },
      });
    });
  });
  host.querySelectorAll<HTMLButtonElement>('[data-edit-session]').forEach((button) => {
    button.addEventListener('click', () => {
      const session = sessions.find((item) => item.id === button.dataset.editSession);
      if (session) openStrengthSheet({ edit: session });
    });
  });
  host.querySelectorAll<HTMLButtonElement>('[data-del-session]').forEach((button) => {
    button.addEventListener('click', async () => {
      const session = sessions.find((item) => item.id === button.dataset.delSession);
      if (!session) return;
      const ok = await confirmSheet({
        title: 'Delete this workout?',
        body: `${escapeHtml(session.name)} on ${escapeHtml(dayLabel(session.date))} will be removed, including its training burn.`,
        confirm: 'Delete workout',
        danger: true,
      });
      if (!ok) return;
      removeStrengthSession(session.id);
      toast('Workout removed');
    });
  });
}