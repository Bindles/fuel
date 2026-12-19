import { energyChart, releaseChart, weightChart } from '../ui/charts';
import { bodyChange, goalProgress, type BodyChange } from '../lib/body-progress';
import { addDays, dayLabel, daysBetween, longDate, monthDay, todayKey } from '../lib/date';
import { goalProjection, weightTrend } from '../lib/trend';
import { buildInsights } from '../lib/insights';
import { escapeHtml, kcal as fmtKcal, grams as fmtG, kg as fmtKg, kgToLb, pct } from '../lib/format';
import { estimatedMaintenance, withinCalorieTarget } from '../lib/nutrition';
import { suggestAdaptiveTarget } from '../lib/adaptive-target';
import { volumeBand, weeklySets } from '../lib/volume';
import {
  formatCheckInDelta,
  routineCheckIns,
  type CheckInExerciseResult,
  type RoutineCheckIn,
} from '../lib/checkin';
import {
  clearCoachReview,
  coachWeeklyReview,
  fastsSorted,
  getState,
  latestMeasurement,
  microsFor,
  weeklyBudget,
  latestVitals,
  measurementsSorted,
  recordCoachReview,
  series,
  setManualTargets,
  strengthSorted,
  strengthTemplates,
  targets,
  vitalsSorted,
  waterFor,
  weightsSorted,
  type MeasurementKey,
} from '../lib/store';
import { WEEKLY_CHANGE_TITLE } from '../lib/coach/weeklyReview';
import { icon, toast } from '../ui/dom';
import { openMeasurementSheet } from '../ui/sheets/measurement';
import { openVitalsSheet } from '../ui/sheets/vitals';
import { openWeightSheet } from '../ui/sheets/weight';
import { openNutrientSheet } from '../ui/sheets/nutrients';
import { openStreakSheet } from '../ui/sheets/streaks';
import { openPhotosSheet } from '../ui/sheets/photos';
import { streakSummary } from '../lib/streaks';

let checkInRoutineId: string | null = null;

function checkInRow(entry: CheckInExerciseResult, imperial: boolean): string {
  const latest = entry.latest;
  if (!latest) {
    return `<li class="checkin">
      <div class="checkin__main">
        <span class="checkin__name">${escapeHtml(entry.name)}</span>
        <span class="checkin__sub">not logged yet</span>
      </div>
      <div class="checkin__value"><b>—</b></div>
    </li>`;
  }
  const delta = formatCheckInDelta(entry, imperial);
  return `<li class="checkin">
    <div class="checkin__main">
      <span class="checkin__name">${escapeHtml(entry.name)}</span>
      <span class="checkin__sub">${escapeHtml(dayLabel(latest.date))} · set ${latest.setNumber} of ${latest.setCount}</span>
    </div>
    <div class="checkin__value">
      <b>${fmtKg(imperial ? kgToLb(latest.set.kg) : latest.set.kg)} <i>${imperial ? 'lb' : 'kg'}</i> × ${latest.set.reps}</b>
      <span class="checkin__delta${delta.tone ? ` ${delta.tone}` : ''}">${escapeHtml(delta.text)}</span>
    </div>
  </li>`;
}

function checkInBody(checkIn: RoutineCheckIn, imperial: boolean): string {
  return `<div class="checkin-routine">
    <div class="session__top">
      <span class="session__name">${escapeHtml(checkIn.name)}</span>
      <span class="session__date">${checkIn.latestDate ? escapeHtml(dayLabel(checkIn.latestDate)) : 'no sessions yet'}</span>
    </div>
    <ul class="checkin-list">${checkIn.exercises.map((entry) => checkInRow(entry, imperial)).join('')}</ul>
    ${
      checkIn.latestDate
        ? ''
        : '<p class="fine fine--dim checkin__empty">Start this routine in Train and save a session to fill in the first check-in.</p>'
    }
  </div>`;
}

const MEASURE_FIELDS = [
  { key: 'waist', label: 'Waist' },
  { key: 'hips', label: 'Hips' },
  { key: 'chest', label: 'Chest' },
  { key: 'arm', label: 'Arm' },
  { key: 'thigh', label: 'Thigh' },
] as const;

/** Which measurement the trend chart shows; kept across repaints. */
let measureMetric: MeasurementKey = 'waist';
const MEASURE_WINDOW = 90;

export function renderProgress(host: HTMLElement, days: 7 | 30, setDays: (days: 7 | 30) => void): void {
  const target = targets();
  const today = todayKey();
  // The review covers the last completed Monday–Sunday week and is offered
  // once per calendar week. A dismissal keeps a compact line with a way back,
  // so a misclick is recoverable after the Undo toast has gone.
  const coachReview = coachWeeklyReview();
  const reviewDecision = coachReview?.decision ?? null;
  const staleReview = coachReview?.stale ?? null;
  const reviewCard = coachReview
    ? `<section class="card coach-review" aria-label="Weekly coach review">
         <div class="card__head">
           <h2 class="card__title">${icon('check', 16)} One change this week</h2>
           <span class="card__meta">${escapeHtml(monthDay(coachReview.review.week))}–${escapeHtml(monthDay(coachReview.review.weekEnd))}</span>
         </div>
         ${
           staleReview
             ? `<p class="fine fine--warn">The review changed since you chose “${escapeHtml(WEEKLY_CHANGE_TITLE[staleReview.code])}”. This is the updated suggestion.</p>`
             : ''
         }
         ${
           reviewDecision?.decision === 'accepted'
             ? `<p class="coach-review__done">${icon('check', 14)} Chosen: <b>${escapeHtml(WEEKLY_CHANGE_TITLE[reviewDecision.code])}</b></p>
                <p class="coach-review__detail">${escapeHtml(coachReview.review.change.detail)}</p>
                <p class="coach-review__detail">Keep it for the week, then review again. Nothing was changed for you.</p>
                <button class="linkbtn coach-review__reset" type="button" data-review-reset>Change my mind</button>`
             : reviewDecision?.decision === 'dismissed'
               ? `<p class="coach-review__done">Set aside: <b>${escapeHtml(WEEKLY_CHANGE_TITLE[reviewDecision.code])}</b></p>
                  <button class="linkbtn coach-review__reset" type="button" data-review-reset>Change my mind</button>`
               : `<p class="coach-review__title">${escapeHtml(coachReview.review.change.title)}</p>
                  <p class="coach-review__detail">${escapeHtml(coachReview.review.change.detail)}</p>
                  <p class="coach-review__evidence">${escapeHtml(coachReview.review.change.evidence)}</p>
                  <div class="row row--wrap">
                    <button class="btn btn--primary btn--sm" type="button" data-review-accept>Choose this change</button>
                    <button class="btn btn--ghost btn--sm" type="button" data-review-dismiss>Not this week</button>
                  </div>`
         }
         <p class="fine fine--dim">One suggestion a week from last week’s log, compared with your current targets. Not medical advice. The coach never changes your target; it only moves when you edit your profile, log a weight, or set it yourself.</p>
       </section>`
    : '';
  const data = series(todayKey(), days);
  const logged = data.filter((day) => day.logged);
  const insights = buildInsights({
    today: todayKey(),
    entries: getState().entries,
    weights: weightsSorted(),
    workouts: getState().workouts,
    strength: getState().strength,
    vitals: getState().vitals,
    target,
    units: getState().settings.profile.units,
  });

  // One pass over the range; averages use logged days only.
  let kcalSum = 0;
  let pSum = 0;
  let cSum = 0;
  let fSum = 0;
  let fiberSum = 0;
  let onTarget = 0;
  for (const day of logged) {
    kcalSum += day.totals.kcal;
    pSum += day.totals.p;
    cSum += day.totals.c;
    fSum += day.totals.f;
    fiberSum += day.totals.fiber;
    if (withinCalorieTarget(day.totals.kcal, target.kcal)) onTarget++;
  }
  const denominator = Math.max(1, logged.length);
  const avgKcal = logged.length ? kcalSum / logged.length : 0;
  const avgProtein = pSum / denominator;
  const avgCarbs = cSum / denominator;
  const avgFat = fSum / denominator;
  const netCarbs = getState().settings.habits.netCarbs;
  const avgCarbValue = netCarbs ? Math.max(0, avgCarbs - fiberSum / denominator) : avgCarbs;
  const carbTarget = netCarbs ? Math.max(0, target.carbs - target.fiber) : target.carbs;

  const imperial = getState().settings.profile.units === 'imperial';
  // Weight keeps a 30-day window regardless of the energy range; the card is
  // labelled so the two time scales are not confused.
  const trend = weightTrend(weightsSorted(), 30, todayKey());
  const hasWeights = weightsSorted().length > 0;
  const weightLogs = trend.points;
  const first = trend.first;
  const last = trend.last;
  const span = Math.max(1, trend.spanDays);
  const change = trend.change;
  const perWeek = trend.perWeek;
  const profile = getState().settings.profile;
  const goalKg = profile.goalWeightKg;
  // Project from the last weigh-in, not today: an old reading must not add
  // days that the trend has not actually covered.
  const projection =
    goalKg !== undefined
      ? goalProjection(last?.kg ?? profile.weightKg, goalKg, perWeek, last?.date ?? todayKey())
      : null;
  /** One honest sentence: a date only when the observed rate supports one. */
  const goalMarkup = (): string => {
    if (goalKg === undefined) {
      return profile.goal === 'maintain'
        ? ''
        : '<p class="goal-line goal-line--dim">Add a goal weight in Settings to see a projected date.</p>';
    }
    const target = imperial ? `${kgToLb(goalKg).toFixed(1)} lb` : `${fmtKg(goalKg)} kg`;
    const rate = perWeek === null ? null : imperial ? kgToLb(perWeek) : perWeek;
    if (!projection || rate === null) {
      const reason =
        perWeek === null
          ? 'log two weigh-ins to project a date'
          : Math.abs(perWeek) < 0.02
            ? 'your trend is flat right now'
            : 'your trend is moving away from it';
      return `<p class="goal-line">Goal ${target} · ${reason}.</p>`;
    }
    if (projection.date < todayKey()) {
      return `<p class="goal-line">Goal ${target} · log a fresh weigh-in to project a date.</p>`;
    }
    const rateText = `${Math.abs(rate).toFixed(2)} ${imperial ? 'lb' : 'kg'} / week`;
    return `<p class="goal-line">Goal ${target} · at ${rateText} you get there around ${longDate(projection.date)}.</p>`;
  };
  const weightPoints = weightLogs.map((log) => ({
    x: first ? daysBetween(first.date, log.date) / span : 0.5,
    y: imperial ? kgToLb(log.kg) : log.kg,
  }));
  // Progress is measured from the earliest weigh-in on record to the latest at or
  // before today, not from the 30-day trend window.
  const weightsSoFar = weightsSorted().filter((log) => log.date <= today);
  const earliestWeight = weightsSoFar[0];
  const latestWeight = weightsSoFar[weightsSoFar.length - 1];

  const heat = series(todayKey(), 70);
  const activeDays = heat.filter((day) => day.logged).length;
  const streaks = streakSummary(getState().entries, {
    today: todayKey(),
    targetKcal: target.kcal,
    windowDays: 70,
  });
  const streakDays = streaks.current;
  const week = series(todayKey(), 7);
  const weekLogged = week.filter((day) => day.logged);
  const weekOnTarget = weekLogged.filter((day) =>
    withinCalorieTarget(day.totals.kcal, target.kcal)
  ).length;
  const weekStart = addDays(todayKey(), -6);
  const weekStrength = strengthSorted().filter((session) => session.date >= weekStart);
  const weekCardio = getState().workouts.filter((workout) => workout.date >= weekStart);
  const weekTraining = weekStrength.length + weekCardio.length;
  const waterAvg = week.reduce((sum, day) => sum + waterFor(day.date), 0) / 7;
  const waterTarget = getState().settings.habits.waterMl;
  const weekFasts = fastsSorted().filter((fast) => fast.end && fast.end >= Date.now() - 7 * 86_400_000);
  const fastHours = weekFasts.reduce((sum, fast) => sum + (fast.end! - fast.start) / 3_600_000, 0);
  const weekly = getState().settings.habits.budgetMode === 'weekly' ? weeklyBudget() : null;
  const weekReportLogged = weekLogged.length ? weekLogged : [];
  const reportKcal = weekReportLogged.length
    ? weekReportLogged.reduce((sum, day) => sum + day.totals.kcal, 0) / weekReportLogged.length
    : 0;
  const reportProtein = weekReportLogged.length
    ? weekReportLogged.reduce((sum, day) => sum + day.totals.p, 0) / weekReportLogged.length
    : 0;
  const weekWeights = weightsSorted().filter((log) => log.date >= weekStart && log.date <= todayKey());
  const weekWeightChange =
    weekWeights.length >= 2 ? weekWeights[weekWeights.length - 1].kg - weekWeights[0].kg : null;
  const weekNoteRows = getState()
    .notes.filter((note) => note.date >= weekStart && note.date <= todayKey())
    .sort((a, b) => a.date.localeCompare(b.date));
  const weekMinutes =
    weekStrength.reduce((sum, session) => sum + session.minutes, 0) +
    weekCardio.reduce((sum, workout) => sum + workout.minutes, 0);
  // Volume is always the last seven days, independent of the 7/30 toggle, so
  // "this week" means the same thing on every range.
  const muscleVolume = weeklySets(getState().strength, 7, todayKey());
  const bandLabel = (sets: number): string => {
    const band = volumeBand(sets);
    return band === 'low' ? 'below 10' : band === 'high' ? 'above 20' : '10–20';
  };
  const trainedGroups = muscleVolume.groups.filter((row) => row.sets > 0);
  const untrainedGroups = muscleVolume.groups.filter((row) => row.sets === 0).map((row) => row.group);
  const routines = strengthTemplates().filter((routine) => routine.exercises.length > 0);
  const selectedRoutine =
    routines.find((routine) => routine.id === checkInRoutineId) ?? routines[0] ?? null;
  checkInRoutineId = selectedRoutine?.id ?? null;
  const selectedCheckIn = selectedRoutine
    ? routineCheckIns([selectedRoutine], strengthSorted())[0] ?? null
    : null;
  const checkInCard = `<section class="card" aria-label="Routine check-in">
      <div class="card__head">
        <h2 class="card__title">${icon('dumbbell', 16)} Routine check-in</h2>
        <span class="card__meta">latest set</span>
      </div>
      ${
        routines.length
          ? `${
              routines.length > 1
                ? `<div class="chips chips--wrap checkin-chips" role="group" aria-label="Choose a routine">${routines
                    .map(
                      (routine) => `<button class="chip ${routine.id === selectedRoutine?.id ? 'is-on' : ''}" type="button" data-checkin-routine="${escapeHtml(routine.id)}" aria-pressed="${routine.id === selectedRoutine?.id}">${escapeHtml(routine.name)}</button>`
                    )
                    .join('')}</div>`
                : ''
            }
            <div id="routine-checkin" aria-live="polite">${selectedCheckIn ? checkInBody(selectedCheckIn, imperial) : ''}</div>
            <p class="fine fine--dim">Latest set is the final set saved for that exercise. The change compares it with the previous session that included the exercise.</p>`
          : `<div class="empty empty--tight">
               <p class="empty__title">No saved routines</p>
               <p class="empty__body">Save a workout as a routine in Train. This card then shows each exercise's latest set and the change since the session before.</p>
             </div>`
      }
    </section>`;
  const muscleVolumeCard = `<section class="card" aria-label="Weekly sets by muscle">
      <div class="card__head">
        <h2 class="card__title">${icon('dumbbell', 16)} Weekly sets by muscle</h2>
        <span class="card__meta">last 7 days</span>
      </div>
      ${
        muscleVolume.totalSets
          ? `<ul class="items">${trainedGroups
              .map(
                (row) => `<li class="item">
                  <div class="item__main item__main--static">
                    <span class="item__name">${row.group}</span>
                    <span class="item__sub">${bandLabel(row.sets)} · ${fmtKcal(row.tonnageKg)} kg tonnage</span>
                  </div>
                  <span class="item__kcal">${row.sets}</span>
                </li>`
              )
              .join('')}</ul>
             ${untrainedGroups.length ? `<p class="fine fine--dim">No sets: ${untrainedGroups.join(', ')}.</p>` : ''}
             <p class="fine fine--dim">${muscleVolume.totalSets} sets in the last 7 days. Each set counts once for the exercise's primary muscle, so secondary work is not counted. 10–20 sets per muscle per week is a common hypertrophy range; this is information, not a prescription.</p>`
          : `<div class="empty empty--tight"><p class="empty__body">Log a strength session to see weekly sets by muscle.</p></div>`
      }
    </section>`;
  let microSugar = 0;
  let microSatFat = 0;
  let microSodium = 0;
  let microKnown = 0;
  let microTotal = 0;
  let microSugarDays = 0;
  let microSatFatDays = 0;
  let microSodiumDays = 0;
  for (const day of data) {
    const dayMicros = microsFor(day.date);
    microSugar += dayMicros.sugar;
    microSatFat += dayMicros.satFat;
    microSodium += dayMicros.sodium;
    microKnown += dayMicros.known;
    microTotal += dayMicros.total;
    microSugarDays += dayMicros.sugarDays;
    microSatFatDays += dayMicros.satFatDays;
    microSodiumDays += dayMicros.sodiumDays;
  }
  const microAverage = (total: number, days: number, digits: number): string =>
    days ? (total / days).toFixed(digits) : '—';
  const microDays = (days: number): string =>
    days ? `average · ${days} ${days === 1 ? 'day' : 'days'} with data` : 'no days with data';
  const maintenance = estimatedMaintenance(getState().entries, getState().weights, todayKey(), 28);
  const adaptive = suggestAdaptiveTarget(profile, target, maintenance);
  const latestM = latestMeasurement();
  const measurementHistory = measurementsSorted();
  const recentMeasurements = measurementHistory.slice(-5).reverse();
  const length = (cm: number): string => (imperial ? `${(cm / 2.54).toFixed(1)} in` : `${cm.toFixed(1)} cm`);
  const latestV = latestVitals();
  const vitalHistory = vitalsSorted();
  const recentVitals = vitalHistory.slice(-5).reverse();
  const bodySource = {
    weights: weightsSorted(),
    vitals: vitalHistory,
    measurements: measurementHistory,
  };
  const bodyChangeText = (data: BodyChange, format: (value: number) => string): string => {
    if (data.latest === null) return 'no readings yet';
    if (data.readings === 0) return `no reading in ${data.windowDays} days`;
    if (data.readings === 1 || data.change === null) return `one reading in ${data.windowDays} days`;
    if (Math.abs(data.change) < 0.05) return `no change in ${data.windowDays} days`;
    return `${data.change > 0 ? '+' : '−'}${format(Math.abs(data.change))} in ${data.windowDays} days`;
  };
  const bodyFatChange = bodyChange('bodyFat', bodySource, today, 30);
  const vitalCells: Array<{ label: string; value: string; small?: string }> = [];
  // Like the measurement tiles, the body-fat tile reads the latest log that
  // carried body fat, not simply the newest vitals check-in.
  if (bodyFatChange.latest !== null) {
    vitalCells.push({
      label: 'Body fat',
      value: `${bodyFatChange.latest.toFixed(1)}%`,
      small: bodyChangeText(bodyFatChange, (value) => `${value.toFixed(1)}%`),
    });
  }
  if (latestV?.restingHr !== undefined) {
    vitalCells.push({ label: 'Resting HR', value: `${latestV.restingHr} bpm` });
  }
  if (latestV?.systolic !== undefined && latestV.diastolic !== undefined) {
    vitalCells.push({ label: 'Blood pressure', value: `${latestV.systolic}/${latestV.diastolic}` });
  }
  if (latestV?.sleepHours !== undefined) {
    vitalCells.push({ label: 'Sleep', value: `${latestV.sleepHours.toFixed(1)} h` });
  }
  if (latestV?.glucose !== undefined) {
    vitalCells.push({ label: 'Glucose', value: `${latestV.glucose} mg/dL` });
  }
  if (latestV?.ketones !== undefined) {
    vitalCells.push({ label: 'Ketones', value: `${latestV.ketones.toFixed(1)} mmol/L` });
  }
  const vitalSummary = (log: (typeof vitalHistory)[number]): string =>
    [
      log.bodyFat !== undefined ? `Body fat ${log.bodyFat.toFixed(1)}%` : '',
      log.restingHr !== undefined ? `RHR ${log.restingHr} bpm` : '',
      log.systolic !== undefined && log.diastolic !== undefined
        ? `BP ${log.systolic}/${log.diastolic}`
        : '',
      log.sleepHours !== undefined ? `Sleep ${log.sleepHours.toFixed(1)} h` : '',
      log.glucose !== undefined ? `Glucose ${log.glucose} mg/dL` : '',
      log.ketones !== undefined ? `Ketones ${log.ketones.toFixed(1)} mmol/L` : '',
    ]
      .filter(Boolean)
      .join(' · ');

  /** Progress from the earliest weigh-in to the goal; nothing when no goal is set. */
  const goalProgressMarkup = (): string => {
    if (goalKg === undefined) return '';
    const goalText = imperial ? `${kgToLb(goalKg).toFixed(1)} lb` : `${fmtKg(goalKg)} kg`;
    const unit = imperial ? 'lb' : 'kg';
    if (!latestWeight || !earliestWeight) {
      return `<p class="goal-progress" data-goal-progress>No weigh-ins yet · progress toward ${goalText} starts with your first weigh-in.</p>`;
    }
    const progress = goalProgress(earliestWeight.kg, latestWeight.kg, goalKg);
    if (!progress) return '';
    if (progress.reached) {
      const gap = Math.abs(latestWeight.kg - goalKg);
      if (gap < 0.05) {
        return `<p class="goal-progress is-done" data-goal-progress>${icon('check', 14)} Goal reached · ${goalText}.</p>`;
      }
      const gapText = `${(imperial ? kgToLb(gap) : gap).toFixed(1)} ${unit}`;
      return `<p class="goal-progress is-done" data-goal-progress>${icon('check', 14)} Goal passed · ${gapText} ${progress.direction === 'lose' ? 'below' : 'above'} your ${goalText} goal.</p>`;
    }
    const remaining = imperial ? kgToLb(progress.remainingKg) : progress.remainingKg;
    return `<p class="goal-progress" data-goal-progress>${progress.percent}% of the way to ${goalText} · ${remaining.toFixed(1)} ${unit} to go.</p>`;
  };

  const availableMetrics = MEASURE_FIELDS.filter((field) =>
    measurementHistory.some((log) => log[field.key] !== undefined)
  );
  const activeMetric: MeasurementKey | null = availableMetrics.some((field) => field.key === measureMetric)
    ? measureMetric
    : availableMetrics[0]?.key ?? null;
  if (activeMetric) measureMetric = activeMetric;
  const measureChanges = MEASURE_FIELDS.map((field) => ({
    field,
    data: bodyChange(field.key, bodySource, today, 30),
  }));
  const measureRows = (metric: MeasurementKey): Array<{ date: string; value: number }> =>
    measurementHistory
      .filter(
        (log) =>
          log[metric] !== undefined &&
          log.date >= addDays(today, -(MEASURE_WINDOW - 1)) &&
          log.date <= today
      )
      .map((log) => ({ date: log.date, value: log[metric]! }));
  const measurePoints = (metric: MeasurementKey): Array<{ x: number; y: number }> => {
    const rows = measureRows(metric);
    if (!rows.length) return [];
    const firstDate = rows[0].date;
    const lastDate = rows[rows.length - 1].date;
    const range = Math.max(1, daysBetween(firstDate, lastDate));
    const display = (cm: number): number => (imperial ? cm / 2.54 : cm);
    return rows.map((row) => ({
      x: rows.length === 1 ? 0.5 : daysBetween(firstDate, row.date) / range,
      y: display(row.value),
    }));
  };
  const measureChartMarkup = (metric: MeasurementKey): string => {
    const field = MEASURE_FIELDS.find((item) => item.key === metric) ?? MEASURE_FIELDS[0];
    const rows = measureRows(metric);
    if (!rows.length) {
      return `<p class="fine fine--dim">No ${field.label.toLowerCase()} readings in the last ${MEASURE_WINDOW} days.</p>`;
    }
    const firstRow = rows[0];
    const lastRow = rows[rows.length - 1];
    const delta = rows.length >= 2 ? lastRow.value - firstRow.value : null;
    const latestText = length(lastRow.value);
    const changeLine =
      delta === null
        ? `${field.label}: one reading in the last ${MEASURE_WINDOW} days (${latestText}).`
        : Math.abs(delta) < 0.05
          ? `${field.label} · no change over ${MEASURE_WINDOW} days · ${latestText}.`
          : `${field.label} · ${delta > 0 ? '+' : '−'}${length(Math.abs(delta))} over ${MEASURE_WINDOW} days · now ${latestText}.`;
    const axis =
      firstRow.date === lastRow.date
        ? `<span>${escapeHtml(monthDay(firstRow.date))}</span>`
        : `<span>${escapeHtml(monthDay(firstRow.date))}</span><span>${escapeHtml(monthDay(lastRow.date))}</span>`;
    return `<div class="chart chart--measure"><canvas id="measure-chart" role="img" aria-label="${escapeHtml(field.label)} over the last ${MEASURE_WINDOW} days, from ${escapeHtml(monthDay(firstRow.date))} to ${escapeHtml(monthDay(lastRow.date))}."></canvas></div>
      <div class="chart__axis">${axis}</div>
      <p class="fine measure-change" data-measure-change>${escapeHtml(changeLine)}</p>`;
  };
  const measureCardBody = availableMetrics.length
    ? `<div class="measure-grid">${measureChanges
        .filter((row) => row.data.latest !== null)
        .map(
          ({ field, data }) =>
            `<div class="measure"><span>${field.label}</span><b>${length(data.latest!)}</b><small>${escapeHtml(bodyChangeText(data, length))}</small></div>`
        )
        .join('')}</div>
       <div class="chips chips--wrap measure-chips" role="group" aria-label="Choose a measurement to chart">${availableMetrics
         .map(
           (field) =>
             `<button class="chip ${field.key === activeMetric ? 'is-on' : ''}" type="button" data-measure-pick="${field.key}" aria-pressed="${field.key === activeMetric}">${field.label}</button>`
         )
         .join('')}</div>
       <div id="measure-chart-box" data-measure-metric="${activeMetric ?? ''}">${activeMetric ? measureChartMarkup(activeMetric) : ''}</div>
       <button class="btn btn--ghost btn--block" type="button" data-log-measure>${icon('plus', 16)} Log measurements</button>
       ${measurementHistory.length > 1
         ? `<details class="measure-history">
              <summary>History · ${measurementHistory.length} check-ins</summary>
              <ul>${recentMeasurements
                .map(
                  (log) => `<li>
                    <span>${escapeHtml(monthDay(log.date))}</span>
                    <span>${MEASURE_FIELDS.filter((field) => log[field.key] !== undefined)
                      .map((field) => `${field.label} ${length(log[field.key]!)}`)
                      .join(' · ')}</span>
                  </li>`
                )
                .join('')}</ul>
            </details>`
         : ''}`
    : `<div class="empty empty--tight">
         <p class="empty__body">Waist, hips, chest, arms or thighs. Track the trend, not the daily number.</p>
         <button class="btn btn--primary" type="button" data-log-measure>${icon('plus', 16)} Log measurements</button>
       </div>`;

  const weightCard =
    first && last
      ? `<div class="chart chart--weight"><canvas id="weight-chart" role="img" aria-label="${
           first.date === last.date
             ? `Weight on ${monthDay(first.date)}`
             : `Weight trend from ${monthDay(first.date)} to ${monthDay(last.date)}`
         }."></canvas></div>
         <div class="chart__axis"><span>${monthDay(first.date)}</span>${
           first.date === last.date ? '' : `<span>${monthDay(last.date)}</span>`
         }</div>
         <div class="weight-line">
           <span class="weight-line__now">${imperial ? kgToLb(last.kg).toFixed(1) : fmtKg(last.kg)} <i>${imperial ? 'lb' : 'kg'}</i></span>
           <span class="weight-line__change">${
             change === null
               ? 'Log another weigh-in to see a trend'
               : Math.abs(change) < 0.05
                 ? `No change across ${trend.spanDays} ${trend.spanDays === 1 ? 'day' : 'days'}`
                 : `${change > 0 ? '+' : '−'}${Math.abs(imperial ? kgToLb(change) : change).toFixed(1)} ${imperial ? 'lb' : 'kg'} across ${trend.spanDays} ${trend.spanDays === 1 ? 'day' : 'days'}`
           }</span>
         </div>
         ${goalProgressMarkup()}
         ${goalMarkup()}
         <button class="btn btn--ghost btn--block" type="button" data-log-weight>${icon('plus', 16)} Log weight</button>`
      : `<div class="empty empty--tight">
           <p class="empty__title">${hasWeights ? 'No weigh-ins in 30 days' : 'No weigh-ins yet'}</p>
           <p class="empty__body">Your profile weight is ${imperial ? `${kgToLb(getState().settings.profile.weightKg).toFixed(1)} lb` : `${fmtKg(getState().settings.profile.weightKg)} kg`}. Weekly averages beat daily noise; one weigh-in a day is enough.</p>
           ${goalProgressMarkup()}
           ${goalMarkup()}
           <button class="btn btn--primary" type="button" data-log-weight>Log weight</button>
         </div>`;

  host.innerHTML = `
    <header class="head">
      <div class="head__line">
        <h1 class="head__title">Progress</h1>
        <div class="seg" role="group" aria-label="Range">
          <button class="seg__btn ${days === 7 ? 'is-on' : ''}" type="button" data-range="7">7 days</button>
          <button class="seg__btn ${days === 30 ? 'is-on' : ''}" type="button" data-range="30">30 days</button>
        </div>
      </div>
    </header>

    <div class="kpis">
      <div class="kpi"><span class="kpi__k">Avg intake</span><b class="kpi__v">${fmtKcal(avgKcal)}</b><span class="kpi__u">kcal / day</span></div>
      <div class="kpi"><span class="kpi__k">Days logged</span><b class="kpi__v">${logged.length}<i>/${days}</i></b><span class="kpi__u">${onTarget} within 10% of target</span></div>
      <div class="kpi"><span class="kpi__k">Avg protein</span><b class="kpi__v">${fmtG(avgProtein)}</b><span class="kpi__u">of ${target.protein} g target</span></div>
      <div class="kpi"><span class="kpi__k">Streak</span><b class="kpi__v">${streakDays}</b><span class="kpi__u">${streakDays === 1 ? 'day' : 'days'} in a row</span></div>
    </div>

    <section class="card" aria-label="Week in review">
      <div class="card__head">
        <h2 class="card__title">${icon('calendar', 16)} Week in review</h2>
        <span class="card__meta">last 7 days</span>
      </div>
      <div class="review-grid">
        <div class="review"><span>Adherence</span><b>${weekLogged.length ? weekOnTarget : '—'}<i>/${weekLogged.length || 7}</i></b><small>${weekLogged.length ? 'days within 10%' : 'no days logged yet'}</small></div>
        <div class="review"><span>Training</span><b>${weekTraining}</b><small>${weekStrength.length} strength · ${weekCardio.length} cardio</small></div>
        <div class="review"><span>Water</span><b>${(waterAvg / 1000).toFixed(1)}<i> L</i></b><small>daily avg · ${(waterTarget / 1000).toFixed(1)} L target</small></div>
        <div class="review"><span>Fasts</span><b>${weekFasts.length}</b><small>${weekFasts.length ? `${fastHours.toFixed(1)} h completed` : 'none completed'}</small></div>
      </div>
      ${goalMarkup()}
      ${weekly ? `<p class="week-balance ${weekly.balance < 0 ? 'is-over' : ''}">Weekly budget · <b>${weekly.balance < 0 ? `${fmtKcal(-weekly.balance)} over` : `${fmtKcal(weekly.balance)} left`}</b> of ${fmtKcal(weekly.target)} · ${escapeHtml(monthDay(weekly.start))}–${escapeHtml(monthDay(weekly.end))}${getState().settings.habits.exerciseCredit ? ' · includes training' : ''}</p>` : ''}
      <p class="review__estimate">${maintenance ? `Estimated maintenance <b>${fmtKcal(maintenance)} kcal</b> — your target is ${target.kcal > maintenance ? `${fmtKcal(target.kcal - maintenance)} below` : target.kcal < maintenance ? `${fmtKcal(maintenance - target.kcal)} above` : 'right on it'}.` : 'Maintenance estimate appears after 10 logged days and two weigh-ins across 28 days.'}</p>
      ${adaptive
        ? `<div class="notice" data-adaptive-target>
             <p class="notice__title">Suggested target: ${fmtKcal(adaptive.suggested.kcal)} kcal</p>
             <p class="notice__body">Protein ${fmtG(adaptive.suggested.protein)} g · carbs ${fmtG(adaptive.suggested.carbs)} g · fat ${fmtG(adaptive.suggested.fat)} g · fibre ${fmtG(adaptive.suggested.fiber)} g. ${escapeHtml(adaptive.reason)} Nothing changes unless you apply it; applying saves these as manual targets.</p>
             <button class="btn btn--ghost btn--sm" type="button" data-apply-adaptive-target>Use suggested target</button>
           </div>`
        : ''}
    </section>

    ${reviewCard}

    ${checkInCard}

    ${
      insights.length
        ? `<section class="card" aria-label="Insights">
             <div class="card__head">
               <h2 class="card__title">${icon('bolt', 16)} Insights</h2>
               <span class="card__meta">from your log</span>
             </div>
             <ul class="insights">
               ${insights
                 .map(
                   (insight) => `<li class="insight insight--${insight.tone}">
                     <i class="insight__dot" aria-hidden="true"></i>
                     <p>${escapeHtml(insight.text)}</p>
                   </li>`
                 )
                 .join('')}
             </ul>
             <p class="fine fine--dim">Arithmetic over your own data. No model, no upload.</p>
           </section>`
        : ''
    }

    <section class="card" aria-label="Energy">
      <div class="card__head">
        <h2 class="card__title">${icon('chart', 16)} Energy</h2>
        <span class="card__meta">${fmtKcal(target.kcal)} target</span>
      </div>
      <div class="chart chart--energy"><canvas id="energy-chart" role="img" aria-label="Calorie bars for the last ${days} days. Average ${fmtKcal(avgKcal)} kcal against a ${fmtKcal(target.kcal)} kcal target."></canvas></div>
      <div class="chart__axis"><span>${monthDay(data[0].date)}</span><span>Today</span></div>
      <p class="fine fine--dim">Bars are food only. Dashed line is your daily target; days over it by more than 10% are amber.</p>
    </section>

    <section class="card" aria-label="Weight">
      <div class="card__head">
        <h2 class="card__title">${icon('scale', 16)} Weight</h2>
        <span class="card__meta">${
          perWeek === null
            ? '30-day trend'
            : `30d · ${Math.abs(perWeek) < 0.005 ? `0.00 ${imperial ? 'lb' : 'kg'}` : `${perWeek > 0 ? '+' : '−'}${Math.abs(imperial ? kgToLb(perWeek) : perWeek).toFixed(2)} ${imperial ? 'lb' : 'kg'}`} / week`
        }</span>
      </div>
      ${weightCard}
    </section>

    ${muscleVolumeCard}

    <section class="card" aria-label="Body measurements">
      <div class="card__head">
        <h2 class="card__title">${icon('ruler', 16)} Measurements</h2>
        <span class="card__meta">${latestM ? escapeHtml(monthDay(latestM.date)) : 'not logged yet'}</span>
      </div>
      ${measureCardBody}
    </section>

    <section class="card" aria-label="Vitals">
      <div class="card__head">
        <h2 class="card__title">${icon('activity', 16)} Vitals</h2>
        <span class="card__meta">${latestV ? escapeHtml(monthDay(latestV.date)) : 'not logged yet'}</span>
      </div>
      ${latestV
        ? `<div class="measure-grid">${vitalCells
            .map((cell) => `<div class="measure"><span>${cell.label}</span><b>${cell.value}</b><small>${escapeHtml(cell.small ?? monthDay(latestV.date))}</small></div>`)
            .join('')}</div>
           <button class="btn btn--ghost btn--block" type="button" data-log-vitals>${icon('plus', 16)} Log vitals</button>
           ${vitalHistory.length > 1
             ? `<details class="measure-history">
                  <summary>History · ${vitalHistory.length} check-ins</summary>
                  <ul>${recentVitals
                    .map(
                      (log) => `<li><span>${escapeHtml(monthDay(log.date))}</span><span>${escapeHtml(vitalSummary(log))}</span></li>`
                    )
                    .join('')}</ul>
                </details>`
             : ''}`
        : `<div class="empty empty--tight">
             <p class="empty__body">Body fat, resting heart rate, blood pressure, sleep, glucose and ketones. Optional, one check-in a day.</p>
             <button class="btn btn--primary" type="button" data-log-vitals>${icon('plus', 16)} Log first vitals</button>
           </div>`}
    </section>

    <section class="card" aria-label="Macro averages">
      <div class="card__head">
        <h2 class="card__title">Daily averages</h2>
        <span class="card__meta">logged days only</span>
      </div>
      <div class="macros macros--loose">
        <div class="macro macro--p">
          <div class="macro__top"><span>Protein</span><b>${fmtG(avgProtein)}<i>/${target.protein} g</i></b></div>
          <div class="macro__bar"><i style="width:${pct(avgProtein, target.protein)}%"></i></div>
        </div>
        <div class="macro macro--c">
          <div class="macro__top"><span>${netCarbs ? 'Net carbs' : 'Carbs'}</span><b>${fmtG(avgCarbValue)}<i>/${carbTarget} g</i></b></div>
          <div class="macro__bar"><i style="width:${pct(avgCarbValue, carbTarget)}%"></i></div>
        </div>
        <div class="macro macro--f">
          <div class="macro__top"><span>Fat</span><b>${fmtG(avgFat)}<i>/${target.fat} g</i></b></div>
          <div class="macro__bar"><i style="width:${pct(avgFat, target.fat)}%"></i></div>
        </div>
      </div>
    </section>

    <section class="card" aria-label="Nutrients">
      <div class="card__head">
        <h2 class="card__title">${icon('info', 16)} Nutrients</h2>
        <div class="card__actions">
          <button class="btn btn--ghost btn--sm" type="button" data-open-nutrient-trend>Trend</button>
          <button class="btn btn--ghost btn--sm" type="button" data-open-nutrients>Full report</button>
        </div>
      </div>
      ${microKnown
        ? `<div class="micro-grid">
             <div class="micro"><span>Sodium</span><b>${microAverage(microSodium, microSodiumDays, 0)} <i>mg</i></b><small>${microDays(microSodiumDays)}</small></div>
             <div class="micro"><span>Sugars</span><b>${microAverage(microSugar, microSugarDays, 1)} <i>g</i></b><small>${microDays(microSugarDays)}</small></div>
             <div class="micro"><span>Sat fat</span><b>${microAverage(microSatFat, microSatFatDays, 1)} <i>g</i></b><small>${microDays(microSatFatDays)}</small></div>
           </div>
           <p class="fine fine--dim">Tracked on ${microKnown} of ${microTotal} food entries in this range. Each average uses only days carrying that nutrient, so unknown foods are left out rather than counted as zero.</p>`
        : `<p class="fine">No foods in this range carry sodium, sugars or saturated fat values yet. Add them on a custom food from its label, or log a food from the starter table that has them.</p>`}
    </section>

    <section class="card" aria-label="Consistency">
      <div class="card__head">
        <h2 class="card__title">Consistency</h2>
        <span class="card__meta">${activeDays} of 70 days</span>
      </div>
      <div class="heat" role="img" aria-label="${activeDays} logged days in the last 70">
        ${heat
          .map(
            (day) =>
              `<i class="heat__d ${day.logged ? 'is-on' : ''}" title="${escapeHtml(monthDay(day.date))}${day.logged ? ` · ${fmtKcal(day.totals.kcal)} kcal` : ' · not logged'}"></i>`
          )
          .join('')}
      </div>
      <div class="heat__foot"><span>10 weeks ago</span><span>Today</span></div>
    </section>

    <section class="card" aria-label="Logging streak">
      <div class="card__head">
        <h2 class="card__title">Logging streak</h2>
        <span class="card__meta">best ${streaks.best} ${streaks.best === 1 ? 'day' : 'days'}</span>
      </div>
      <p class="fine"><b>${streaks.current} ${streaks.current === 1 ? 'day' : 'days'} in a row.</b> ${streaks.loggedDays} of the last ${streaks.windowDays} days logged. ${streaks.todayLogged ? 'Today is logged.' : 'Today is still open.'}</p>
      <button class="btn btn--ghost btn--block" type="button" data-open-streak>View streak</button>
    </section>

    <section class="card" aria-label="Progress photos">
      <div class="card__head">
        <h2 class="card__title">Progress photos</h2>
        <span class="card__meta">this browser</span>
      </div>
      <p class="fine">Same light, same pose, once a week. Photos stay in this browser and are not in your JSON or automatic backup.</p>
      <button class="btn btn--ghost btn--block" type="button" data-open-photos>Open photos</button>
    </section>

    <section class="card report" aria-label="Printable weekly report">
      <div class="card__head">
        <h2 class="card__title">${icon('note', 16)} Weekly report</h2>
        <button class="btn btn--ghost btn--sm print-hide" type="button" data-print>Print</button>
      </div>
      <div class="report__head">
        <b>Fuel · weekly report</b>
        <span>${escapeHtml(monthDay(weekStart))} – ${escapeHtml(monthDay(todayKey()))}</span>
      </div>
      <dl class="report__stats">
        <div><dt>Days logged</dt><dd>${weekReportLogged.length}/7</dd></div>
        <div><dt>Average intake</dt><dd>${fmtKcal(reportKcal)} kcal</dd></div>
        <div><dt>Average protein</dt><dd>${fmtG(reportProtein)} g</dd></div>
        <div><dt>Within 10% of target</dt><dd>${weekOnTarget}/${weekReportLogged.length || 7}</dd></div>
        <div><dt>Training</dt><dd>${weekTraining} sessions · ${weekMinutes} min</dd></div>
        <div><dt>Weight change</dt><dd>${weekWeightChange === null ? 'not enough weigh-ins' : `${weekWeightChange > 0 ? '+' : '−'}${Math.abs(imperial ? kgToLb(weekWeightChange) : weekWeightChange).toFixed(1)} ${imperial ? 'lb' : 'kg'}`}</dd></div>
      </dl>
      <div class="report__notes">
        <h3>Notes</h3>
        ${weekNoteRows.length
          ? `<ul>${weekNoteRows
              .map((note) => `<li><span>${escapeHtml(monthDay(note.date))}</span><p>${escapeHtml(note.text)}</p></li>`)
              .join('')}</ul>`
          : '<p class="fine fine--dim">No notes this week.</p>'}
      </div>
      <p class="fine fine--dim">Generated on this device from your own log. No account, upload or PDF service.</p>
    </section>

    <p class="fine fine--dim page-note">Averages use logged days only, so a missed day does not flatter the numbers.</p>`;

  host.querySelectorAll<HTMLButtonElement>('[data-range]').forEach((button) => {
    button.addEventListener('click', () => setDays(Number(button.dataset.range) === 7 ? 7 : 30));
  });

  // The decision replaces this card, so focus would otherwise fall to BODY.
  // Wait one task for the repaint, then land on the control that now exists.
  const focusAfterReview = (selector: string): void => {
    window.setTimeout(() => host.querySelector<HTMLElement>(selector)?.focus(), 0);
  };
  host.querySelector('[data-review-accept]')?.addEventListener('click', () => {
    if (!recordCoachReview('accepted')) return;
    focusAfterReview('[data-review-reset]');
    toast('One change chosen for this week', {
      label: 'Undo',
      run: () => clearCoachReview(),
    });
  });
  host.querySelector('[data-review-dismiss]')?.addEventListener('click', () => {
    if (!recordCoachReview('dismissed')) return;
    focusAfterReview('[data-review-reset]');
    toast('No change this week', {
      label: 'Undo',
      run: () => clearCoachReview(),
    });
  });
  host.querySelector('[data-review-reset]')?.addEventListener('click', () => {
    if (!clearCoachReview()) return;
    focusAfterReview('[data-review-accept]');
    toast('Review restored');
  });

  host.querySelector('[data-apply-adaptive-target]')?.addEventListener('click', () => {
    if (!adaptive) return;
    setManualTargets(adaptive.suggested);
    toast(`Target updated to ${fmtKcal(adaptive.suggested.kcal)} kcal`);
    // setManualTargets commits silently, so repaint the current route here.
    setDays(days);
  });
  host.querySelector('[data-log-weight]')?.addEventListener('click', () =>
    openWeightSheet({ date: todayKey() })
  );
  host.querySelectorAll('[data-log-measure]').forEach((button) => {
    button.addEventListener('click', () => openMeasurementSheet({ date: todayKey() }));
  });
  host.querySelectorAll<HTMLButtonElement>('[data-measure-pick]').forEach((button) => {
    button.addEventListener('click', () => {
      const pick = button.dataset.measurePick as MeasurementKey;
      if (!availableMetrics.some((field) => field.key === pick)) return;
      measureMetric = pick;
      host.querySelectorAll<HTMLButtonElement>('[data-measure-pick]').forEach((chip) => {
        const on = chip.dataset.measurePick === pick;
        chip.classList.toggle('is-on', on);
        chip.setAttribute('aria-pressed', String(on));
      });
      const box = host.querySelector<HTMLElement>('#measure-chart-box');
      if (box) {
        releaseChart(box.querySelector<HTMLCanvasElement>('canvas'));
        box.dataset.measureMetric = pick;
        box.innerHTML = measureChartMarkup(pick);
      }
      const canvas = host.querySelector<HTMLCanvasElement>('#measure-chart');
      if (canvas) weightChart(canvas, measurePoints(pick));
    });
  });
  host.querySelectorAll('[data-log-vitals]').forEach((button) => {
    button.addEventListener('click', () => openVitalsSheet({ date: todayKey() }));
  });
  host.querySelector('[data-open-nutrients]')?.addEventListener('click', () => openNutrientSheet());
  host
    .querySelector('[data-open-nutrient-trend]')
    ?.addEventListener('click', () => openNutrientSheet({ view: 'trend' }));
  host.querySelector('[data-open-streak]')?.addEventListener('click', () => openStreakSheet());
  host.querySelector('[data-open-photos]')?.addEventListener('click', () => openPhotosSheet());
  host.querySelector('[data-print]')?.addEventListener('click', () => window.print());

  host.querySelectorAll<HTMLButtonElement>('[data-checkin-routine]').forEach((button) => {
    button.addEventListener('click', () => {
      const nextRoutine = routines.find(
        (routine) => routine.id === button.dataset.checkinRoutine
      );
      if (!nextRoutine) return;
      const next = routineCheckIns([nextRoutine], strengthSorted())[0];
      if (!next) return;
      checkInRoutineId = nextRoutine.id;
      const body = host.querySelector<HTMLElement>('#routine-checkin');
      if (body) body.innerHTML = checkInBody(next, imperial);
      host.querySelectorAll<HTMLButtonElement>('[data-checkin-routine]').forEach((chip) => {
        const on = chip.dataset.checkinRoutine === nextRoutine.id;
        chip.classList.toggle('is-on', on);
        chip.setAttribute('aria-pressed', String(on));
      });
    });
  });

  const energyCanvas = host.querySelector<HTMLCanvasElement>('#energy-chart');
  if (energyCanvas) {
    energyChart(
      energyCanvas,
      data.map((day) => ({ value: day.totals.kcal, logged: day.logged })),
      target.kcal
    );
  }

  const weightCanvas = host.querySelector<HTMLCanvasElement>('#weight-chart');
  if (weightCanvas) {
    weightChart(
      weightCanvas,
      weightPoints,
      goalKg !== undefined
        ? { goal: imperial ? kgToLb(goalKg) : goalKg, unit: imperial ? 'lb' : 'kg' }
        : undefined
    );
  }
  const measureCanvas = host.querySelector<HTMLCanvasElement>('#measure-chart');
  if (measureCanvas && activeMetric) weightChart(measureCanvas, measurePoints(activeMetric));
}
