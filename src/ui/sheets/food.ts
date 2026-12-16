import {
  CATEGORY_LABEL,
  type Food,
  type FoodCategory,
  CATEGORIES,
} from '../../data/foods';
import {
  escapeHtml,
  kcal as fmtKcal,
  grams as fmtG,
  clamp,
  formatPortion,
  GRAMS_PER_OZ,
} from '../../lib/format';
import { barcodeLabel } from '../../lib/barcode';
import { recordLog, recordSearch } from '../../lib/perf';
import { scaleFood, scaleSnapshot } from '../../lib/nutrition';
import {
  addEntryFromFood,
  addFoodsToDiary,
  addQuickEntry,
  allFoods,
  findFood,
  foodIndex,
  getState,
  isFavorite,
  logFoodToDates,
  MEAL_LABEL,
  MEALS,
  favoriteFoods,
  portionFor,
  recentFoods,
  recipeById,
  recipeCoachStatus,
  recipesAsFoods,
  removeEntries,
  removeEntry,
  removeRecipe,
  targets,
  toggleFavorite,
  totalsFor,
  updateEntry,
  usageBoosts,
  type Entry,
  type Meal,
} from '../../lib/store';
import { searchFoods } from '../../lib/search';
import { recipeFood, type Recipe } from '../../lib/recipes';
import { dayLabel, todayKey } from '../../lib/date';
import { dayChipLabel, nextDateKeys, toggleDate } from '../../lib/multi-day';
import { confirmSheet, icon, must, openSheet, toast } from '../dom';
import { createRecipeBuilder, type RecipeBuilder } from '../recipe-builder';
import { openBarcodeLinkSheet } from './barcode-link';
import { openRecipeTrustSheet } from './recipeTrust';
import { openScanSheet } from './scan';

export function openFoodSheet(options: {
  date: string;
  meal: Meal;
  entry?: Entry;
  /** Preselect a food, for example after a barcode resolves. */
  foodId?: string;
  /** The canonical code that resolved to the preselected food. */
  barcode?: string;
  /** Open the recipe builder immediately instead of the food search. */
  newRecipe?: boolean;
  /** Start on one category, for example after a coach prompt. */
  category?: FoodCategory;
  /** Close the log sheet and hand the saved recipe back to the caller. */
  afterRecipeSaved?: (food: Food) => void;
}): void {
  const date = options.date;
  const units = getState().settings.profile.units;
  const imperial = units === 'imperial';
  const editing: Entry | null = options.entry ?? null;
  const editingFood = editing ? findFood(editing.foodId) ?? null : null;
  const scannedFood = options.foodId ? findFood(options.foodId) ?? null : null;

  let meal: Meal = editing?.meal ?? options.meal;
  let query = '';
  let category: FoodCategory | null = options.category ?? null;
  let selected: Food | null = editingFood ?? scannedFood;
  let gramsValue = editing?.grams ?? selected?.sg ?? 100;
  /** New entries can go to the selected day and the six after it. */
  let logDates: string[] = [date];
  let quickOpen = false;
  let multi = false;
  let scannedCode: string | null = options.barcode ?? null;
  let builder: RecipeBuilder | null = null;
  const picked = new Map<string, Food>();

  const { panel, close, dialog } = openSheet({
    label: editing ? 'Edit food entry' : 'Log food',
    className: 'sheet--food',
    beforeClose: () => builder?.canDiscard() ?? true,
  });

  panel.innerHTML = `
    <header class="sheet__head">
      <div class="sheet__headtext">
        <h2 class="sheet__title" id="sheet-title">${editing ? 'Edit entry' : 'Log food'}</h2>
        <p class="sheet__sub" id="sheet-sub"></p>
      </div>
      <div class="sheet__headactions">
        ${editing ? '' : `<button class="iconbtn" type="button" id="scan-start" aria-label="Scan barcode" title="Scan barcode">${icon('barcode')}</button>`}
        ${editing ? '' : '<button class="btn btn--ghost btn--sm" type="button" id="quick-start">Quick add</button>'}
        <button class="iconbtn" type="button" data-close aria-label="Close">${icon('close')}</button>
      </div>
    </header>
    <div class="sheet__bar" id="sheet-bar">
      <div class="chips" id="meal-chips" role="group" aria-label="Meal"></div>
      <div class="search" id="search-row">
        ${icon('search')}
        <input class="search__input" id="food-query" type="search" inputmode="search" autocomplete="off" spellcheck="false" placeholder="Search ${allFoods().length} foods" aria-label="Search foods" />
        <button class="search__clear" id="search-clear" type="button" aria-label="Clear search" hidden>${icon('close', 15)}</button>
      </div>
    </div>
    <div class="sheet__body" id="sheet-body"></div>
    <footer class="sheet__foot" id="sheet-foot" hidden></footer>`;

  const titleEl = must<HTMLElement>(panel, '#sheet-title');
  const sub = must<HTMLElement>(panel, '#sheet-sub');
  const bar = must<HTMLElement>(panel, '#sheet-bar');
  const quickStart = panel.querySelector<HTMLButtonElement>('#quick-start');
  const scanStart = panel.querySelector<HTMLButtonElement>('#scan-start');
  const mealChips = must<HTMLElement>(panel, '#meal-chips');
  const searchRow = must<HTMLElement>(panel, '#search-row');
  const input = must<HTMLInputElement>(panel, '#food-query');
  const clearButton = must<HTMLButtonElement>(panel, '#search-clear');
  const body = must<HTMLElement>(panel, '#sheet-body');
  const foot = must<HTMLElement>(panel, '#sheet-foot');

  builder = createRecipeBuilder({
    body,
    units,
    editing: Boolean(editing),
    onOpen: enterRecipeChrome,
    onClose: exitRecipeChrome,
    onSaved: recipeSaved,
  });

  function paintSub(): void {
    const logged = totalsFor(date).kcal;
    sub.textContent = `${dayLabel(date)} · ${fmtKcal(logged)} kcal logged · target ${fmtKcal(targets().kcal)}`;
  }

  function paintMeals(): void {
    mealChips.innerHTML = MEALS.map(
      (option) =>
        `<button class="chip ${option === meal ? 'is-on' : ''}" type="button" data-meal="${option}">${MEAL_LABEL[option]}</button>`
    ).join('');
    mealChips.querySelectorAll<HTMLButtonElement>('[data-meal]').forEach((button) => {
      button.addEventListener('click', () => {
        meal = button.dataset.meal as Meal;
        paintMeals();
        paintFooter();
      });
    });
  }

  function resultRow(food: Food): string {
    const serving = scaleFood(food, food.sg);
    return `
      <li class="result ${selected?.id === food.id ? 'is-on' : ''}">
        <button class="result__main" type="button" data-pick="${escapeHtml(food.id)}">
          <span class="result__name">${escapeHtml(food.name)}</span>
          <span class="result__meta">${escapeHtml(food.sl)} · ${formatPortion(food.sg, units)} · ${serving.p} P</span>
        </button>
        <span class="result__kcal">${fmtKcal(serving.kcal)}<small>kcal</small></span>
        <button class="result__add" type="button" data-add="${escapeHtml(food.id)}" aria-label="Add ${escapeHtml(food.name)}">${icon('plus', 18)}</button>
      </li>`;
  }

  /** Recipe rows swap the one-tap add for management, so a recipe is logged via the footer. */
  function recipeRow(food: Food): string {
    const serving = scaleFood(food, food.sg);
    const coachStatus = recipeCoachStatus(food.id);
    const needsCoachCheck = coachStatus ? !coachStatus.checked : false;
        return `
      <li class="result result--recipe ${selected?.id === food.id ? 'is-on' : ''}">
        <button class="result__main" type="button" data-pick="${escapeHtml(food.id)}">
          <span class="result__name">${escapeHtml(food.name)}</span>
          <span class="result__meta">${escapeHtml(food.sl)} · ${formatPortion(food.sg, units)} · ${serving.p} P</span>
          ${needsCoachCheck ? '<span class="result__flag">Coach unchecked</span>' : ''}
        </button>
        <span class="result__kcal">${fmtKcal(serving.kcal)}<small>kcal</small></span>
        <div class="result__actions">
          ${
            needsCoachCheck
              ? `<button class="result__add result__add--coach" type="button" data-trust-recipe="${escapeHtml(food.id)}" aria-label="Coach check for ${escapeHtml(food.name)}">${icon('info', 17)}</button>`
              : ''
          }
          <button class="result__add" type="button" data-edit-recipe="${escapeHtml(food.id)}" aria-label="Edit ${escapeHtml(food.name)}">${icon('edit', 17)}</button>
          <button class="result__add result__add--del" type="button" data-del-recipe="${escapeHtml(food.id)}" aria-label="Delete ${escapeHtml(food.name)}">${icon('trash', 17)}</button>
        </div>
      </li>`;
  }

  /** An imported recipe whose ingredient is gone: visible only to repair or delete. */
  function brokenRecipeRow(recipe: Recipe): string {
    return `<li class="result result--recipe">
      <button class="result__main" type="button" data-edit-recipe="${escapeHtml(recipe.id)}">
        <span class="result__name">${escapeHtml(recipe.name)}</span>
        <span class="result__meta">An ingredient is missing</span>
        <span class="result__flag">Needs repair</span>
      </button>
      <span class="result__kcal">—</span>
      <div class="result__actions">
        <button class="result__add" type="button" data-edit-recipe="${escapeHtml(recipe.id)}" aria-label="Edit ${escapeHtml(recipe.name)}">${icon('edit', 17)}</button>
        <button class="result__add result__add--del" type="button" data-del-recipe="${escapeHtml(recipe.id)}" aria-label="Delete ${escapeHtml(recipe.name)}">${icon('trash', 17)}</button>
      </div>
    </li>`;
  }

  function listSection(label: string, foods: Food[]): string {
    if (!foods.length) return '';
    return `<p class="section-label">${label}</p><ul class="results">${foods.map(resultRow).join('')}</ul>`;
  }

  function bindResults(): void {
    body.querySelectorAll<HTMLButtonElement>('[data-pick]').forEach((button) => {
      button.addEventListener('click', () => {
        const food = findFood(button.dataset.pick);
        if (!food) return;
        selected = food;
        gramsValue = portionFor(food);
        paintBody();
        paintFooter();
      });
    });
    body.querySelectorAll<HTMLButtonElement>('[data-add]').forEach((button) => {
      button.addEventListener('click', () => {
        const food = findFood(button.dataset.add);
        if (!food) return;
        // One tap uses the portion this food was last logged at.
        addFood(food, portionFor(food));
      });
    });
    body.querySelectorAll<HTMLButtonElement>('[data-edit-recipe]').forEach((button) => {
      button.addEventListener('click', () => openRecipeBuilder(button.dataset.editRecipe));
    });
    body.querySelectorAll<HTMLButtonElement>('[data-trust-recipe]').forEach((button) => {
      button.addEventListener('click', () => {
        const id = button.dataset.trustRecipe ?? '';
        if (!id) return;
        openRecipeTrustSheet(id, () => {
          paintBody();
          paintFooter();
          // openSheet restores focus after onClose, so defer one task before
          // focusing the row that replaced the detached coach button. A
          // timeout is used rather than rAF because background tabs pause rAF.
          window.setTimeout(() => {
            const row = [...body.querySelectorAll<HTMLButtonElement>('[data-pick]')].find(
              (candidate) => candidate.dataset.pick === id
            );
            row?.focus();
          }, 0);
        });
      });
    });
    body.querySelectorAll<HTMLButtonElement>('[data-del-recipe]').forEach((button) => {
      button.addEventListener('click', async () => {
        const id = button.dataset.delRecipe ?? '';
        const recipe = recipeById(id);
        if (!recipe) return;
        const plannedCount = getState().plan.filter((row) => row.recipeId === id).length;
        const ok = await confirmSheet({
          title: 'Delete this recipe?',
          body: `“${escapeHtml(recipe.name)}” will be removed. Meals already logged keep their nutrition.${plannedCount ? ` ${plannedCount} planned ${plannedCount === 1 ? 'meal' : 'meals'} will also be removed.` : ''}`,
          confirm: 'Delete',
          danger: true,
        });
        if (!ok) return;
        removeRecipe(id);
        if (selected?.id === id) {
          selected = null;
          paintFooter();
        }
        paintSub();
        paintBody();
        toast('Recipe deleted');
      });
    });
  }

  function bindNewRecipe(): void {
    body.querySelectorAll<HTMLButtonElement>('[data-new-recipe]').forEach((button) => {
      button.addEventListener('click', () => openRecipeBuilder());
    });
  }

  /** Keep the builder out of entry-editing mode, where its chrome does not belong. */
  function openRecipeBuilder(recipeId?: string): void {
    if (editing) return;
    builder?.open(recipeId);
  }

  function paintBody(): void {
    if (builder?.isOpen()) {
      searchRow.hidden = true;
      return;
    }

    if (scanStart) scanStart.hidden = quickOpen || multi;
    if (quickStart) quickStart.hidden = false;

    if (editing && editingFood) {
      // Editing is a focused task: hide search so a keystroke cannot retarget the entry.
      searchRow.hidden = true;
      const loggedGrams = editing.grams ?? editingFood.sg;
      body.innerHTML = `<p class="section-label">Editing</p>
        <ul class="results"><li class="result is-on">
          <div class="result__main">
            <span class="result__name">${escapeHtml(editing.name)}</span>
            <span class="result__meta">Logged ${formatPortion(loggedGrams, units)} · ${fmtG(editing.p)} P</span>
          </div>
          <span class="result__kcal">${fmtKcal(editing.kcal)}<small>logged</small></span>
        </li></ul>
        <p class="fine fine--dim edit-hint">Adjust the portion or meal below. A changed portion scales these logged values, not the food's current ones.</p>`;
      return;
    }

    if (editing && !editingFood) {
      searchRow.hidden = true;
      body.innerHTML = quickEditMarkup(editing);
      bindQuickEdit(editing);
      return;
    }

    if (quickOpen) {
      searchRow.hidden = true;
      if (selected) {
        selected = null;
        paintFooter();
      }
      body.innerHTML = quickFormMarkup();
      bindQuickForm();
      body.querySelector<HTMLInputElement>('input[name="name"]')?.focus();
      return;
    }

    if (multi) {
      searchRow.hidden = true;
      if (quickStart) quickStart.hidden = true;
      const recents = recentFoods(8);
      body.innerHTML = `<p class="section-label">Select recent foods <button class="linkbtn" type="button" data-multi-cancel>Cancel</button></p>
        <p class="multi-hint">Tap foods to add them together at their default serving. Each one keeps its own nutrition snapshot.</p>
        ${recents.length
          ? `<ul class="results">${recents.map(multiRow).join('')}</ul>`
          : '<div class="empty empty--tight"><p class="empty__body">No recent foods yet. Log one first.</p></div>'}`;
      body.querySelectorAll<HTMLButtonElement>('[data-multi-pick]').forEach((button) => {
        button.addEventListener('click', () => {
          const food = findFood(button.dataset.multiPick);
          if (!food) return;
          if (picked.has(food.id)) picked.delete(food.id);
          else picked.set(food.id, food);
          paintBody();
          paintFooter();
        });
      });
      body.querySelector('[data-multi-cancel]')?.addEventListener('click', cancelMulti);
      return;
    }

    searchRow.hidden = false;
    if (query.trim()) {
      const started = performance.now();
      const results = searchFoods(foodIndex(), query, usageBoosts(), 50);
      recordSearch(performance.now() - started);
      body.innerHTML = results.length
        ? `<ul class="results">${results.map(resultRow).join('')}</ul>`
        : `<div class="empty empty--tight">
             <p class="empty__title">Nothing matches “${escapeHtml(query)}”</p>
             <p class="empty__body">Add it as quick calories — it takes a second.</p>
             <button class="btn btn--primary" type="button" data-quick>Quick add</button>
           </div>`;
      body.querySelector('[data-quick]')?.addEventListener('click', () => {
        quickOpen = true;
        paintBody();
      });
      bindResults();
      return;
    }

    if (category) {
      const isRecipes = category === 'recipes';
      const items = allFoods().filter((food) => food.cat === category);
      const unresolved = isRecipes
        ? getState().recipes.filter((recipe) => !recipeFood(recipe, findFood))
        : [];
      body.innerHTML = `
        <p class="section-label">${CATEGORY_LABEL[category]}
          ${isRecipes ? '<button class="linkbtn" type="button" data-new-recipe>new</button>' : ''}
          <button class="linkbtn" type="button" data-clear-cat>clear</button>
        </p>
        ${
          items.length || unresolved.length
            ? `${items.length ? `<ul class="results">${items
                .map((food) => (isRecipes ? recipeRow(food) : resultRow(food)))
                .join('')}</ul>` : ''}
               ${unresolved.length
                 ? `<p class="section-label">Needs repair</p><ul class="results">${unresolved
                     .map(brokenRecipeRow)
                     .join('')}</ul>`
                 : ''}`
            : isRecipes
              ? `<div class="empty empty--tight">
                   <p class="empty__title">No recipes yet</p>
                   <p class="empty__body">Combine foods once, then log the whole dish in one tap.</p>
                   <button class="btn btn--primary" type="button" data-new-recipe>New recipe</button>
                 </div>`
              : `<p class="fine fine--dim">Nothing here yet.</p>`
        }`;
      body.querySelector('[data-clear-cat]')?.addEventListener('click', () => {
        category = null;
        paintBody();
      });
      bindNewRecipe();
      bindResults();
      return;
    }

    const recents = recentFoods(8);
    const favorites = favoriteFoods();
    const recipes = recipesAsFoods();
    const hasFoods = Boolean(recents.length || favorites.length || recipes.length);
    // The empty state already offers Quick add; one call to action is enough.
    if (quickStart) quickStart.hidden = !hasFoods;
    const browse = `
      <p class="section-label">Browse
        ${hasFoods ? '<button class="linkbtn" type="button" data-new-recipe>New recipe</button>' : ''}
      </p>
      <div class="chips chips--wrap">
        ${CATEGORIES.map(
          (item) => `<button class="chip" type="button" data-cat="${item}">${CATEGORY_LABEL[item]}</button>`
        ).join('')}
      </div>`;

    const recentsSection = recents.length
      ? `<p class="section-label">Recently logged${
          recents.length > 1 ? '<button class="linkbtn" type="button" data-multi-start>Select</button>' : ''
        }</p><ul class="results">${recents.map(resultRow).join('')}</ul>`
      : '';
    body.innerHTML =
      recentsSection +
      (recipes.length
        ? `<p class="section-label">My recipes</p><ul class="results">${recipes
            .slice(0, 3)
            .map(recipeRow)
            .join('')}</ul>`
        : '') +
      listSection('Favourites', favorites.slice(0, 6)) +
      browse;

    if (!hasFoods) {
      body.insertAdjacentHTML(
        'afterbegin',
        `<div class="empty empty--tight">
           <p class="empty__title">Find your first food</p>
           <p class="empty__body">Search the local database, quick add a label, or build a recipe once and log it in one tap.</p>
           <div class="row row--wrap">
             <button class="btn btn--primary" type="button" data-quick>Quick add</button>
             <button class="btn btn--ghost" type="button" data-new-recipe>New recipe</button>
           </div>
         </div>`
      );
      body.querySelector('[data-quick]')?.addEventListener('click', () => {
        quickOpen = true;
        paintBody();
      });
    }

    if (scannedCode) {
      body.insertAdjacentHTML('afterbegin', barcodeNoteMarkup());
      body.querySelector('[data-relink]')?.addEventListener('click', relinkBarcode);
    }

    body.querySelectorAll<HTMLButtonElement>('[data-cat]').forEach((button) => {
      button.addEventListener('click', () => {
        category = button.dataset.cat as FoodCategory;
        if (selected) {
          selected = null;
          paintFooter();
        }
        paintBody();
      });
    });
    body.querySelector('[data-multi-start]')?.addEventListener('click', startMulti);
    bindNewRecipe();
    bindResults();
  }

  /* ------------------------------------------------------------- recipe -- */

  /** Recipe mode owns the sheet chrome; the builder paints its own form. */
  function enterRecipeChrome(existing: boolean): void {
    quickOpen = false;
    selected = null;
    gramsValue = 100;
    if (scanStart) scanStart.hidden = true;
    titleEl.textContent = existing ? 'Edit recipe' : 'New recipe';
    sub.textContent = existing
      ? 'Change an ingredient or serving; the maths follows.'
      : 'Name it, add ingredients, set servings.';
    bar.hidden = true;
    if (quickStart) quickStart.hidden = true;
    dialog.setAttribute('aria-label', existing ? 'Edit recipe' : 'New recipe');
    foot.hidden = true;
    foot.innerHTML = '';
    body.innerHTML = '';
  }

  function restoreSearchChrome(): void {
    titleEl.textContent = editing ? 'Edit entry' : 'Log food';
    bar.hidden = false;
    if (scanStart) scanStart.hidden = false;
    if (quickStart) quickStart.hidden = false;
    dialog.setAttribute('aria-label', editing ? 'Edit food entry' : 'Log food');
    paintSub();
  }

  function exitRecipeChrome(): void {
    restoreSearchChrome();
    paintBody();
    paintFooter();
    input.focus();
  }

  function recipeSaved(food: Food | null, wasEditing: boolean): void {
    restoreSearchChrome();
    query = '';
    input.value = '';
    clearButton.hidden = true;
    // An edit returns to the list it came from; a new recipe goes to the root.
    if (!wasEditing) category = null;
    selected = food;
    gramsValue = food?.sg ?? 100;
    paintBody();
    paintFooter();
    if (options.afterRecipeSaved && food) {
      const after = options.afterRecipeSaved;
      close();
      after(food);
      return;
    }
    foot.querySelector<HTMLElement>('#confirm')?.focus();
  }

  /* --------------------------------------------------------------- quick -- */

  function quickEditMarkup(entry: Entry): string {
    return `
      <form class="quick" id="quick-edit">
        <p class="section-label">${entry.grams ? 'Logged entry' : 'Quick entry'}</p>
        <label class="field field--wide">
          <span class="field__label">Name</span>
          <input class="field__input field__input--text" name="name" type="text" maxlength="60" value="${escapeHtml(entry.name)}" required />
        </label>
        <label class="field">
          <span class="field__label">Calories</span>
          <input class="field__input" name="kcal" type="number" inputmode="numeric" min="0" step="1" value="${Math.round(entry.kcal)}" />
        </label>
        <p class="fine fine--dim">${
          entry.grams
            ? "This entry's food is no longer in your library, so the portion cannot be recalculated. The logged nutrition stays."
            : 'This entry was typed in directly, so it has no portion size.'
        }</p>
        <div class="row row--end">
          <button class="btn btn--ghost btn--danger-text" type="button" data-delete-current>Delete</button>
          <button class="btn btn--primary" type="submit">Save entry</button>
        </div>
      </form>`;
  }

  function bindQuickEdit(entry: Entry): void {
    const form = body.querySelector<HTMLFormElement>('#quick-edit');
    form?.addEventListener('submit', (event) => {
      event.preventDefault();
      const data = new FormData(form);
      const name = String(data.get('name') ?? '').trim();
      const kcalValue = Number(data.get('kcal')) || 0;
      if (!name) return;
      const started = performance.now();
      updateEntry(entry.id, { name, kcal: kcalValue, meal });
      recordLog(performance.now() - started);
      close();
      toast('Entry updated');
    });
    form?.querySelector('[data-delete-current]')?.addEventListener('click', async () => {
      const ok = await confirmSheet({
        title: 'Delete this entry?',
        body: `“${escapeHtml(entry.name)}” will be removed from ${dayLabel(date)}.`,
        confirm: 'Delete',
        danger: true,
      });
      if (!ok) return;
      removeEntry(entry.id);
      close();
      toast('Entry deleted');
    });
  }

  function quickFormMarkup(): string {
    return `
      <form class="quick" id="quick-form" novalidate>
        <div class="quick__head">
          <p class="section-label">Quick calories</p>
          <button class="linkbtn" type="button" data-back>Back to search</button>
        </div>
        <label class="field field--wide">
          <span class="field__label">What was it?</span>
          <input class="field__input field__input--text" name="name" type="text" maxlength="60" autocomplete="off" required placeholder="Restaurant burger" />
        </label>
        <div class="pf__grid">
          <label class="field"><span class="field__label">Calories</span><input class="field__input" name="kcal" type="number" inputmode="numeric" min="0" step="1" placeholder="0" /></label>
          <label class="field"><span class="field__label">Protein g</span><input class="field__input" name="p" type="number" inputmode="decimal" min="0" step="0.1" placeholder="0" /></label>
          <label class="field"><span class="field__label">Carbs g</span><input class="field__input" name="c" type="number" inputmode="decimal" min="0" step="0.1" placeholder="0" /></label>
          <label class="field"><span class="field__label">Fat g</span><input class="field__input" name="f" type="number" inputmode="decimal" min="0" step="0.1" placeholder="0" /></label>
        </div>
        <label class="check"><input type="checkbox" name="save" /> <span>Save this to my foods for next time</span></label>
        <p class="fine fine--dim">Leave calories blank and they will be estimated from the macros.</p>
        <div class="row row--end">
          <button class="btn btn--primary" type="submit">Add to ${MEAL_LABEL[meal].toLowerCase()}</button>
        </div>
      </form>`;
  }

  function bindQuickForm(): void {
    body.querySelector('[data-back]')?.addEventListener('click', () => {
      quickOpen = false;
      paintBody();
    });
    const form = body.querySelector<HTMLFormElement>('#quick-form');
    form?.addEventListener('submit', (event) => {
      event.preventDefault();
      const data = new FormData(form);
      const name = String(data.get('name') ?? '').trim();
      if (!name) {
        form.querySelector<HTMLInputElement>('input[name="name"]')?.focus();
        return;
      }
      const p = Math.max(0, Number(data.get('p')) || 0);
      const c = Math.max(0, Number(data.get('c')) || 0);
      const f = Math.max(0, Number(data.get('f')) || 0);
      let k = Math.max(0, Number(data.get('kcal')) || 0);
      if (!k && (p || c || f)) k = Math.round(p * 4 + c * 4 + f * 9);

      const started = performance.now();
      addQuickEntry({ name, kcal: k, p, c, f }, date, meal, Boolean(data.get('save')));
      recordLog(performance.now() - started);

      paintSub();
      quickOpen = false;
      paintBody();
      toast(`${name} added · ${fmtKcal(k)} kcal`);
    });
  }

  /* ------------------------------------------------------------- portion -- */

  function paintFooter(): void {
    if (multi) {
      const items = [...picked.values()];
      const kcal = items.reduce((sum, food) => sum + scaleFood(food, food.sg).kcal, 0);
      foot.hidden = false;
      foot.innerHTML = `<div class="portion">
        <div class="portion__top">
          <span class="portion__name">${items.length ? `${items.length} ${items.length === 1 ? 'food' : 'foods'} selected` : 'Select recent foods'}</span>
          <span class="portion__kcal">${fmtKcal(kcal)} <small>kcal</small></span>
        </div>
        <p class="fine fine--dim">Default serving each. Add them together to ${MEAL_LABEL[meal].toLowerCase()}; each copy keeps its own snapshot.</p>
        <div class="portion__actions">
          <button class="btn btn--ghost" type="button" id="multi-cancel">Cancel</button>
          <button class="btn btn--primary" type="button" id="multi-confirm" ${items.length ? '' : 'disabled'}>Add ${items.length} to ${MEAL_LABEL[meal].toLowerCase()}</button>
        </div>
      </div>`;
      foot.querySelector('#multi-cancel')?.addEventListener('click', cancelMulti);
      foot.querySelector('#multi-confirm')?.addEventListener('click', addPicked);
      return;
    }

    if (!selected) {
      foot.hidden = true;
      foot.innerHTML = '';
      return;
    }
    foot.hidden = false;
    const preview =
      editing && editing.grams
        ? scaleSnapshot(editing, editing.grams, gramsValue)
        : scaleFood(selected, gramsValue);
    const favorite = isFavorite(selected.id);
    const portionName = editing ? editing.name : selected.name;
    const step = imperial ? '0.1' : '1';
    const inputValue = imperial
      ? (gramsValue / GRAMS_PER_OZ).toFixed(1)
      : String(Math.round(gramsValue));
    const microBits = [
      preview.sugar !== undefined ? `${preview.sugar.toFixed(1)} g sugar` : '',
      preview.satFat !== undefined ? `${preview.satFat.toFixed(1)} g sat fat` : '',
      preview.sodium !== undefined ? `${Math.round(preview.sodium)} mg sodium` : '',
    ].filter(Boolean);
    const today = todayKey();
    const logDays = nextDateKeys(date);
    const selectedDays = logDates.filter((day) => logDays.includes(day));
    const defaultDay = selectedDays.length === 1 && selectedDays[0] === date;
    const confirmText = editing
      ? 'Save entry'
      : selectedDays.length === 0
        ? 'Log'
        : selectedDays.length === 1
          ? `Log to ${
              selectedDays[0] === date && date === today
                ? 'today'
                : dayChipLabel(selectedDays[0], today)
            }`
          : `Log to ${selectedDays.length} days`;
    const dayPicker =
      editing || !selected
        ? ''
        : `<p class="section-label">Log to${
            defaultDay ? '' : '<button class="linkbtn" type="button" data-log-reset>Reset</button>'
          }</p>
           <div class="chips chips--wrap" role="group" aria-label="Log to days">
             ${logDays
               .map((day) => {
                 const on = selectedDays.includes(day);
                 return `<button class="chip ${on ? 'is-on' : ''}" type="button" data-log-date="${day}" aria-pressed="${on}">${dayChipLabel(day, today)}</button>`;
               })
               .join('')}
           </div>
           <p class="fine fine--dim">Each selected day gets the same portion. Future days count in the diary and budgets.</p>`;

    foot.innerHTML = `
      <div class="portion">
        <div class="portion__top">
          <span class="portion__name">${escapeHtml(portionName)}</span>
          <span class="portion__kcal">${fmtKcal(preview.kcal)} <small>kcal</small></span>
        </div>
        ${microBits.length ? `<p class="portion__micros">${microBits.join(' · ')}</p>` : ''}
        <div class="portion__controls">
          ${
            editing && editing.grams
              ? `<button class="chip ${Math.abs(gramsValue - editing.grams) < 0.5 ? 'is-on' : ''}" type="button" data-grams="${editing.grams}">Logged</button>`
              : `<button class="chip ${Math.abs(gramsValue - selected.sg) < 0.5 ? 'is-on' : ''}" type="button" data-grams="${selected.sg}">${escapeHtml(selected.sl)}</button>`
          }
          ${(selected.portions ?? [])
            .slice(0, 2)
            .map(
              (portion) =>
                `<button class="chip ${Math.abs(gramsValue - portion.grams) < 0.5 ? 'is-on' : ''}" type="button" data-grams="${portion.grams}">${escapeHtml(portion.label)}</button>`
            )
            .join('')}
          <button class="chip ${gramsValue === 100 ? 'is-on' : ''}" type="button" data-grams="100">100 g</button>
          <label class="portion__field">
            <input id="grams-input" type="number" inputmode="decimal" min="${imperial ? 0.1 : 1}" max="3000" step="${step}" value="${inputValue}" aria-label="Portion" />
            <span>${imperial ? 'oz' : 'g'}</span>
          </label>
        </div>
        ${dayPicker}
        ${!editing && selectedDays.length === 0 ? '<p class="fine fine--warn">Pick at least one day.</p>' : ''}
        <div class="portion__actions">
          <button class="iconbtn ${favorite ? 'is-on' : ''}" type="button" id="favorite" aria-label="${favorite ? 'Remove favourite' : 'Add favourite'}" aria-pressed="${favorite}">${icon('star')}</button>
          ${editing ? `<button class="iconbtn iconbtn--danger" type="button" id="delete" aria-label="Delete entry">${icon('trash')}</button>` : ''}
          <button class="btn btn--primary" type="button" id="confirm" ${!editing && selectedDays.length === 0 ? 'disabled' : ''}>${confirmText}</button>
        </div>
      </div>`;

    foot.querySelectorAll<HTMLButtonElement>('[data-grams]').forEach((button) => {
      button.addEventListener('click', () => {
        gramsValue = Number(button.dataset.grams);
        paintFooter();
      });
    });

    foot.querySelectorAll<HTMLButtonElement>('[data-log-date]').forEach((button) => {
      button.addEventListener('click', () => {
        const day = button.dataset.logDate ?? '';
        logDates = toggleDate(logDates, day);
        paintFooter();
        foot.querySelector<HTMLButtonElement>(`[data-log-date="${day}"]`)?.focus();
      });
    });

    foot.querySelector('[data-log-reset]')?.addEventListener('click', () => {
      logDates = [date];
      paintFooter();
      foot.querySelector<HTMLElement>('#confirm')?.focus();
    });

    const gramsInput = foot.querySelector<HTMLInputElement>('#grams-input');
    gramsInput?.addEventListener('input', () => {
      const raw = Number(gramsInput.value);
      if (!Number.isFinite(raw) || raw <= 0) return;
      gramsValue = clamp(imperial ? raw * GRAMS_PER_OZ : raw, 1, 3000);
      const previewNode = foot.querySelector<HTMLElement>('.portion__kcal');
      if (previewNode) {
        const kcalNow =
          editing && editing.grams
            ? scaleSnapshot(editing, editing.grams, gramsValue).kcal
            : scaleFood(selected!, gramsValue).kcal;
        previewNode.innerHTML = `${fmtKcal(kcalNow)} <small>kcal</small>`;
      }
      foot.querySelectorAll<HTMLButtonElement>('[data-grams]').forEach((button) => {
        const value = Number(button.dataset.grams);
        button.classList.toggle('is-on', Math.abs(value - gramsValue) < 0.5);
      });
    });

    gramsInput?.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        confirmAdd();
      }
    });

    foot.querySelector('#favorite')?.addEventListener('click', () => {
      const now = toggleFavorite(selected!.id);
      toast(now ? 'Added to favourites' : 'Removed from favourites');
      paintFooter();
    });

    foot.querySelector('#confirm')?.addEventListener('click', confirmAdd);
    foot.querySelector('#delete')?.addEventListener('click', async () => {
      const ok = await confirmSheet({
        title: 'Delete this entry?',
        body: `“${escapeHtml(editing?.name ?? '')}” will be removed from ${dayLabel(date)}.`,
        confirm: 'Delete',
        danger: true,
      });
      if (!ok || !editing) return;
      removeEntry(editing.id);
      close();
      toast('Entry deleted');
    });
  }

  function multiRow(food: Food): string {
    const serving = scaleFood(food, food.sg);
    const on = picked.has(food.id);
    return `<li class="result ${on ? 'is-on' : ''}">
      <button class="result__main" type="button" data-multi-pick="${escapeHtml(food.id)}" aria-pressed="${on}">
        <span class="result__name">${escapeHtml(food.name)}</span>
        <span class="result__meta">${escapeHtml(food.sl)} · ${formatPortion(food.sg, units)} · ${serving.p} P</span>
      </button>
      <span class="result__kcal">${fmtKcal(serving.kcal)}<small>kcal</small></span>
      <button class="result__check" type="button" data-multi-pick="${escapeHtml(food.id)}" aria-label="${on ? 'Remove' : 'Select'} ${escapeHtml(food.name)}" aria-pressed="${on}">${icon(on ? 'check' : 'plus', 18)}</button>
    </li>`;
  }

  function startMulti(): void {
    if (recentFoods(8).length < 2) return;
    multi = true;
    picked.clear();
    selected = null;
    quickOpen = false;
    query = '';
    input.value = '';
    clearButton.hidden = true;
    category = null;
    if (quickStart) quickStart.hidden = true;
    titleEl.textContent = 'Multi-add';
    sub.textContent = `${dayLabel(date)} · select recent foods`;
    dialog.setAttribute('aria-label', 'Multi-add foods');
    paintBody();
    paintFooter();
  }

  function cancelMulti(): void {
    if (!multi) return;
    multi = false;
    picked.clear();
    restoreSearchChrome();
    paintBody();
    paintFooter();
    input.focus();
  }

  function addPicked(): void {
    const items = [...picked.values()];
    if (!items.length) return;
    const started = performance.now();
    const added = addFoodsToDiary(
      items.map((food) => ({ food, grams: food.sg })),
      date,
      meal
    );
    if (!added.length) return;
    recordLog(performance.now() - started);
    const kcal = added.reduce((sum, entry) => sum + entry.kcal, 0);
    multi = false;
    picked.clear();
    restoreSearchChrome();
    paintSub();
    paintBody();
    paintFooter();
    toast(`${added.length} ${added.length === 1 ? 'food' : 'foods'} added · ${fmtKcal(kcal)} kcal`, {
      label: 'Undo',
      run: () => {
        removeEntries(added.map((entry) => entry.id));
        toast('Multi-add undone');
      },
    });
  }

  function barcodeNoteMarkup(): string {
    if (!scannedCode) return '';
    return `<div class="barcode-note">
      ${icon('barcode', 15)}
      <span class="barcode-note__code">${barcodeLabel(scannedCode)}</span>
      <button class="linkbtn" type="button" data-relink>Change link</button>
    </div>`;
  }

  function relinkBarcode(): void {
    if (!scannedCode) return;
    openBarcodeLinkSheet({
      code: scannedCode,
      onLinked: (food) => {
        selected = food;
        gramsValue = portionFor(food);
        paintBody();
        paintFooter();
        requestAnimationFrame(() => foot.querySelector<HTMLElement>('#confirm')?.focus());
      },
    });
  }

  /** A scan returns here: select the food and leave the portion footer open. */
  function useScannedFood(foodId: string, code?: string): void {
    // Uses the remembered portion, like picking the food from a list.
    const food = findFood(foodId);
    if (!food) return;
    scannedCode = code ?? scannedCode;
    multi = false;
    picked.clear();
    quickOpen = false;
    query = '';
    input.value = '';
    clearButton.hidden = true;
    category = null;
    selected = food;
    gramsValue = portionFor(food);
    restoreSearchChrome();
    paintBody();
    paintFooter();
    requestAnimationFrame(() => foot.querySelector<HTMLElement>('#confirm')?.focus());
  }

  function addFood(food: Food, amount: number): void {
    const started = performance.now();
    addEntryFromFood(food, amount, date, meal);
    recordLog(performance.now() - started);
    paintSub();
    toast(`${food.name} · ${fmtKcal(scaleFood(food, amount).kcal)} kcal`);
  }

  function confirmAdd(): void {
    if (!selected) return;
    if (editing) {
      const started = performance.now();
      const patch: { meal: Meal; grams?: number } = { meal };
      // An untouched portion saves nothing new; never re-price the snapshot.
      if (editing.grams !== undefined && Math.round(gramsValue) !== editing.grams) {
        patch.grams = gramsValue;
      }
      updateEntry(editing.id, patch);
      recordLog(performance.now() - started);
      close();
      toast('Entry updated');
      return;
    }
    if (!logDates.length) return;
    const started = performance.now();
    const added = logFoodToDates(selected, gramsValue, meal, logDates);
    if (!added.length) return;
    recordLog(performance.now() - started);
    const days = added.length;
    close();
    toast(days === 1 ? 'Logged' : `Logged to ${days} days`, {
      label: 'Undo',
      run: () => {
        removeEntries(added.map((entry) => entry.id));
        toast('Log undone');
      },
    });
  }

  input.addEventListener('input', () => {
    query = input.value;
    category = null;
    clearButton.hidden = !query;
    // A changed query invalidates any previous pick: never log the old food.
    if (selected) {
      selected = null;
      paintFooter();
    }
    paintBody();
  });

  clearButton.addEventListener('click', () => {
    query = '';
    input.value = '';
    clearButton.hidden = true;
    if (selected) {
      selected = null;
      paintFooter();
    }
    input.focus();
    paintBody();
  });

  input.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    if (selected) {
      confirmAdd();
      return;
    }
    const top = searchFoods(foodIndex(), query, usageBoosts(), 1)[0];
    if (top) addFood(top, top.sg);
  });

  quickStart?.addEventListener('click', () => {
    quickOpen = true;
    paintBody();
  });

  scanStart?.addEventListener('click', () => {
    openScanSheet({ onFood: useScannedFood });
  });

  paintSub();
  paintMeals();
  paintBody();
  paintFooter();
  if (options.newRecipe && !editing) openRecipeBuilder();
  else if (!editing) {
    if (selected) foot.querySelector<HTMLElement>('#confirm')?.focus();
    else input.focus();
  }
}