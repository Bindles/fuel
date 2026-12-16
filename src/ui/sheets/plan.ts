import { dayLabel } from '../../lib/date';
import { escapeHtml, kcal as fmtKcal } from '../../lib/format';
import { scaleFood } from '../../lib/nutrition';
import { buildIndex, searchFoods } from '../../lib/search';
import {
  addPlannedMeal,
  allFoods,
  recipeById,
  recipesAsFoods,
  type Meal,
  MEAL_LABEL,
} from '../../lib/store';
import type { Food } from '../../data/foods';
import { icon, must, openSheet, toast } from '../dom';
import { openFoodSheet } from './food';

type PlanTab = 'recipes' | 'foods';

/**
 * Plan a meal from a recipe or a single food. Both kinds become one-tap log
 * rows; recipes feed the shopping list by ingredient and foods by serving grams.
 */
export function openPlanSheet(options: { date: string; meal: Meal; initialRecipeId?: string }): void {
  const { date, meal } = options;
  const recipes = recipesAsFoods();
  const foods = allFoods()
    .filter((food) => !recipeById(food.id))
    .sort((a, b) => a.name.localeCompare(b.name));
  const recipeIndex = buildIndex(recipes);
  const foodIndex = buildIndex(foods);
  let tab: PlanTab = 'recipes';
  let query = '';
  let selected: Food | null = recipes.find((food) => food.id === options.initialRecipeId) ?? null;
  let servings = 1;

  const { panel, close } = openSheet({ label: 'Plan a meal', className: 'sheet--plan' });
  panel.innerHTML = `
    <header class="sheet__head">
      <div class="sheet__headtext">
        <h2 class="sheet__title">Plan ${MEAL_LABEL[meal].toLowerCase()}</h2>
        <p class="sheet__sub">${dayLabel(date)} · recipes and single foods</p>
      </div>
      <button class="iconbtn" type="button" data-close aria-label="Close">${icon('close')}</button>
    </header>
    <div class="sheet__bar">
      <div class="seg seg--wide seg--two" role="group" aria-label="Plan type">
        <button class="seg__btn is-on" type="button" data-plan-tab="recipes" aria-pressed="true">Recipes</button>
        <button class="seg__btn" type="button" data-plan-tab="foods" aria-pressed="false">Foods</button>
      </div>
      <div class="search">${icon('search')}<input class="search__input" id="plan-query" type="search" autocomplete="off" spellcheck="false" placeholder="Search recipes" aria-label="Search recipes" /></div>
    </div>
    <div class="sheet__body" id="plan-body"></div>
    <footer class="sheet__foot" id="plan-foot" hidden></footer>`;

  const input = must<HTMLInputElement>(panel, '#plan-query');
  const body = must<HTMLElement>(panel, '#plan-body');
  const foot = must<HTMLElement>(panel, '#plan-foot');

  function pool(): Food[] {
    return tab === 'recipes' ? recipes : foods;
  }

  function matches(): Food[] {
    const needle = query.trim();
    if (!needle) return pool();
    return tab === 'recipes'
      ? searchFoods(recipeIndex, needle, undefined, 50)
      : searchFoods(foodIndex, needle, undefined, 50);
  }

  function paintTabs(): void {
    panel.querySelectorAll<HTMLButtonElement>('[data-plan-tab]').forEach((button) => {
      const on = button.dataset.planTab === tab;
      button.classList.toggle('is-on', on);
      button.setAttribute('aria-pressed', String(on));
    });
    const label = tab === 'recipes' ? 'Search recipes' : 'Search foods';
    input.placeholder = label;
    input.setAttribute('aria-label', label);
  }

  function paintBody(): void {
    const source = pool();
    if (!source.length) {
      body.innerHTML =
        tab === 'recipes'
          ? `<div class="empty empty--tight">
        <p class="empty__title">No recipes yet</p>
        <p class="empty__body">A planned recipe becomes one tap to log and feeds the shopping list.</p>
        <button class="btn btn--primary" type="button" id="plan-create-recipe">${icon('plus', 16)} Create a recipe</button>
      </div>`
          : `<div class="empty empty--tight">
        <p class="empty__title">No foods yet</p>
        <p class="empty__body">Add a custom food or use the starter foods from Log food.</p>
      </div>`;
      return;
    }
    const items = matches();
    body.innerHTML = items.length
      ? `<ul class="results">${items
          .map((food) => {
            const one = scaleFood(food, food.sg);
            const serving =
              tab === 'foods'
                ? `1 serving · ${escapeHtml(food.sl)} (${food.sg} g)`
                : '1 serving';
            return `
            <li class="result ${selected?.id === food.id ? 'is-on' : ''}">
              <button class="result__main" type="button" data-pick="${escapeHtml(food.id)}">
                <span class="result__name">${escapeHtml(food.name)}</span>
                <span class="result__meta">${serving} · ${fmtKcal(one.kcal)} kcal · ${fmtKcal(one.p)} P</span>
              </button>
              <span class="result__kcal">${fmtKcal(one.kcal)}<small>kcal</small></span>
              <button class="result__add" type="button" data-pick="${escapeHtml(food.id)}" aria-label="Select ${escapeHtml(food.name)}">${icon('plus', 18)}</button>
            </li>`;
          })
          .join('')}</ul>`
      : `<div class="empty empty--tight"><p class="empty__title">No ${
          tab === 'recipes' ? 'recipe' : 'food'
        } matches</p><p class="empty__body">${
          tab === 'recipes'
            ? 'Try a shorter search, or create the recipe from Log food.'
            : 'Try a shorter search or a different spelling.'
        }</p></div>`;

    body.querySelectorAll<HTMLButtonElement>('[data-pick]').forEach((button) => {
      button.addEventListener('click', () => {
        selected = pool().find((food) => food.id === button.dataset.pick) ?? null;
        paintBody();
        paintFoot();
      });
    });
  }

  function paintFoot(): void {
    if (!selected) {
      foot.hidden = true;
      foot.innerHTML = '';
      return;
    }
    const perServing = scaleFood(selected, selected.sg);
    const total = scaleFood(selected, selected.sg * servings);
    foot.hidden = false;
    foot.innerHTML = `
      <div class="portion">
        <div class="portion__top"><span class="portion__name">${escapeHtml(selected.name)}</span><span class="portion__kcal">${fmtKcal(total.kcal)} <small>kcal</small></span></div>
        <div class="portion__controls">
          ${[1, 2, 3, 4]
            .map((value) => `<button class="chip ${servings === value ? 'is-on' : ''}" type="button" data-servings="${value}">${value} ${value === 1 ? 'serving' : 'servings'}</button>`)
            .join('')}
          <span class="portion__note">${fmtKcal(perServing.kcal)} kcal / serving</span>
        </div>
        <div class="portion__actions"><button class="btn btn--primary btn--block" type="button" id="add-plan">Add to ${MEAL_LABEL[meal].toLowerCase()}</button></div>
      </div>`;

    foot.querySelectorAll<HTMLButtonElement>('[data-servings]').forEach((button) => {
      button.addEventListener('click', () => {
        servings = Number(button.dataset.servings);
        paintFoot();
      });
    });
    foot.querySelector('#add-plan')?.addEventListener('click', () => {
      if (!selected) return;
      if (!addPlannedMeal(date, meal, selected.id, servings)) {
        toast(`That ${tab === 'recipes' ? 'recipe' : 'food'} is no longer available`);
        return;
      }
      toast(`${selected.name} planned`);
      close();
    });
  }

  panel.querySelectorAll<HTMLButtonElement>('[data-plan-tab]').forEach((button) => {
    button.addEventListener('click', () => {
      const next: PlanTab = button.dataset.planTab === 'foods' ? 'foods' : 'recipes';
      if (next === tab) return;
      tab = next;
      servings = 1;
      query = '';
      input.value = '';
      selected = null;
      paintTabs();
      paintBody();
      paintFoot();
    });
  });

  input.addEventListener('input', () => {
    query = input.value;
    if (selected) {
      selected = null;
      paintFoot();
    }
    paintBody();
  });

  panel.addEventListener('click', (event) => {
    if (!(event.target as HTMLElement).closest('#plan-create-recipe')) return;
    close();
    openFoodSheet({
      date,
      meal,
      newRecipe: true,
      // Return to this meal with the saved recipe selected instead of leaving
      // the log sheet open, where Enter would log it to the diary by mistake.
      afterRecipeSaved: (food) => openPlanSheet({ date, meal, initialRecipeId: food.id }),
    });
  });

  paintTabs();
  paintBody();
  paintFoot();
  if (selected) foot.querySelector<HTMLElement>('#add-plan')?.focus();
  else if (pool().length) input.focus();
}
