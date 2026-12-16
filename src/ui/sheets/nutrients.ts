import { FOODS } from '../../data/foods';
import { monthDay, todayKey } from '../../lib/date';
import { escapeHtml } from '../../lib/format';
import {
  buildNutrientReport,
  buildNutrientTrend,
  NUTRIENT_KEYS,
  nutrientMeta,
  type NutrientDensity,
  type NutrientKey,
  type NutrientReport,
  type NutrientRow,
  type NutrientTrend,
  type NutrientTrendDays,
} from '../../lib/nutrients';
import { EXTRA_MICRO_KEYS, normalizeMicroTarget } from '../../lib/nutrition';
import { getState, microTargets, targets } from '../../lib/store';
import { nutrientTrendChart, releaseChart } from '../charts';
import { icon, must, openSheet } from '../dom';
import { openMicroTargetSheet } from './micro-targets';

const nf0 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });
const nf2 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
const nf3 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 3 });

function amountText(value: number): string {
  const size = Math.abs(value);
  if (size >= 100) return nf0.format(value);
  if (size >= 10) return nf1.format(value);
  if (size >= 0.1) return nf2.format(value);
  return nf3.format(value);
}

function percentText(value: number): string {
  return value >= 10 ? `${Math.round(value)}%` : `${Math.round(value * 10) / 10}%`;
}

const MACRO_TARGET_KEYS: ReadonlySet<NutrientKey> = new Set([
  'kcal',
  'protein',
  'carbs',
  'fat',
  'fiber',
]);

const NUTRIENT_GROUPS: ReadonlyArray<{ label: string; keys: readonly NutrientKey[] }> = [
  { label: 'Energy & macros', keys: ['kcal', 'protein', 'carbs', 'fat', 'fiber'] },
  { label: 'Fats & sodium', keys: ['sugar', 'satFat', 'sodium'] },
  { label: 'Vitamins & minerals', keys: [...EXTRA_MICRO_KEYS] },
];

function targetLabel(row: Pick<NutrientRow, 'key' | 'customTarget'>): string {
  if (row.customTarget) return 'custom target';
  return MACRO_TARGET_KEYS.has(row.key) ? 'target' : 'reference';
}

function customMicroCount(): number {
  const saved = microTargets();
  return EXTRA_MICRO_KEYS.filter(
    (key) => normalizeMicroTarget(key, saved[key]) !== undefined
  ).length;
}

function targetEditorMarkup(custom: number): string {
  const total = EXTRA_MICRO_KEYS.length;
  return `<button class="btn btn--ghost btn--block" type="button" data-edit-micro-targets>
    ${icon('sliders', 16)} ${custom ? 'Edit micronutrient targets' : 'Set micronutrient targets'}
  </button>
  <p class="fine fine--dim">${
    custom
      ? `${custom} of ${total} vitamin and mineral targets ${custom === 1 ? 'is' : 'are'} custom; the rest use the reference for your age and sex.`
      : 'Vitamin and mineral targets use the reference for your age and sex until you set a custom value.'
  }</p>`;
}

function rowMarkup(row: NutrientRow, loggedDays: number): string {
  const label = escapeHtml(row.label);
  if (row.value === undefined || row.days === 0) {
    return `<div class="macro">
      <div class="macro__top"><span>${label} <i>· no data</i></span><b><i>—</i></b></div>
      <p class="fine fine--dim">No logged food carried this value${
        row.reference !== undefined
          ? ` · of ${amountText(row.reference)} ${row.unit} ${targetLabel(row)}`
          : ''
      }.</p>
    </div>`;
  }

  const value = `${amountText(row.value)} <i>${row.unit}</i>`;
  const days = `${row.days} of ${loggedDays} ${loggedDays === 1 ? 'day' : 'days'}`;
  if (row.percent === undefined || row.reference === undefined) {
    return `<div class="macro">
      <div class="macro__top"><span>${label} <i>· ${days}</i></span><b>${value}</b></div>
      <p class="fine fine--dim">${row.key === 'sugar' ? 'Total sugars have no daily reference; the 50 g value is for added sugar.' : 'No daily target set.'}</p>
    </div>`;
  }

  const tone =
    row.tone === 'high'
      ? 'macro--f'
      : row.tone === 'low'
        ? 'macro--fiber'
        : row.direction === 'limit'
          ? 'macro--c'
          : 'macro--p';
  const width = Math.min(100, Math.max(0, row.percent));
  return `<div class="macro ${tone}">
    <div class="macro__top">
      <span>${label} <i>· ${days}</i></span>
      <b>${value} <i>· ${percentText(row.percent)}</i></b>
    </div>
    <div class="macro__bar" aria-hidden="true"><i style="width:${width}%"></i></div>
    <p class="fine fine--dim">of ${amountText(row.reference)} ${row.unit} ${targetLabel(row)}${
      row.direction === 'limit' ? ' · upper limit' : ''
    }</p>
  </div>`;
}

function groupMarkup(
  title: string,
  keys: readonly NutrientKey[],
  report: NutrientReport,
  byKey: ReadonlyMap<NutrientKey, NutrientRow>
): string {
  const rows = keys
    .map((key) => byKey.get(key))
    .filter((row): row is NutrientRow => row !== undefined);
  if (!rows.length) return '';
  return `<p class="section-label">${title}</p>
    <div class="macros macros--loose">${rows.map((row) => rowMarkup(row, report.loggedDays)).join('')}</div>`;
}

function sourcesMarkup(report: NutrientReport): string {
  if (!report.topSources.length) {
    return '<p class="fine fine--dim">Not enough values to rank sources yet.</p>';
  }
  return `<div class="results">${report.topSources
    .map(
      (source) => `<div class="stat">
        <span class="stat__k">${escapeHtml(source.label)} · ${escapeHtml(source.name)}</span>
        <span class="stat__v">${amountText(source.amount)} <i>${source.unit}</i></span>
      </div>`
    )
    .join('')}</div>`;
}

function densityMarkup(density: NutrientDensity): string {
  const total = density.nutrientsTotal;
  if (!density.available || density.score === undefined) {
    const detail =
      density.avgKcal === undefined
        ? 'The energy average is zero or missing in this range.'
        : density.loggedDays < density.minLoggedDays
          ? `At least ${density.minLoggedDays} logged days are needed; this range has ${density.loggedDays}.`
          : `At least ${density.minNutrients} of the ${total} vitamins and minerals need a value; this range has ${density.nutrients}.`;
    return `<p class="section-label">Micronutrient density</p>
      <div class="notice">
        <p class="notice__title">Not enough data for a score</p>
        <p class="notice__body">${escapeHtml(detail)} ${density.nutrients} of ${total} vitamins and minerals ${
          density.nutrients === 1 ? 'has' : 'have'
        } a value in a window with ${density.loggedDays} logged ${density.loggedDays === 1 ? 'day' : 'days'}. Missing nutrients are not counted as zero.</p>
      </div>`;
  }
  const width = Math.min(100, Math.max(0, density.score));
  return `<p class="section-label">Micronutrient density</p>
    <div class="macros macros--loose">
      <div class="macro macro--p">
        <div class="macro__top">
          <span>Micronutrient density</span>
          <b>${density.score} <i>/ 100</i></b>
        </div>
        <div class="macro__bar" aria-hidden="true"><i style="width:${width}%"></i></div>
        <p class="fine fine--dim">Based on ${density.nutrients} of ${total} vitamins and minerals in a window with ${density.loggedDays} logged ${
          density.loggedDays === 1 ? 'day' : 'days'
        } · average energy ${amountText(density.avgKcal ?? 0)} kcal/day.</p>
        <p class="fine fine--dim"><b>How this is calculated:</b> for each vitamin and mineral with a value, take its average over the days that carry it, divide by your target (custom where set, otherwise the age/sex reference), scale to 2,000 kcal, cap at 100%, then average. Missing nutrients are left out, never counted as zero. Upper limits (sugars, saturated fat and sodium) are not rewarded. A comparison aid for your own log, not a health verdict.</p>
      </div>
    </div>`;
}

function bodyMarkup(report: NutrientReport): string {
  const customTargets = report.rows.filter((row) => row.customTarget).length;
  if (!report.loggedDays) {
    return `<div class="empty empty--tight">
      <p class="empty__body">No entries in this range. Log food on Today to see energy, macros, vitamins and minerals here.</p>
    </div>
    ${targetEditorMarkup(customTargets)}`;
  }

  const extra = report.entriesWithMicros;
  const covered = FOODS.filter((food) => food.micros && Object.keys(food.micros).length > 0).length;
  const byKey = new Map(report.rows.map((row) => [row.key, row]));
  return `<p class="fine">${report.loggedDays} of ${report.days} days logged · ${extra} ${
    extra === 1 ? 'entry' : 'entries'
  } carried extra micronutrients.</p>
  ${densityMarkup(report.density)}
  ${NUTRIENT_GROUPS.map((group) =>
    groupMarkup(escapeHtml(group.label), group.keys, report, byKey)
  ).join('')}
  ${targetEditorMarkup(customTargets)}
  <p class="section-label">Top sources</p>
  ${sourcesMarkup(report)}
  <p class="fine fine--dim">
    A vitamin or mineral source is ranked by its total share of a target day across every log.
  </p>
  <p class="fine fine--dim">
    Macro targets come from your daily target. Vitamin and mineral targets use your custom value
    where set, otherwise the reference daily value for your age and sex; these are goals, not
    medical advice. Averages use only days that carry a value for that nutrient; a blank row means
    no logged food carried it, not zero. Extra vitamins and minerals are published for ${covered} of
    the ${FOODS.length} built-in foods, and custom foods can add their own label values.
  </p>`;
}

function trendOptionsMarkup(selected: NutrientKey): string {
  return NUTRIENT_GROUPS.map(
    (group) => `<optgroup label="${escapeHtml(group.label)}">${group.keys
      .map((key) => {
        const meta = nutrientMeta(key);
        return `<option value="${key}"${key === selected ? ' selected' : ''}>${escapeHtml(
          meta.label
        )} (${escapeHtml(meta.unit)})</option>`;
      })
      .join('')}</optgroup>`
  ).join('');
}

function trendMarkup(trend: NutrientTrend): string {
  const label = escapeHtml(trend.label);
  const unit = escapeHtml(trend.unit);
  const hasTarget = trend.reference !== undefined;
  const targetName = !hasTarget
    ? 'target'
    : trend.direction === 'limit'
      ? 'upper limit'
      : targetLabel(trend);
  const average =
    trend.value !== undefined ? `${amountText(trend.value)} <i>${unit}</i>` : '—';
  const averageNote =
    trend.value === undefined
      ? 'no data in range'
      : trend.percent !== undefined && trend.reference !== undefined
        ? `${percentText(trend.percent)} of ${amountText(trend.reference)} ${unit} ${targetName}`
        : 'no daily target';
  const targetValue =
    trend.reference !== undefined ? `${amountText(trend.reference)} <i>${unit}</i>` : '—';
  const coverageDetail =
    trend.entries > 0
      ? `${trend.entriesWithValue} of ${trend.entries} ${
          trend.entries === 1 ? 'entry' : 'entries'
        } carried it`
      : 'no entries in this range';
  const empty = !trend.daysWithValue
    ? `<div class="empty empty--tight">
        <p class="empty__body">${
          trend.entries > 0
            ? `No logged food in this range carried ${label}.`
            : `No entries in the last ${trend.days} days. Log food on Today to start a trend.`
        }</p>
      </div>`
    : '';

  let chart = '';
  if (trend.daysWithValue > 0) {
    const averagePhrase =
      trend.value !== undefined
        ? `Average ${amountText(trend.value)} ${trend.unit}.`
        : 'No data.';
    const targetPhrase = hasTarget
      ? `Against ${amountText(trend.reference!)} ${trend.unit} ${targetName}.`
      : 'No daily target.';
    const aria = `${trend.label} for the last ${trend.days} days. ${averagePhrase} ${targetPhrase} ${trend.daysWithValue} of ${trend.days} days had data.`;
    chart = `<div class="chart chart--nutrient-trend">
        <canvas id="nutrient-trend-chart" role="img" aria-label="${escapeHtml(aria)}"></canvas>
      </div>
      <div class="chart__axis"><span>${escapeHtml(
        monthDay(trend.points[0].date)
      )}</span><span>Today</span></div>
      <p class="fine fine--dim">Gaps mean no logged food carried ${label}, not zero. A line joins only adjacent days with a value.</p>`;
  }

  const isMicro = (EXTRA_MICRO_KEYS as readonly string[]).includes(trend.key);
  const targetHelp = isMicro
    ? targetEditorMarkup(customMicroCount())
    : trend.key === 'sugar'
      ? `<p class="fine fine--dim">Total sugars have no daily target; the 50 g value is for added sugar.</p>`
      : trend.key === 'satFat' || trend.key === 'sodium'
        ? `<p class="fine fine--dim">${label} uses the reference upper limit for your age and sex; it is a limit, not a goal.</p>`
        : `<p class="fine fine--dim">Macro targets come from Settings → Goals. Choose a vitamin or mineral to edit its target here.</p>`;

  return `<div class="nutrient-trend">
    <div class="micro-grid nutrient-trend__stats">
      <div class="micro"><span>Average</span><b>${average}</b><small>${averageNote}</small></div>
      <div class="micro"><span>${escapeHtml(targetName)}</span><b>${targetValue}</b><small>${
        !hasTarget ? 'no daily target' : trend.direction === 'limit' ? 'stay below' : 'daily goal'
      }</small></div>
      <div class="micro"><span>Coverage</span><b>${trend.daysWithValue}<i>/${trend.days} days</i></b><small>${trend.loggedDays} ${
        trend.loggedDays === 1 ? 'day' : 'days'
      } logged</small></div>
    </div>
    <p class="fine nutrient-trend__coverage" id="nutrient-trend-coverage">
      <b>${trend.daysWithValue} of ${trend.days} days</b> had a value for ${label}${
        trend.loggedDays ? ` · ${trend.loggedDays} logged` : ''
      } · ${coverageDetail}.
    </p>
    ${empty}
    ${chart}
    ${targetHelp}
    <p class="fine fine--dim">Averages use only days carrying ${label}. Coverage counts the full ${trend.days}-day window; missing values are not counted as zero.</p>
  </div>`;
}

/** Nutrient report and one-nutrient trend view for the last 7/30 or 30/90 days. */
export function openNutrientSheet(options?: {
  view?: 'report' | 'trend';
  nutrient?: NutrientKey;
}): void {
  let view: 'report' | 'trend' = options?.view === 'trend' ? 'trend' : 'report';
  let days: 7 | 30 = 7;
  let trendDays: NutrientTrendDays = 30;
  let trendKey: NutrientKey =
    options?.nutrient && NUTRIENT_KEYS.includes(options.nutrient)
      ? options.nutrient
      : 'protein';
  let releaseCanvas: (() => void) | undefined;
  const { panel } = openSheet({
    label: 'Nutrients',
    className: 'sheet--nutrients',
    onClose: () => releaseCanvas?.(),
  });
  releaseCanvas = () => {
    releaseChart(panel.querySelector<HTMLCanvasElement>('#nutrient-trend-chart'));
  };

  panel.innerHTML = `
    <header class="sheet__head">
      <div class="sheet__headtext">
        <h2 class="sheet__title">Nutrients</h2>
        <p class="sheet__sub">Daily averages and trends from your own log</p>
      </div>
      <button class="iconbtn" type="button" data-close aria-label="Close">${icon('close')}</button>
    </header>
    <div class="sheet__bar">
      <div class="seg seg--wide seg--two" role="group" aria-label="Nutrient view">
        <button class="seg__btn${view === 'report' ? ' is-on' : ''}" type="button" data-nutrient-view="report" aria-pressed="${view === 'report'}">Report</button>
        <button class="seg__btn${view === 'trend' ? ' is-on' : ''}" type="button" data-nutrient-view="trend" aria-pressed="${view === 'trend'}">Trend</button>
      </div>
      <div class="nutrient-controls" id="nutrient-report-controls"${view === 'trend' ? ' hidden' : ''}>
        <div class="seg seg--wide seg--two" role="group" aria-label="Report range">
          <button class="seg__btn is-on" type="button" data-range="7" aria-pressed="true">7 days</button>
          <button class="seg__btn" type="button" data-range="30" aria-pressed="false">30 days</button>
        </div>
      </div>
      <div class="nutrient-controls" id="nutrient-trend-controls"${view === 'report' ? ' hidden' : ''}>
        <select class="field__select" id="nutrient-trend-key" aria-label="Trend nutrient">
          ${trendOptionsMarkup(trendKey)}
        </select>
        <div class="seg seg--wide seg--two" role="group" aria-label="Trend range">
          <button class="seg__btn is-on" type="button" data-trend-range="30" aria-pressed="true">30 days</button>
          <button class="seg__btn" type="button" data-trend-range="90" aria-pressed="false">90 days</button>
        </div>
      </div>
    </div>
    <div class="sheet__body" id="nutrient-body" aria-live="polite"></div>`;

  const body = must<HTMLElement>(panel, '#nutrient-body');
  const reportControls = must<HTMLElement>(panel, '#nutrient-report-controls');
  const trendControls = must<HTMLElement>(panel, '#nutrient-trend-controls');
  const trendSelect = must<HTMLSelectElement>(panel, '#nutrient-trend-key');
  trendSelect.value = trendKey;

  const editTargets = (): void => {
    openMicroTargetSheet(() => {
      paint();
      body.querySelector<HTMLButtonElement>('[data-edit-micro-targets]')?.focus();
    });
  };

  const paint = (): void => {
    const previousChart = body.querySelector<HTMLCanvasElement>('#nutrient-trend-chart');
    if (previousChart) releaseChart(previousChart);
    const state = getState();
    if (view === 'report') {
      const report = buildNutrientReport(state.entries, {
        days,
        today: todayKey(),
        targets: targets(),
        profile: state.settings.profile,
        microTargets: microTargets(),
      });
      body.innerHTML = bodyMarkup(report);
      body
        .querySelector('[data-edit-micro-targets]')
        ?.addEventListener('click', editTargets);
      return;
    }

    const trend = buildNutrientTrend(state.entries, trendKey, {
      days: trendDays,
      today: todayKey(),
      targets: targets(),
      profile: state.settings.profile,
      microTargets: microTargets(),
    });
    body.innerHTML = trendMarkup(trend);
    body
      .querySelector('[data-edit-micro-targets]')
      ?.addEventListener('click', editTargets);
    const canvas = body.querySelector<HTMLCanvasElement>('#nutrient-trend-chart');
    if (canvas) {
      nutrientTrendChart(canvas, trend.points, trend.reference ?? 0, trend.direction, trend.unit);
    }
  };

  const setView = (next: 'report' | 'trend'): void => {
    if (next === view) return;
    view = next;
    panel.querySelectorAll<HTMLButtonElement>('[data-nutrient-view]').forEach((button) => {
      const on = button.dataset.nutrientView === view;
      button.classList.toggle('is-on', on);
      button.setAttribute('aria-pressed', String(on));
    });
    reportControls.hidden = view !== 'report';
    trendControls.hidden = view !== 'trend';
    paint();
  };

  panel.querySelectorAll<HTMLButtonElement>('[data-nutrient-view]').forEach((button) => {
    button.addEventListener('click', () => {
      setView(button.dataset.nutrientView === 'trend' ? 'trend' : 'report');
    });
  });

  panel.querySelectorAll<HTMLButtonElement>('[data-range]').forEach((button) => {
    button.addEventListener('click', () => {
      const next = Number(button.dataset.range) === 30 ? 30 : 7;
      if (next === days) return;
      days = next;
      panel.querySelectorAll<HTMLButtonElement>('[data-range]').forEach((candidate) => {
        const on = Number(candidate.dataset.range) === days;
        candidate.classList.toggle('is-on', on);
        candidate.setAttribute('aria-pressed', String(on));
      });
      paint();
    });
  });

  panel.querySelectorAll<HTMLButtonElement>('[data-trend-range]').forEach((button) => {
    button.addEventListener('click', () => {
      const next: NutrientTrendDays = Number(button.dataset.trendRange) === 90 ? 90 : 30;
      if (next === trendDays) return;
      trendDays = next;
      panel.querySelectorAll<HTMLButtonElement>('[data-trend-range]').forEach((candidate) => {
        const on = Number(candidate.dataset.trendRange) === trendDays;
        candidate.classList.toggle('is-on', on);
        candidate.setAttribute('aria-pressed', String(on));
      });
      paint();
    });
  });

  trendSelect.addEventListener('change', () => {
    const next = trendSelect.value as NutrientKey;
    if (!NUTRIENT_KEYS.includes(next)) return;
    trendKey = next;
    paint();
  });

  paint();
}
