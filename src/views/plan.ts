import { addDays, dayLabel, longDate, monthDay, todayKey } from '../lib/date';
import { escapeHtml, formatPortion, kcal as fmtKcal } from '../lib/format';
import {
  getState,
  logPlannedDay,
  logPlannedMeal,
  MEALS,
  MEAL_LABEL,
  plannedFood,
  plannedFor,
  removePlannedMeal,
  shoppingList,
} from '../lib/store';
import { icon, toast } from '../ui/dom';
import { openFoodSheet } from '../ui/sheets/food';
import { openPlanSheet } from '../ui/sheets/plan';
import { openPlanWeeksSheet } from '../ui/sheets/plan-weeks';

const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const SHOP_KEY = 'fuel.shopping.v1';

function readShoppingChecks(): Set<string> {
  try {
    const parsed = JSON.parse(localStorage.getItem(SHOP_KEY) ?? '[]') as unknown;
    return new Set(Array.isArray(parsed) ? parsed.filter((value): value is string => typeof value === 'string') : []);
  } catch {
    return new Set();
  }
}

/** Checked shopping rows survive reloads and tab changes, not just one session. */
let shoppingChecked = readShoppingChecks();

function saveShoppingChecks(): void {
  try {
    localStorage.setItem(SHOP_KEY, JSON.stringify([...shoppingChecked]));
  } catch {
    /* private mode or quota — the on-screen checks still work */
  }
}

// Clearing the plan should not leave invisible checked rows behind.

function mondayOf(key: string): string {
  const day = new Date(`${key}T12:00:00`).getDay();
  return addDays(key, -((day + 6) % 7));
}

export function renderPlan(host: HTMLElement, date: string, go: (date: string) => void): void {
  const state = getState();
  const today = todayKey();
  if (!state.plan.length) {
    shoppingChecked = new Set();
    saveShoppingChecks();
  }
  const weekStart = mondayOf(date);
  const days = Array.from({ length: 7 }, (_, index) => addDays(weekStart, index));
  const selected = plannedFor(date);
  const dayKcal = selected.reduce((sum, item) => sum + (plannedFood(item)?.macros.kcal ?? 0), 0);
  const rows = shoppingList(days);
  const plannedCount = days.reduce((sum, day) => sum + plannedFor(day).length, 0);
  const lastDay = days[6];

  host.innerHTML = `
    <header class="head">
      <div class="head__line">
        <h1 class="head__title">Plan</h1>
        <div class="weeknav">
          <button class="iconbtn" type="button" data-prev-week aria-label="Previous week">${icon('left')}</button>
          <button class="weeknav__label" type="button" data-today>${monthDay(weekStart)} – ${monthDay(lastDay)}</button>
          <button class="iconbtn" type="button" data-next-week aria-label="Next week">${icon('right')}</button>
        </div>
      </div>
    </header>

    <div class="row row--wrap">
      <button class="btn btn--ghost btn--sm" type="button" data-open-weeks>${icon('copy', 15)} Saved weeks</button>
    </div>

    <div class="weekstrip" role="group" aria-label="Choose a day">
      ${days
        .map((day) => {
          const count = plannedFor(day).length;
          const d = new Date(`${day}T12:00:00`);
          return `<button class="weekday ${day === date ? 'is-on' : ''} ${day === today ? 'is-today' : ''}" type="button" data-day="${day}" aria-label="${escapeHtml(longDate(day))}" ${day === date ? 'aria-current="date"' : ''}>
            <span class="weekday__name">${WEEKDAY[d.getDay()]}</span>
            <b class="weekday__num">${d.getDate()}</b>
            <i class="weekday__dot ${count ? 'is-on' : ''}" aria-hidden="true"></i>
          </button>`;
        })
        .join('')}
    </div>

    <section class="card plan-day" aria-label="Planned meals for ${escapeHtml(dayLabel(date))}">
      <div class="card__head plan-day__head">
        <div>
          <h2 class="card__title">${escapeHtml(dayLabel(date))}</h2>
          <span class="fine">${selected.length ? `${selected.length} ${selected.length === 1 ? 'meal' : 'meals'} · ${fmtKcal(dayKcal)} kcal planned` : 'Nothing planned yet'}</span>
        </div>
        ${selected.length ? `<button class="btn btn--ghost btn--sm" type="button" data-log-day>${icon('check', 15)} Log day</button>` : ''}
      </div>

      ${MEALS.map((meal) => {
        const items = selected.filter((item) => item.meal === meal);
        const mealKcal = items.reduce((sum, item) => sum + (plannedFood(item)?.macros.kcal ?? 0), 0);
        return `<div class="plan-meal">
          <div class="plan-meal__head">
            <h3 class="plan-meal__title">${MEAL_LABEL[meal]}</h3>
            <span class="plan-meal__kcal">${items.length ? `${fmtKcal(mealKcal)} kcal` : ''}</span>
            ${items.length ? `<button class="iconbtn plan-meal__add" type="button" data-plan-meal="${meal}" aria-label="Add planned ${MEAL_LABEL[meal].toLowerCase()}">${icon('plus', 17)}</button>` : '<span aria-hidden="true"></span>'}
          </div>
          ${items
            .map((item) => {
              const resolved = plannedFood(item);
              return `<div class="plan-item">
                <div class="plan-item__main">
                  <span class="plan-item__name">${escapeHtml(resolved?.food.name ?? (item.recipeId ? 'Missing recipe' : 'Missing food'))}</span>
                  <span class="plan-item__meta">${item.servings} ${item.servings === 1 ? 'serving' : 'servings'}${resolved ? ` · ${formatPortion(resolved.grams, state.settings.profile.units)} · ${fmtKcal(resolved.macros.kcal)} kcal` : ''}</span>
                </div>
                ${resolved ? `<button class="iconbtn iconbtn--sm" type="button" data-log-plan="${escapeHtml(item.id)}" aria-label="Log ${escapeHtml(resolved.food.name)}" title="Log now">${icon('check', 15)}</button>` : ''}
                <button class="iconbtn iconbtn--danger iconbtn--sm" type="button" data-remove-plan="${escapeHtml(item.id)}" aria-label="Remove ${escapeHtml(resolved?.food.name ?? 'item')} from plan">${icon('close', 15)}</button>
              </div>`;
            })
            .join('') || `<button class="plan-meal__empty" type="button" data-plan-meal="${meal}">Plan ${MEAL_LABEL[meal].toLowerCase()}</button>`}
        </div>`;
      }).join('')}

      ${!state.recipes.length ? `<p class="fine fine--dim plan-day__hint">Plan a recipe or a single food from any meal. Recipes feed the shopping list ingredient by ingredient; a planned food adds its own grams.</p>
        <button class="btn btn--ghost btn--sm" type="button" data-plan-new-recipe>${icon('plus', 15)} Create a recipe</button>` : ''}
    </section>

    <section class="card" aria-label="Shopping list">
      <div class="card__head">
        <h2 class="card__title">${icon('list', 16)} Shopping list</h2>
        <span class="card__meta">${planRowsLabel(rows.length)} · this week</span>
      </div>
      ${rows.length
        ? `<ul class="shopping">${rows
            .map(
              (row) => `<li class="shopping__row">
                <label class="check shopping__check"><input type="checkbox" data-shop="${weekStart}:${escapeHtml(row.foodId)}" ${shoppingChecked.has(`${weekStart}:${row.foodId}`) ? 'checked' : ''} /><span class="shopping__name">${escapeHtml(row.name)}</span></label>
                <span class="shopping__amount">${formatPortion(row.grams, state.settings.profile.units)}</span>
              </li>`
            )
            .join('')}</ul>
           <button class="btn btn--ghost btn--block" type="button" data-copy-shopping>${icon('copy', 16)} Copy shopping list</button>`
        : `<div class="empty empty--tight"><p class="empty__body">Plan a recipe or a food and it appears here: recipes by ingredient, scaled for servings, and single foods by their serving grams.</p></div>`}
      <p class="fine fine--dim">Shopping quantities aggregate every planned recipe ingredient and planned food in this week. Check items off while you shop.</p>
    </section>

    <p class="fine fine--dim page-note">${plannedCount} ${plannedCount === 1 ? 'meal' : 'meals'} planned this week. Planning is local and never changes today’s diary until you log it.</p>`;

  host.querySelectorAll<HTMLButtonElement>('[data-day]').forEach((button) => {
    button.addEventListener('click', () => go(button.dataset.day ?? date));
  });
  host.querySelector('[data-open-weeks]')?.addEventListener('click', () => {
    openPlanWeeksSheet({ weekStart });
  });
  host.querySelector('[data-prev-week]')?.addEventListener('click', () => go(addDays(weekStart, -7)));
  host.querySelector('[data-next-week]')?.addEventListener('click', () => go(addDays(weekStart, 7)));
  host.querySelector('[data-today]')?.addEventListener('click', () => go(today));

  host.querySelectorAll<HTMLButtonElement>('[data-plan-meal]').forEach((button) => {
    button.addEventListener('click', () => {
      openPlanSheet({ date, meal: button.dataset.planMeal as (typeof MEALS)[number] });
    });
  });
  host.querySelector('[data-plan-new-recipe]')?.addEventListener('click', () => {
    openFoodSheet({
      date,
      meal: 'breakfast',
      newRecipe: true,
      // Saving closes the log sheet and returns to the selected Plan day; the
      // new recipe is then available from every meal's plan picker.
      afterRecipeSaved: () => undefined,
    });
  });
  host.querySelectorAll<HTMLButtonElement>('[data-log-plan]').forEach((button) => {
    button.addEventListener('click', () => {
      const entry = logPlannedMeal(button.dataset.logPlan ?? '');
      if (entry) toast(`${entry.name} logged · ${fmtKcal(entry.kcal)} kcal`);
    });
  });
  host.querySelectorAll<HTMLButtonElement>('[data-remove-plan]').forEach((button) => {
    button.addEventListener('click', () => {
      removePlannedMeal(button.dataset.removePlan ?? '');
      toast('Removed from plan');
    });
  });
  host.querySelector('[data-log-day]')?.addEventListener('click', () => {
    const count = logPlannedDay(date);
    if (count) toast(`${count} ${count === 1 ? 'meal' : 'meals'} logged`);
  });
  host.querySelectorAll<HTMLInputElement>('[data-shop]').forEach((input) => {
    input.addEventListener('change', () => {
      const key = input.dataset.shop ?? '';
      if (input.checked) shoppingChecked.add(key);
      else shoppingChecked.delete(key);
      saveShoppingChecks();
    });
  });
  host.querySelector('[data-copy-shopping]')?.addEventListener('click', () => {
    const text = rows
      .map((row) => `${row.name} — ${formatPortion(row.grams, state.settings.profile.units)}`)
      .join('\n');
    if (!navigator.clipboard) {
      toast('Clipboard is unavailable; the list is on screen');
      return;
    }
    void navigator.clipboard.writeText(text).then(
      () => toast('Shopping list copied'),
      () => toast('Could not copy the list')
    );
  });
}

function planRowsLabel(count: number): string {
  return count === 1 ? '1 ingredient' : `${count} ingredients`;
}