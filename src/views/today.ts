import { addDays, dayLabel, longDate, monthDay, todayKey } from '../lib/date';
import { mealKcalTargets } from '../lib/nutrition';
import { BACKUP_REMINDER_DAYS, backupAge } from '../lib/backup';
import type { BackupWarning } from '../lib/backup-health';
import { shareBackup } from '../lib/export';
import {
  escapeHtml,
  kcal as fmtKcal,
  grams as fmtG,
  kg as fmtKg,
  kgToLb,
  pct,
  formatPortion,
} from '../lib/format';
import {
  MEALS,
  MEAL_LABEL,
  activeFast,
  addEntryFromFood,
  addWater,
  addWorkout,
  allFoods,
  burnedFor,
  coachSafety,
  duplicateEntry,
  endFast,
  entriesForMeal,
  fastsSorted,
  findFood,
  getState,
  latestWeight,
  loadSampleDay,
  logPlate,
  noteFor,
  recipeById,
  removeEntries,
  removeEntry,
  removeWorkout,
  restoreEntry,
  startFast,
  strengthFor,
  targets,
  totalsFor,
  usualFoods,
  waterFor,
  weeklyBudget,
  weeklyWeightChange,
  workoutsFor,
} from '../lib/store';
import { confirmSheet, icon, toast } from '../ui/dom';
import {
  openActivitySheet,
  openCoachSetupSheet,
  openFoodSheet,
  openNoteSheet,
  openPlateSheet,
  openRepeatSheet,
  openScanSheet,
  openWeightSheet,
} from '../ui/actions';
import { preloadRoute } from '../ui/routes';
import { whatFits } from '../lib/coach/whatFits';
import { summarizeBlocked } from '../lib/coach/blockedSummary';

const RING_R = 56;
const RING_C = 2 * Math.PI * RING_R;
const BACKUP_DISMISS_KEY = 'fuel.backup.dismissed';
/** The coach card shows alternatives, not a single prescription. */
const COACH_CANDIDATE_LIMIT = 3;

function mealForNow(): (typeof MEALS)[number] {
  const hour = new Date().getHours();
  if (hour < 11) return 'breakfast';
  if (hour < 15) return 'lunch';
  if (hour < 21) return 'dinner';
  return 'snack';
}
let fastTicker = 0;

function clockDuration(ms: number): string {
  const totalMinutes = Math.max(0, Math.floor(ms / 60_000));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${hours}h ${String(minutes).padStart(2, '0')}m`;
}

function backupWarningMarkup(warning: BackupWarning): string {
  const next =
    warning.kind === 'paused'
      ? 'reconnect the folder in Settings.'
      : warning.kind === 'stale'
        ? 'check the folder in Settings.'
        : warning.kind === 'locked'
          ? 'unlock the folder in Settings.'
          : 'open Settings → Data to fix the folder.';
  return `
    <div class="notice notice--warn" data-auto-backup-warning data-kind="${warning.kind}" role="note">
      <p class="notice__title">${escapeHtml(warning.title)}</p>
      <p class="notice__body">${escapeHtml(warning.message)} Your diary is still on this device. Use Export JSON for a copy, or ${next}</p>
      <div class="row row--wrap">
        <button class="btn btn--ghost btn--sm" type="button" data-auto-backup-export>Export JSON</button>
        <a class="btn btn--ghost btn--sm" href="#settings">Settings</a>
      </div>
    </div>`;
}

function ringMarkup(progress: number, over: boolean, remaining: number): string {
  const offset = RING_C * (1 - Math.min(1, progress));
  return `
    <div class="ring ${over ? 'ring--over' : ''}">
      <svg class="ring__svg" viewBox="0 0 128 128" role="img" aria-label="${Math.round(progress * 100)}% of today's budget">
        <circle class="ring__track" cx="64" cy="64" r="${RING_R}"></circle>
        <circle class="ring__fill" cx="64" cy="64" r="${RING_R}" stroke-dasharray="${RING_C.toFixed(1)}" stroke-dashoffset="${offset.toFixed(1)}" transform="rotate(-90 64 64)"></circle>
      </svg>
      <div class="ring__center">
        <b>${fmtKcal(Math.abs(remaining))}</b>
        <span>${over ? 'over' : 'kcal left'}</span>
      </div>
    </div>`;
}

export function renderToday(
  host: HTMLElement,
  date: string,
  go: (date: string) => void,
  warning: BackupWarning | null = null
): void {
  const state = getState();
  const target = targets();
  const totals = totalsFor(date);
  const burned = burnedFor(date);
  const exerciseCredit = state.settings.habits.exerciseCredit;
  const netCarbs = state.settings.habits.netCarbs;
  const carbs = netCarbs ? Math.max(0, totals.c - totals.fiber) : totals.c;
  const carbsTarget = netCarbs ? Math.max(0, target.carbs - target.fiber) : target.carbs;
  const budget = target.kcal + (exerciseCredit ? burned : 0);
  const mealBudget = mealKcalTargets(budget, state.settings.habits.mealSplit);
  const weekly = state.settings.habits.budgetMode === 'weekly' ? weeklyBudget(date) : null;
  const remaining = budget - totals.kcal;
  const over = remaining < 0;
  const progress = budget > 0 ? totals.kcal / budget : 0;
  const today = todayKey();
  const entryCount = MEALS.reduce((count, meal) => count + entriesForMeal(date, meal).length, 0);
  const workouts = workoutsFor(date);
  const strength = strengthFor(date);
  const weight = latestWeight();
  const weeklyChange = weeklyWeightChange();
  const imperial = state.settings.profile.units === 'imperial';
  const weightValue = weight ? weight.kg : state.settings.profile.weightKg;
  const isPast = date < today;
  const subline = longDate(date);
  const usualMeal = mealForNow();
  // The strip is a today tool: on a past day it would suggest logging there.
  const usual = date === today ? usualFoods(usualMeal, 5) : [];
  const coach = state.settings.coach;
  const coachGate = coachSafety();
  const coachMealKcal = entriesForMeal(date, usualMeal).reduce((sum, item) => sum + item.kcal, 0);
  const coachResult =
    date === today && coach.status === 'active' && coachGate.allowed
      ? whatFits({
          foods: allFoods().filter((food) => food.cat !== 'recipes'),
          recipes: state.recipes,
          plates: state.plates,
          lookup: { food: findFood, recipe: recipeById },
          overrides: coach.overrides,
          restrictions: coach.restrictions,
          dailyRemaining: remaining,
          mealRemaining: (mealBudget[MEALS.indexOf(usualMeal)] ?? 0) - coachMealKcal,
          limit: COACH_CANDIDATE_LIMIT,
        })
      : null;
  // Recipes and plates are both compound candidates. A typed summary keeps a
  // fully tagged legacy recipe from being described as unchecked, and a plate
  // from being described as if it had its own confirmation.
  const blockedSummary = summarizeBlocked(coachResult?.blocked ?? []);
  let coachCard = '';
  if (date === today) {
    if (coach.status === 'unset') {
      coachCard = `
        <section class="card coach-card" aria-label="Food coach">
          <div class="card__head">
            <h2 class="card__title">${icon('check', 16)} What fits?</h2>
            <span class="card__meta">coach off</span>
          </div>
          <p class="coach-card__lead">Set your diet and allergens once. Fuel will suggest up to three realistic servings that fit the calories left — without guessing about ingredients.</p>
          <button class="btn btn--primary btn--block" type="button" data-coach-setup>Set up food coach</button>
        </section>`;
    } else if (coach.status === 'paused') {
      coachCard = `
        <section class="card coach-card" aria-label="Food coach">
          <div class="card__head">
            <h2 class="card__title">${icon('check', 16)} What fits?</h2>
            <span class="card__meta">paused</span>
          </div>
          <p class="coach-card__lead">Your food rules are saved. Resume when you want budget-aware suggestions again.</p>
          <button class="btn btn--ghost btn--block" type="button" data-coach-setup>${icon('sliders', 16)} Review and resume</button>
        </section>`;
    } else if (coach.status === 'blocked' || !coachGate.allowed) {
      coachCard = `
        <section class="card coach-card" aria-label="Food coach">
          <div class="card__head">
            <h2 class="card__title">${icon('check', 16)} What fits?</h2>
            <span class="card__meta">safety hold</span>
          </div>
          <p class="coach-card__lead">${escapeHtml(coachGate.blocks[0]?.message ?? 'The coach is paused for safety.')}</p>
          <button class="btn btn--ghost btn--block" type="button" data-coach-setup>Review setup</button>
        </section>`;
    } else if (coachResult) {
      const candidates = coachResult.candidates;
      coachCard = `
        <section class="card coach-card" aria-label="What fits">
          <div class="card__head">
            <h2 class="card__title">${icon('check', 16)} What fits?</h2>
            <span class="card__meta">${coachResult.fitCount} ${coachResult.fitCount === 1 ? 'option' : 'options'}</span>
          </div>
          <p class="coach-card__lead">Up to three realistic servings that fit your remaining budget for ${MEAL_LABEL[usualMeal].toLowerCase()} and pass every food rule.</p>
          ${coachGate.maintainOnly && coachGate.cautions[0] ? `<p class="fine fine--warn">${escapeHtml(coachGate.cautions[0].message)}</p>` : ''}
          ${
            candidates.length
              ? `<ul class="coach-list">${candidates
                  .map(
                    (candidate) => `<li class="coach-item">
                      <div class="coach-item__main">
                        <span class="coach-item__name">${escapeHtml(candidate.name)}</span>
                        <span class="coach-item__meta">${candidate.servingGrams > 0 ? `${escapeHtml(formatPortion(candidate.servingGrams, state.settings.profile.units))} · ` : ''}${fmtKcal(candidate.macros.kcal)} kcal · ${fmtG(candidate.macros.p)} P · ${fmtG(candidate.macros.c)} C · ${fmtG(candidate.macros.f)} F</span>
                      </div>
                      <button class="btn btn--primary btn--sm" type="button" data-coach-add="${escapeHtml(candidate.key)}">Add</button>
                    </li>`
                  )
                  .join('')}</ul>`
              : `<p class="coach-card__empty">Nothing in your food list fits both the remaining budget and every rule. Try a smaller logged portion, or review your target.</p>`
          }
          ${
            blockedSummary
              ? `<div class="coach-card__foot coach-card__foot--wrap">
                   <span class="fine--warn">${blockedSummary.text}</span>
                   <span class="coach-card__links">
                     ${blockedSummary.showRecipes ? '<button class="linkbtn" type="button" data-coach-recipes>Review recipes</button>' : ''}
                     ${blockedSummary.showPlates ? '<button class="linkbtn" type="button" data-coach-plates>Open plates</button>' : ''}
                   </span>
                 </div>`
              : ''
          }
          <div class="coach-card__foot">
            <span>${coachGate.maintainOnly ? 'Maintenance-only' : 'Your rules are on'}</span>
            <button class="linkbtn" type="button" data-coach-setup>Edit rules</button>
          </div>
        </section>`;
    }
  }
  const earliestEntry = state.entries.length
    ? state.entries.reduce((min, entry) => (entry.date < min ? entry.date : min), state.entries[0].date)
    : null;
  const backup = backupAge(state.lastExportAt, earliestEntry, Date.now());
  let nudgeDismissed = false;
  try {
    nudgeDismissed = localStorage.getItem(BACKUP_DISMISS_KEY) === String(state.lastExportAt);
  } catch {
    /* private mode: still show the hint, it is only a reminder */
  }
  const showBackupNudge = Boolean(
    backup && backup.days >= BACKUP_REMINDER_DAYS && !nudgeDismissed && !warning
  );
  const nudgeTitle = backup
    ? backup.since === 'export'
      ? `Last backup ${backup.days} days ago`
      : 'No backup yet'
    : '';
  const usualLabel = MEAL_LABEL[usualMeal].toLowerCase();
  const water = waterFor(date);
  const waterTarget = state.settings.habits.waterMl;
  const note = noteFor(date);
  const waterProgress = waterTarget > 0 ? water / waterTarget : 0;
  const fast = activeFast();
  const fastGoal = state.settings.habits.fastHours;
  const lastFast = fastsSorted().find((item) => item.end !== undefined);
  const previousDate = addDays(date, -1);
  // Prefer the nearest earlier logged day when copying a day; if none, the
  // date picker still opens on yesterday so the user can choose further back.
  const copySourceDate =
    [...new Set(state.entries.filter((entry) => entry.date < date).map((entry) => entry.date))]
      .sort()
      .pop() ?? previousDate;
  const sessionCount = workouts.length + strength.length;
  const hasDayData =
    entryCount > 0 ||
    sessionCount > 0 ||
    state.weights.some((log) => log.date === date) ||
    state.water.some((log) => log.date === date) ||
    state.measurements.some((log) => log.date === date) ||
    state.vitals.some((log) => log.date === date) ||
    Boolean(note);
  // A fast is a live clock, not a diary row. Showing it while browsing a past
  // day would make "End fast" look like it edits that day.
  const fastRow = date !== today ? '' : `
      <div class="wellness__row">
        <span class="wellness__icon wellness__icon--fast">${icon('timer', 18)}</span>
        <div class="wellness__body">
          <div class="wellness__top"><span>Fast</span><b data-fast-time>${fast ? clockDuration(Date.now() - fast.start) : `${fastGoal}h goal`}</b></div>
          ${fast
            ? `<div class="wellness__bar"><i style="width:${Math.min(100, ((Date.now() - fast.start) / (fast.goalHours * 3_600_000)) * 100)}%" data-fast-bar></i></div>
               <div class="wellness__actions">
                 <span class="wellness__note" data-fast-note>Ends ${new Date(fast.start + fast.goalHours * 3_600_000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</span>
                 <button class="btn btn--ghost btn--sm" type="button" data-end-fast>End fast</button>
               </div>`
            : `<div class="wellness__actions">
                 <span class="wellness__note">${lastFast?.end ? `Last ${clockDuration(lastFast.end - lastFast.start)} · ` : ''}Tap to start</span>
                 <button class="chip" type="button" data-start-fast="${fastGoal}" aria-label="Start a ${fastGoal} hour fast">${fastGoal}h</button>
                 <button class="chip" type="button" data-start-fast="${fastGoal === 16 ? 18 : 16}" aria-label="Start a ${fastGoal === 16 ? 18 : 16} hour fast">${fastGoal === 16 ? 18 : 16}h</button>
               </div>`}
        </div>
      </div>`;

  host.innerHTML = `
    <header class="head head--today">
      <h1 class="sr-only">Today</h1>
      <div class="datebar">
        <button class="iconbtn" type="button" data-prev aria-label="Previous day">${icon('left')}</button>
        <div class="datebar__mid">
          <span class="datebar__label">${escapeHtml(dayLabel(date))}</span>
          <span class="datebar__sub">${escapeHtml(subline)}</span>
          <input class="datebar__input" type="date" value="${date}" max="${today}" aria-label="Choose a date" />
        </div>
        <button class="iconbtn" type="button" data-next aria-label="Next day" ${date >= today ? 'disabled' : ''}>${icon('right')}</button>
      </div>
    </header>

    ${warning ? backupWarningMarkup(warning) : ''}

    ${
      showBackupNudge
        ? `<div class="nudge" data-nudge role="status">
             <div class="nudge__body">
               <b>${escapeHtml(nudgeTitle)}</b>
               <span>${entryCount ? `${entryCount} ${entryCount === 1 ? 'entry lives' : 'entries live'} only on this device.` : 'Your diary lives only on this device.'}</span>
             </div>
             <button class="btn btn--ghost btn--sm" type="button" data-backup>Back up</button>
             <button class="iconbtn iconbtn--sm" type="button" data-nudge-close aria-label="Dismiss backup reminder">${icon('close', 14)}</button>
           </div>`
        : ''
    }

    <section class="hero" aria-label="Energy budget">
      ${ringMarkup(progress, over, remaining)}
      <div class="hero__side">
        <div class="hero__stats">
          <div class="stat"><span class="stat__k">Food</span><span class="stat__v">${fmtKcal(totals.kcal)}</span></div>
          <div class="stat"><span class="stat__k">Target</span><span class="stat__v">${fmtKcal(target.kcal)}</span></div>
          <div class="stat"><span class="stat__k">Training</span><span class="stat__v">${fmtKcal(burned)}</span></div>
        </div>
        <p class="hero__note">${exerciseCredit ? 'Target + training − food' : 'Target − food · training tracked separately'}</p>
        ${weekly
          ? `<div class="weekline">
               <span class="weekline__k">7-day balance</span>
               <b class="weekline__v ${weekly.balance < 0 ? 'is-over' : ''}">${weekly.balance < 0 ? `${fmtKcal(-weekly.balance)} over` : `${fmtKcal(weekly.balance)} left`}</b>
               <small>${escapeHtml(monthDay(weekly.start))}–${escapeHtml(monthDay(weekly.end))} · ${fmtKcal(weekly.target)} target${exerciseCredit ? ' · incl. training' : ''}</small>
             </div>`
          : ''}
        <div class="macros">
          <div class="macro macro--p">
            <div class="macro__top"><span>Protein</span><b>${fmtG(totals.p)}<i>/${target.protein} g</i></b></div>
            <div class="macro__bar"><i style="width:${pct(totals.p, target.protein)}%"></i></div>
          </div>
          <div class="macro macro--c">
            <div class="macro__top"><span>${netCarbs ? 'Net carbs' : 'Carbs'}</span><b>${fmtG(carbs)}<i>/${carbsTarget} g</i></b></div>
            <div class="macro__bar"><i style="width:${pct(carbs, carbsTarget)}%"></i></div>
          </div>
          <div class="macro macro--f">
            <div class="macro__top"><span>Fat</span><b>${fmtG(totals.f)}<i>/${target.fat} g</i></b></div>
            <div class="macro__bar"><i style="width:${pct(totals.f, target.fat)}%"></i></div>
          </div>
          <div class="macro macro--fiber">
            <div class="macro__top"><span>Fibre</span><b>${fmtG(totals.fiber)}<i>/${target.fiber} g</i></b></div>
            <div class="macro__bar"><i style="width:${pct(totals.fiber, target.fiber)}%"></i></div>
          </div>
        </div>
      </div>
    </section>

    ${coachCard}

    <section class="card wellness" aria-label="Daily habits">
      <div class="wellness__row">
        <span class="wellness__icon wellness__icon--water">${icon('drop', 18)}</span>
        <div class="wellness__body">
          <div class="wellness__top"><span>Water</span><b>${(water / 1000).toFixed(1)} <i>/ ${(waterTarget / 1000).toFixed(1)} L</i></b></div>
          <div class="wellness__bar"><i style="width:${Math.min(100, waterProgress * 100)}%"></i></div>
          <div class="wellness__actions">
            <button class="chip" type="button" data-water="250">+250 ml</button>
            <button class="chip" type="button" data-water="500">+500 ml</button>
            ${water > 0 ? `<button class="iconbtn iconbtn--sm" type="button" data-water="-250" aria-label="Remove 250 millilitres of water">${icon('minus', 14)}</button>` : ''}
          </div>
        </div>
      </div>
      ${fastRow}
    </section>

    <section class="card note-card" aria-label="Daily note">
      <div class="card__head">
        <h2 class="card__title">${icon('note', 16)} Note</h2>
        <button class="linkbtn" type="button" data-note>${note ? 'Edit' : 'Add'}</button>
      </div>
      ${note
        ? `<p class="note-card__text">${escapeHtml(note)}</p>`
        : `<p class="note-card__empty">Anything worth remembering about this day.</p>`}
    </section>

    ${
      entryCount === 0 && sessionCount === 0
        ? `<div class="notice">
             <p class="notice__title">${isPast ? 'Nothing logged this day.' : 'A blank day is a clean slate.'}</p>
             <p class="notice__body">Search the local food database, or quick add a label in seconds.</p>
             <div class="row row--wrap">
               <button class="btn btn--primary" type="button" data-log>${icon('plus', 16)} Log food</button>
               <button class="btn btn--ghost" type="button" data-copy-day>${icon('copy', 16)} Copy a day</button>
               <button class="btn btn--ghost" type="button" data-sample>Load a sample day</button>
             </div>
           </div>`
        : ''
    }

    ${
      usual.length
        ? `<section class="usual" aria-label="Usual ${escapeHtml(usualLabel)}">
             <div class="usual__head">
               <span class="section-label">Usual ${escapeHtml(usualLabel)}</span>
               <span class="usual__hint">one tap</span>
             </div>
             <div class="usual__chips">
               ${usual
                 .map(
                   (item) => `<button class="usual__item" type="button" data-usual="${escapeHtml(item.food.id)}">
                     <span class="usual__name">${escapeHtml(item.food.name)}</span>
                     <span class="usual__meta">${formatPortion(item.grams, state.settings.profile.units)} · ${fmtKcal(item.kcal)} kcal</span>
                   </button>`
                 )
                 .join('')}
             </div>
           </section>`
        : ''
    }

    <section class="card card--meals" aria-label="Meals">
      <div class="card__head meal-card__head">
        <h2 class="card__title">${icon('list', 16)} Meals</h2>
        <div class="meal-card__actions">
          <button class="linkbtn" type="button" data-plates>Plates</button>
          <button class="linkbtn" type="button" data-scan>Scan</button>
          <button class="linkbtn" type="button" data-repeat-menu>Repeat</button>
          <button class="linkbtn linkbtn--dim" type="button" data-copy-day>Copy day</button>
        </div>
      </div>
      ${MEALS.map((meal) => {
        const items = entriesForMeal(date, meal);
        const previousItems = entriesForMeal(previousDate, meal);
        const mealKcal = items.reduce((sum, item) => sum + item.kcal, 0);
        const mealTarget = mealBudget[MEALS.indexOf(meal)] ?? 0;
        return `
          <div class="meal">
            <div class="meal__head">
              <h2 class="meal__title">${MEAL_LABEL[meal]}</h2>
              <span class="meal__total ${mealKcal > mealTarget ? 'is-over' : ''} ${items.length ? '' : 'is-empty'}">${fmtKcal(mealKcal)} / ${fmtKcal(mealTarget)} kcal</span>
              ${previousItems.length ? `<button class="iconbtn meal__repeat" type="button" data-repeat-meal="${meal}" aria-label="Repeat ${MEAL_LABEL[meal].toLowerCase()}" title="Repeat meal">${icon('copy', 15)}</button>` : '<span aria-hidden="true"></span>'}
              <button class="iconbtn meal__add" type="button" data-add="${meal}" aria-label="Add to ${MEAL_LABEL[meal]}">${icon('plus', 18)}</button>
            </div>
            ${
              items.length
                ? `<ul class="items">${items
                    .map(
                      (item) => `
                  <li class="item">
                    <button class="item__main" type="button" data-edit="${escapeHtml(item.id)}">
                      <span class="item__name">${escapeHtml(item.name)}</span>
                      <span class="item__sub">${item.grams ? formatPortion(item.grams, state.settings.profile.units) : 'quick entry'} · ${fmtG(item.p)} P</span>
                    </button>
                    <span class="item__kcal">${fmtKcal(item.kcal)}</span>
                    <button class="item__dup" type="button" data-dup="${escapeHtml(item.id)}" aria-label="Duplicate ${escapeHtml(item.name)}" title="Duplicate">${icon('copy', 14)}</button>
                    <button class="item__del" type="button" data-del="${escapeHtml(item.id)}" aria-label="Remove ${escapeHtml(item.name)}">${icon('close', 15)}</button>
                  </li>`
                    )
                    .join('')}</ul>`
                : `<button class="meal__empty" type="button" data-add="${meal}">Add ${MEAL_LABEL[meal].toLowerCase()}</button>`
            }
          </div>`;
      }).join('')}
    </section>

    <div class="stack">
      <section class="card" aria-label="Training">
        <div class="card__head">
          <h2 class="card__title">${icon('activity', 16)} Training</h2>
          <span class="card__meta">${fmtKcal(burned)} kcal</span>
        </div>
        ${
          workouts.length || strength.length
            ? `<ul class="items">${workouts
                .map(
                  (workout) => `
              <li class="item">
                <div class="item__main item__main--static">
                  <span class="item__name">${escapeHtml(workout.name)}</span>
                  <span class="item__sub">${workout.minutes} min</span>
                </div>
                <span class="item__kcal">${fmtKcal(workout.kcal)}</span>
                <button class="item__del" type="button" data-del-workout="${escapeHtml(workout.id)}" aria-label="Remove ${escapeHtml(workout.name)}">${icon('close', 15)}</button>
              </li>`
                )
                .join('')}${strength
                .map(
                  (session) => `
              <li class="item">
                <div class="item__main item__main--static">
                  <span class="item__name">${escapeHtml(session.name)}</span>
                  <span class="item__sub">Strength · ${session.minutes} min · ${session.exercises.length} ${session.exercises.length === 1 ? 'exercise' : 'exercises'}</span>
                </div>
                <span class="item__kcal">${fmtKcal(session.kcal)}</span>
                <span class="item__del" aria-hidden="true"></span>
              </li>`
                )
                .join('')}</ul>`
            : ''
        }
        <div class="row row--wrap">
          <button class="btn btn--ghost" type="button" data-add-workout>${icon('plus', 16)} Add cardio</button>
          ${strength.length ? `<button class="btn btn--ghost" type="button" data-go-train>${icon('dumbbell', 16)} View training</button>` : ''}
        </div>
      </section>

      <section class="card" aria-label="Weight">
        <div class="card__head">
          <h2 class="card__title">${icon('scale', 16)} Weight</h2>
          <span class="card__meta">${
            weeklyChange === null
              ? 'No recent trend'
              : Math.abs(weeklyChange) < 0.05
                ? `0.0 ${imperial ? 'lb' : 'kg'} / week`
                : `${weeklyChange > 0 ? '+' : '−'}${
                    imperial
                      ? `${kgToLb(Math.abs(weeklyChange)).toFixed(1)} lb`
                      : `${fmtKg(Math.abs(weeklyChange))} kg`
                  } / week`
          }</span>
        </div>
        <div class="weight-now">
          <b>${imperial ? kgToLb(weightValue).toFixed(1) : fmtKg(weightValue)}</b>
          <span>${imperial ? 'lb' : 'kg'}</span>
        </div>
        <p class="fine">${weight ? `Last logged ${escapeHtml(dayLabel(weight.date).toLowerCase())}` : 'Profile weight · log a weigh-in to start a trend line.'}</p>
        <button class="btn btn--ghost btn--block" type="button" data-add-weight>${icon('plus', 16)} Log weight</button>
      </section>
    </div>`;

  const query = <T extends Element>(selector: string) => host.querySelector<T>(selector);

  host.querySelectorAll<HTMLButtonElement>('[data-coach-setup]').forEach((button) => {
    button.addEventListener('click', openCoachSetupSheet);
  });
  host.querySelector('[data-coach-recipes]')?.addEventListener('click', () => {
    openFoodSheet({ date, meal: usualMeal, category: 'recipes' });
  });
  host.querySelector('[data-coach-plates]')?.addEventListener('click', () => {
    openPlateSheet({ date, meal: usualMeal });
  });
  host.querySelectorAll<HTMLButtonElement>('[data-coach-add]').forEach((button) => {
    button.addEventListener('click', () => {
      const candidate = coachResult?.candidates.find((item) => item.key === button.dataset.coachAdd);
      if (!candidate) return;
      if (candidate.kind === 'plate') {
        const entries = logPlate(candidate.sourceId, date, usualMeal);
        if (!entries.length) return;
        const kcal = entries.reduce((sum, entry) => sum + entry.kcal, 0);
        toast(`${candidate.name} added · ${fmtKcal(kcal)} kcal`, {
          label: 'Undo',
          run: () => {
            removeEntries(entries.map((entry) => entry.id));
            toast('Removed');
          },
        });
        return;
      }
      if (!candidate.food) return;
      const entry = addEntryFromFood(candidate.food, candidate.servingGrams, date, usualMeal);
      toast(`${candidate.name} added · ${fmtKcal(entry.kcal)} kcal`, {
        label: 'Undo',
        run: () => {
          removeEntry(entry.id);
          toast('Removed');
        },
      });
    });
  });

  host.querySelectorAll<HTMLButtonElement>('[data-water]').forEach((button) => {
    button.addEventListener('click', () => {
      addWater(date, Number(button.dataset.water));
    });
  });

  host.querySelectorAll<HTMLButtonElement>('[data-start-fast]').forEach((button) => {
    button.addEventListener('click', () => {
      const started = startFast(Number(button.dataset.startFast));
      toast(`${started.goalHours}h fast started`);
    });
  });
  query('[data-end-fast]')?.addEventListener('click', () => {
    const running = activeFast();
    if (!running) return;
    endFast();
    toast(`Fast ended · ${clockDuration((running.end ?? Date.now()) - running.start)}`);
  });

  host.querySelectorAll<HTMLButtonElement>('[data-repeat-meal]').forEach((button) => {
    button.addEventListener('click', () => {
      const meal = button.dataset.repeatMeal as (typeof MEALS)[number];
      openRepeatSheet({
        mode: 'meal',
        targetDate: date,
        sourceDate: previousDate,
        sourceMeal: meal,
        targetMeal: meal,
      });
    });
  });
  query('[data-repeat-menu]')?.addEventListener('click', () => {
    // Start from the nearest day that actually has food. If that is the day
    // already on screen, suggest the next meal rather than a no-op self-copy.
    const sourceDate =
      [...new Set(state.entries.filter((entry) => entry.date <= date).map((entry) => entry.date))]
        .sort()
        .pop() ?? previousDate;
    const sourceMeal =
      MEALS.find((meal) => entriesForMeal(sourceDate, meal).length > 0) ?? 'breakfast';
    const targetMeal =
      sourceDate === date
        ? MEALS[(MEALS.indexOf(sourceMeal) + 1) % MEALS.length]
        : sourceMeal;
    openRepeatSheet({
      mode: 'meal',
      targetDate: date,
      sourceDate,
      sourceMeal,
      targetMeal,
    });
  });
  host.querySelectorAll<HTMLButtonElement>('[data-copy-day]').forEach((button) => {
    button.addEventListener('click', () => {
      openRepeatSheet({ mode: 'day', targetDate: date, sourceDate: copySourceDate });
    });
  });

  query('[data-prev]')?.addEventListener('click', () => go(addDays(date, -1)));
  query('[data-next]')?.addEventListener('click', () => {
    if (date < today) go(addDays(date, 1));
  });
  query<HTMLInputElement>('.datebar__input')?.addEventListener('change', (event) => {
    const value = (event.target as HTMLInputElement).value;
    if (!value) return;
    go(value > today ? today : value);
  });

  host.querySelectorAll<HTMLButtonElement>('[data-add]').forEach((button) => {
    button.addEventListener('click', () => {
      openFoodSheet({ date, meal: button.dataset.add as (typeof MEALS)[number] });
    });
  });

  query('[data-log]')?.addEventListener('click', () => {
    openFoodSheet({ date, meal: 'breakfast' });
  });

  query('[data-plates]')?.addEventListener('click', () => {
    openPlateSheet({ date, meal: mealForNow() });
  });

  query('[data-scan]')?.addEventListener('click', () => {
    const meal = mealForNow();
    openScanSheet({
      onFood: (foodId, code) => openFoodSheet({ date, meal, foodId, barcode: code }),
    });
  });

  query('[data-sample]')?.addEventListener('click', async () => {
    if (hasDayData) {
      const ok = await confirmSheet({
        title: 'Replace this day with a sample?',
        body: 'Food, cardio, strength, water, weigh-ins, measurements, vitals and the note already logged on this day will be replaced. Your profile and targets stay.',
        confirm: 'Replace this day',
      });
      if (!ok) return;
    }
    loadSampleDay(date);
    toast('Sample day loaded — clear it in Settings → Data.');
  });

  host.querySelectorAll<HTMLButtonElement>('[data-edit]').forEach((button) => {
    button.addEventListener('click', () => {
      const entry = getState().entries.find((item) => item.id === button.dataset.edit);
      if (entry) openFoodSheet({ date, meal: entry.meal, entry });
    });
  });

  host.querySelectorAll<HTMLButtonElement>('[data-dup]').forEach((button) => {
    button.addEventListener('click', () => {
      const copy = duplicateEntry(button.dataset.dup ?? '');
      if (!copy) return;
      toast(`${copy.name} duplicated`, {
        label: 'Undo',
        run: () => {
          removeEntries([copy.id]);
          toast('Duplicate removed');
        },
      });
    });
  });

  host.querySelectorAll<HTMLButtonElement>('[data-del]').forEach((button) => {
    button.addEventListener('click', () => {
      const id = button.dataset.del ?? '';
      const entry = getState().entries.find((item) => item.id === id);
      if (!entry) return;
      removeEntry(id);
      toast(`${entry.name} removed`, {
        label: 'Undo',
        run: () => {
          restoreEntry(entry);
          toast('Restored');
        },
      });
    });
  });

  query('[data-add-workout]')?.addEventListener('click', () => openActivitySheet({ date }));
  query('[data-go-train]')?.addEventListener('click', () => {
    preloadRoute('train');
    location.hash = '#train';
  });

  host.querySelectorAll<HTMLButtonElement>('[data-del-workout]').forEach((button) => {
    button.addEventListener('click', () => {
      const id = button.dataset.delWorkout ?? '';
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

  query('[data-add-weight]')?.addEventListener('click', () => openWeightSheet({ date }));
  query('[data-note]')?.addEventListener('click', () => openNoteSheet({ date }));

  host.querySelectorAll<HTMLButtonElement>('[data-usual]').forEach((button) => {
    button.addEventListener('click', () => {
      const item = usual.find((row) => row.food.id === button.dataset.usual);
      if (!item) return;
      const entry = addEntryFromFood(item.food, item.grams, date, usualMeal);
      toast(`${item.food.name} added`, {
        label: 'Undo',
        run: () => {
          removeEntry(entry.id);
          toast('Removed');
        },
      });
    });
  });

  const saveBackup = async (): Promise<void> => {
    try {
      const result = await shareBackup();
      if (result === 'shared') toast('Backup shared');
      else if (result === 'downloaded') toast('Backup saved');
    } catch {
      toast('Could not save the backup');
    }
  };
  query('[data-backup]')?.addEventListener('click', () => {
    void saveBackup();
  });
  query('[data-auto-backup-export]')?.addEventListener('click', () => {
    void saveBackup();
  });
  query('[data-nudge-close]')?.addEventListener('click', () => {
    try {
      localStorage.setItem(BACKUP_DISMISS_KEY, String(state.lastExportAt));
    } catch {
      /* the reminder can return next render; nothing is lost */
    }
    query('[data-nudge]')?.remove();
  });

  clearInterval(fastTicker);
  fastTicker = 0;
  const fastTime = query<HTMLElement>('[data-fast-time]');
  if (fast && fastTime) {
    const started = fast.start;
    const goalMs = fast.goalHours * 3_600_000;
    const bar = query<HTMLElement>('[data-fast-bar]');
    const paint = () => {
      const elapsed = Date.now() - started;
      fastTime.textContent = clockDuration(elapsed);
      if (bar) bar.style.width = `${Math.min(100, (elapsed / goalMs) * 100)}%`;
    };
    paint();
    fastTicker = window.setInterval(() => {
      if (!host.contains(fastTime)) {
        clearInterval(fastTicker);
        return;
      }
      paint();
    }, 30_000);
  }
}
