import { addDays, monthDay, toKey } from '../../lib/date';
import { escapeHtml } from '../../lib/format';
import {
  applyPlanWeek,
  getState,
  planWeekById,
  planWeeksSorted,
  removePlanWeek,
  restorePlanWeek,
  savePlanWeek,
  type PlanWeek,
} from '../../lib/store';
import { confirmSheet, icon, must, openSheet, toast } from '../dom';

/** Ask how to apply a saved week when the target week already has planned meals. */
function chooseApply(
  weekName: string,
  existing: number,
  incoming: number
): Promise<'add' | 'replace' | null> {
  return new Promise((resolve) => {
    let settled = false;
    const { panel, close } = openSheet({
      label: 'Apply saved week',
      className: 'sheet--confirm',
      onClose: () => {
        if (!settled) resolve(null);
      },
    });
    panel.innerHTML = `
      <header class="sheet__head">
        <h2 class="sheet__title">Apply “${escapeHtml(weekName)}”?</h2>
        <button class="iconbtn" type="button" data-close aria-label="Close">${icon('close')}</button>
      </header>
      <div class="sheet__body">
        <p class="sheet__copy">This week already has ${existing} planned ${existing === 1 ? 'meal' : 'meals'}, and “${escapeHtml(weekName)}” adds ${incoming}. Meals already logged in your diary are not touched.</p>
        <div class="row row--wrap row--end">
          <button class="btn btn--ghost" type="button" data-cancel>Cancel</button>
          <button class="btn btn--ghost" type="button" data-add-week>Add to week</button>
          <button class="btn btn--primary" type="button" data-replace-week>Replace week</button>
        </div>
      </div>`;
    const choose = (choice: 'add' | 'replace'): void => {
      settled = true;
      close();
      resolve(choice);
    };
    panel.querySelector('[data-close]')?.addEventListener('click', close);
    panel.querySelector('[data-cancel]')?.addEventListener('click', close);
    panel.querySelector('[data-add-week]')?.addEventListener('click', () => choose('add'));
    panel.querySelector('[data-replace-week]')?.addEventListener('click', () => choose('replace'));
  });
}

/**
 * Saved weeks: save the planned meals of the shown week as a named reusable
 * week, then apply any saved week to the shown week (add or replace).
 */
export function openPlanWeeksSheet(options: { weekStart: string }): void {
  const { weekStart } = options;
  const weekEnd = addDays(weekStart, 6);
  const { panel, close } = openSheet({ label: 'Saved weeks', className: 'sheet--plan' });

  panel.innerHTML = `
    <header class="sheet__head">
      <div class="sheet__headtext">
        <h2 class="sheet__title">Saved weeks</h2>
        <p class="sheet__sub">${escapeHtml(monthDay(weekStart))} – ${escapeHtml(monthDay(weekEnd))} shown in Plan</p>
      </div>
      <button class="iconbtn" type="button" data-close aria-label="Close">${icon('close')}</button>
    </header>
    <div class="sheet__body">
      <p class="fine">Save a week’s planned meals once, then apply them to any week. Items land on the same weekday.</p>
      <p class="section-label">Save this week</p>
      <label class="field field--wide">
        <span class="field__label">Week name</span>
        <input class="field__input field__input--text" id="plan-week-name" type="text" maxlength="80" placeholder="e.g. Training week" autocomplete="off" />
      </label>
      <button class="btn btn--primary btn--block" type="button" id="save-plan-week">${icon('copy', 16)} Save this week</button>
      <p class="fine fine--dim" id="plan-week-hint"></p>
      <p class="section-label">Saved weeks</p>
      <div id="plan-weeks-list"></div>
    </div>`;

  const list = must<HTMLElement>(panel, '#plan-weeks-list');
  const nameInput = must<HTMLInputElement>(panel, '#plan-week-name');
  const saveButton = must<HTMLButtonElement>(panel, '#save-plan-week');
  const hint = must<HTMLElement>(panel, '#plan-week-hint');

  function plannedThisWeek(): number {
    return getState().plan.filter((item) => item.date >= weekStart && item.date <= weekEnd).length;
  }

  function usedLabel(week: PlanWeek): string {
    return week.at > 0 ? `last used ${escapeHtml(monthDay(toKey(new Date(week.at))))}` : 'not used yet';
  }

  function paintHint(): void {
    const count = plannedThisWeek();
    hint.textContent = count
      ? `${count} planned ${count === 1 ? 'meal' : 'meals'} in this week.`
      : 'This week has no planned meals yet. Add one in Plan first.';
    saveButton.disabled = count === 0;
  }

  function paintList(): void {
    const weeks = planWeeksSorted();
    list.innerHTML = weeks.length
      ? `<ul class="session-list">${weeks
          .map((week) => {
            const days = new Set(week.items.map((item) => item.day)).size;
            const count = week.items.length;
            return `<li class="session">
              <div class="session__main">
                <div class="session__top">
                  <span class="session__name">${escapeHtml(week.name)}</span>
                  <span class="session__date">${usedLabel(week)}</span>
                </div>
                <p class="session__stats">${count} ${count === 1 ? 'meal' : 'meals'} · ${days} ${days === 1 ? 'day' : 'days'}</p>
              </div>
              <button class="btn btn--ghost btn--sm" type="button" data-apply-week="${escapeHtml(week.id)}" aria-label="Apply ${escapeHtml(week.name)} to this week">Apply</button>
              <button class="iconbtn iconbtn--danger iconbtn--sm" type="button" data-del-week="${escapeHtml(week.id)}" aria-label="Delete ${escapeHtml(week.name)}">${icon('trash', 15)}</button>
            </li>`;
          })
          .join('')}</ul>`
      : `<div class="empty empty--tight"><p class="empty__body">No saved weeks yet. Save this week to reuse its meals, shopping list and portions later.</p></div>`;

    list.querySelectorAll<HTMLButtonElement>('[data-apply-week]').forEach((button) => {
      button.addEventListener('click', () => {
        void apply(button.dataset.applyWeek ?? '');
      });
    });
    list.querySelectorAll<HTMLButtonElement>('[data-del-week]').forEach((button) => {
      button.addEventListener('click', () => {
        void remove(button.dataset.delWeek ?? '');
      });
    });
  }

  async function apply(id: string): Promise<void> {
    const week = planWeekById(id);
    if (!week) return;
    const existing = plannedThisWeek();
    let count: number;
    if (existing > 0) {
      const choice = await chooseApply(week.name, existing, week.items.length);
      if (!choice) return;
      count = applyPlanWeek(id, weekStart, choice === 'replace');
    } else {
      count = applyPlanWeek(id, weekStart, false);
    }
    if (!count) {
      toast('Nothing from that week could be applied');
      return;
    }
    close();
    toast(`Applied ${count} ${count === 1 ? 'meal' : 'meals'} to this week`);
  }

  async function remove(id: string): Promise<void> {
    const week = planWeekById(id);
    if (!week) return;
    const ok = await confirmSheet({
      title: 'Delete this saved week?',
      body: `“${escapeHtml(week.name)}” will be removed from saved weeks. Planned meals already in your calendar stay.`,
      confirm: 'Delete week',
      danger: true,
    });
    if (!ok) return;
    const removed = removePlanWeek(id);
    if (!removed) return;
    paintList();
    paintHint();
    toast('Saved week deleted', {
      label: 'Undo',
      run: () => {
        if (!restorePlanWeek(removed)) return;
        paintList();
        paintHint();
        toast('Saved week restored');
      },
    });
  }

  saveButton.addEventListener('click', () => {
    const saved = savePlanWeek(nameInput.value, weekStart);
    if (!saved) {
      toast('Nothing planned this week to save');
      return;
    }
    nameInput.value = '';
    paintList();
    paintHint();
    toast(`Saved week · ${saved.name}`);
  });
  nameInput.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    saveButton.click();
  });
  panel.querySelector('[data-close]')?.addEventListener('click', close);

  paintHint();
  paintList();
  if (saveButton.disabled) panel.querySelector<HTMLElement>('[data-close]')?.focus();
  else nameInput.focus();
}
