import { fromKey, monthDay, todayKey } from '../../lib/date';
import { escapeHtml, kcal as fmtKcal } from '../../lib/format';
import { getState, targets } from '../../lib/store';
import { streakSummary } from '../../lib/streaks';
import { icon, openSheet } from '../dom';

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/** Read-only streak detail. Logging stays on Today and in the food sheet. */
export function openStreakSheet(): void {
  const today = todayKey();
  const entries = getState().entries;
  const targetKcal = targets().kcal;
  const summary = streakSummary(entries, { today, targetKcal, windowDays: 90 });
  const monthName = MONTHS[fromKey(today).getMonth()] ?? 'This month';
  const last30 = summary.cells.slice(-30).filter((cell) => cell.logged).length;
  const bestText = `${summary.best} ${summary.best === 1 ? 'day' : 'days'}`;
  const { panel } = openSheet({ label: 'Logging streak' });

  if (!entries.length) {
    panel.innerHTML = `
      <header class="sheet__head">
        <div class="sheet__headtext">
          <h2 class="sheet__title">Logging streak</h2>
          <p class="sheet__sub">One entry a day is enough</p>
        </div>
        <button class="iconbtn" type="button" data-close aria-label="Close">${icon('close')}</button>
      </header>
      <div class="sheet__body">
        <div class="empty empty--tight">
          <p class="empty__title">No streak yet</p>
          <p class="empty__body">Log one food to start. A day counts when it has at least one entry; today is a grace day until midnight.</p>
          <button class="btn btn--primary" type="button" data-close>Close</button>
        </div>
      </div>`;
    return;
  }

  panel.innerHTML = `
    <header class="sheet__head">
      <div class="sheet__headtext">
        <h2 class="sheet__title">Logging streak</h2>
        <p class="sheet__sub">Last ${summary.windowDays} days · on this device</p>
      </div>
      <button class="iconbtn" type="button" data-close aria-label="Close">${icon('close')}</button>
    </header>
    <div class="sheet__body">
      <div class="streak-hero">
        <b class="streak-hero__num">${summary.current}</b>
        <span class="fine fine--dim">${summary.current === 1 ? 'day' : 'days'} in a row</span>
      </div>
      <p class="fine">Best ${bestText} · ${last30} of the last 30 days logged</p>

      <div class="heat" role="img" aria-label="${summary.loggedDays} logged days in the last ${summary.windowDays}. Current streak ${summary.current} days.">
        ${summary.cells
          .map((cell) => {
            const title = cell.logged
              ? `${monthDay(cell.date)} · ${fmtKcal(cell.kcal)} kcal${cell.targetHit ? ' · on target' : ''}`
              : `${monthDay(cell.date)} · not logged`;
            return `<i class="heat__d${cell.logged ? ' is-on' : ''}${cell.targetHit ? ' is-hit' : ''}${cell.date === today ? ' is-today' : ''}" aria-hidden="true" title="${escapeHtml(title)}"></i>`;
          })
          .join('')}
      </div>
      <div class="heat__foot"><span>90 days ago</span><span>Today</span></div>
      <div class="streak-legend" aria-hidden="true">
        <span><i class="heat__d is-on"></i>Logged</span>
        <span><i class="heat__d is-hit"></i>On target</span>
        <span><i class="heat__d is-today"></i>Today</span>
      </div>

      <div class="streak-stats">
        <div class="stat"><span class="stat__k">Longest streak</span><span class="stat__v">${bestText}</span></div>
        <div class="stat"><span class="stat__k">${escapeHtml(monthName)}</span><span class="stat__v">${summary.thisMonth} ${summary.thisMonth === 1 ? 'day' : 'days'}</span></div>
        <div class="stat"><span class="stat__k">Logged in window</span><span class="stat__v">${summary.loggedDays} of ${summary.windowDays}</span></div>
        <div class="stat"><span class="stat__k">Today</span><span class="stat__v">${summary.todayLogged ? 'Logged' : 'Not yet'}</span></div>
      </div>
      <p class="fine fine--dim">On target means within 10% of your calorie target. A day counts when it has at least one entry; today is a grace day until midnight.</p>
    </div>`;
}
