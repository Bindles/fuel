import { escapeHtml } from '../../lib/format';
import {
  MAX_RECIPE_FILE_BYTES,
  MAX_RECIPE_IMPORT,
  MAX_RECIPE_INGREDIENT_ROWS,
  MAX_IMPORT_INGREDIENTS,
  parseRecipeFile,
  planRecipeImport,
  RecipeImportError,
  type ImportedRecipe,
  type RecipeImportPlan,
} from '../../lib/recipe-import';
import { getState, importRecipes, recipeImportFoods } from '../../lib/store';
import { icon, must, openSheet, toast } from '../dom';

function blank(value: number): string {
  return value === 1 ? '' : 's';
}

function rowLabel(plan: Pick<RecipeImportPlan, 'format'>, line: number): string {
  return `${plan.format === 'csv' ? 'Line' : 'Item'} ${line}`;
}

/**
 * Import recipes from a local CSV or JSON file. The file is read on this
 * device; nothing is uploaded, fetched or looked up online.
 */
export function openRecipeImportSheet(options: { onImported?: () => void } = {}): void {
  let plan: RecipeImportPlan | null = null;

  const { panel, close } = openSheet({
    label: 'Import recipes',
    className: 'sheet--import',
  });

  panel.innerHTML = `
    <header class="sheet__head">
      <div class="sheet__headtext">
        <h2 class="sheet__title">Import recipes</h2>
        <p class="sheet__sub">Recipes from a local CSV or JSON file</p>
      </div>
      <button class="iconbtn" type="button" data-close aria-label="Close">${icon('close')}</button>
    </header>
    <div class="sheet__body">
      <p class="sheet__copy">Add recipes made from your local foods. Fuel reads the file on this device and does not upload it or fetch a web page. Each ingredient must match a starter food or one of your custom foods by id or exact name; recipes never contain other recipes. Nutrition is worked out from the ingredients, never typed in.</p>
      <label class="field field--wide">
        <span class="field__label">CSV or JSON file</span>
        <input class="field__input" id="recipe-file" type="file" accept=".csv,.json,text/csv,application/json" />
      </label>
      <div class="notice">
        <p class="notice__title">Accepted formats</p>
        <p class="notice__body">CSV columns: <b>recipe, servings, ingredient (or food_id), grams</b>, with one row per ingredient; rows with the same recipe name are grouped. JSON: an array or { "recipes": [...] } of { "name", "servings", "ingredients": [{ "foodId" or "food", "grams" }] }. Servings default to 1. Up to ${MAX_RECIPE_IMPORT.toLocaleString('en-US')} recipes, ${MAX_IMPORT_INGREDIENTS} ingredients each, ${MAX_RECIPE_INGREDIENT_ROWS.toLocaleString('en-US')} CSV rows and 2 MB.</p>
      </div>
      <p class="fine fine--dim">Ingredients that match no local food, rows with bad grams or servings, and recipes whose names already exist are skipped and listed. A file may repeat a name; each recipe imports. Existing recipes are never changed. Export recipes from Settings to get a file other devices can import.</p>
      <div id="recipe-status" aria-live="polite">
        <p class="fine fine--dim">The file stays on this device. Nothing is imported until you choose Import recipes below.</p>
      </div>
    </div>
    <footer class="sheet__foot" id="recipe-foot" hidden>
      <button class="btn btn--primary btn--block" type="button" id="recipe-import" disabled>Import recipes</button>
    </footer>`;

  const input = must<HTMLInputElement>(panel, '#recipe-file');
  const status = must<HTMLElement>(panel, '#recipe-status');
  const foot = must<HTMLElement>(panel, '#recipe-foot');
  const importButton = must<HTMLButtonElement>(panel, '#recipe-import');

  const paintError = (message: string): void => {
    plan = null;
    foot.hidden = true;
    importButton.disabled = true;
    status.innerHTML = `
      <div class="notice">
        <p class="notice__title">Could not import that file</p>
        <p class="notice__body">${escapeHtml(message)}</p>
      </div>
      <p class="fine fine--dim">Check the format above, then choose the file again.</p>`;
  };

  const readyItem = (recipe: ImportedRecipe): string => {
    const count = recipe.ingredients.length;
    const meta = `${count} ingredient${blank(count)} · ${recipe.grams.toLocaleString('en-US')} g · serves ${recipe.servings}`;
    return `<li class="item">
      <div class="item__main item__main--static">
        <span class="item__name">${escapeHtml(recipe.name)}</span>
        <span class="item__sub">${escapeHtml(meta)}</span>
      </div>
    </li>`;
  };

  const previewList = (items: string[], shown: number, total: number, noun: string): string => {
    if (!items.length) return '';
    const list = `<ul class="items">${items.slice(0, shown).join('')}</ul>`;
    return total > shown
      ? `${list}<p class="fine fine--dim">Plus ${total - shown} more ${total - shown === 1 ? noun : `${noun}s`}.</p>`
      : list;
  };

  const paintPreview = (next: RecipeImportPlan): void => {
    plan = next;
    const readyCount = next.ready.length;
    const duplicateCount = next.duplicates.length;
    const skippedRecipeCount = next.rejectedRecipes.length;
    const skippedRowCount = next.rejectedRows.length;
    const skippedTotal = skippedRecipeCount + skippedRowCount;
    const unit = next.format === 'json' ? 'item' : 'row';
    const skippedRows = [next.rejectedRecipes, next.rejectedRows]
      .flat()
      .sort((a, b) => a.line - b.line);

    const preview = previewList(next.ready.map(readyItem), 5, readyCount, 'recipe');
    const duplicatePreview = previewList(
      next.duplicates.map(
        (entry) => `<li class="item">
          <div class="item__main item__main--static">
            <span class="item__name">${escapeHtml(entry.name)}</span>
            <span class="item__sub">${rowLabel(next, entry.line)} · ${escapeHtml(entry.reason)}</span>
          </div>
        </li>`
      ),
      3,
      duplicateCount,
      'duplicate'
    );
    const rejectedPreview = previewList(
      skippedRows.map(
        (entry) => `<li class="item">
          <div class="item__main item__main--static">
            <span class="item__name">${entry.name ? escapeHtml(entry.name) : 'Unnamed recipe'}</span>
            <span class="item__sub">${rowLabel(next, entry.line)} · ${escapeHtml(entry.reason)}</span>
          </div>
        </li>`
      ),
      4,
      skippedTotal,
      `skipped ${unit}`
    );

    const noReady = readyCount
      ? ''
      : `<div class="notice">
          <p class="notice__title">No new recipes to import</p>
          <p class="notice__body">Every valid recipe is already in your recipes, its name exists, or no ingredient matched a local food. Choose another file or fix the listed rows.</p>
        </div>`;

    status.innerHTML = `
      <ul class="import-counts">
        <li><b>${readyCount}</b><span>${readyCount === 1 ? 'recipe' : 'recipes'} ready</span></li>
        <li><b>${duplicateCount}</b><span>duplicate${blank(duplicateCount)}</span></li>
        <li><b>${skippedRecipeCount}</b><span>recipe${blank(skippedRecipeCount)} skipped</span></li>
        <li><b>${skippedRowCount}</b><span>${unit}${blank(skippedRowCount)} skipped</span></li>
        <li><b>${next.total}</b><span>${next.format === 'json' ? (next.total === 1 ? 'recipe' : 'recipes') : next.total === 1 ? 'row' : 'rows'} in file</span></li>
      </ul>
      ${noReady}
      ${preview}
      ${
        duplicatePreview
          ? `<p class="section-label">Skipped duplicates</p>${duplicatePreview}`
          : ''
      }
      ${
        rejectedPreview
          ? `<p class="section-label">${next.format === 'json' ? 'Recipes and ingredients that could not be used' : 'Recipes and rows that could not be used'}</p>${rejectedPreview}`
          : ''
      }
      ${
        readyCount
          ? `<p class="fine fine--dim">Ready recipes will be added with the ingredients shown. They start as not coach-checked until you confirm them.</p>`
          : ''
      }`;

    foot.hidden = readyCount === 0;
    importButton.disabled = readyCount === 0;
    importButton.textContent = readyCount
      ? `Import ${readyCount} ${readyCount === 1 ? 'recipe' : 'recipes'}`
      : 'Import recipes';
  };

  input.addEventListener('change', () => {
    const file = input.files?.[0];
    if (!file) return;
    // Let the user choose the same file again after fixing it outside Fuel.
    input.value = '';
    if (file.size > MAX_RECIPE_FILE_BYTES) {
      paintError('That file is larger than 2 MB. Split it into smaller files and try again.');
      return;
    }
    plan = null;
    foot.hidden = true;
    importButton.disabled = true;
    status.innerHTML = '<p class="fine fine--dim">Reading the file…</p>';
    const reader = new FileReader();
    reader.onerror = () => paintError('Fuel could not read that file. Try again.');
    reader.onabort = () => paintError('The read was cancelled.');
    reader.onload = () => {
      try {
        if (typeof reader.result !== 'string') throw new RecipeImportError('empty');
        const parsed = parseRecipeFile(reader.result, {
          byteLength: file.size,
          filename: file.name,
        });
        paintPreview(
          planRecipeImport(parsed, {
            foods: recipeImportFoods(),
            existingRecipes: getState().recipes,
          })
        );
      } catch (error) {
        paintError(
          error instanceof RecipeImportError
            ? error.message
            : 'That file is not a recipe CSV or JSON list Fuel can read.'
        );
      }
    };
    reader.readAsText(file);
  });

  importButton.addEventListener('click', () => {
    if (!plan || !plan.ready.length) return;
    const ready = plan.ready;
    const { added } = importRecipes(
      ready.map((recipe) => ({
        name: recipe.name,
        servings: recipe.servings,
        ingredients: recipe.ingredients,
      }))
    );
    const skipped =
      plan.duplicates.length +
      plan.rejectedRecipes.length +
      plan.rejectedRows.length +
      (ready.length - added);
    close();
    toast(
      added
        ? `${added} ${added === 1 ? 'recipe' : 'recipes'} imported${skipped ? ` · ${skipped} skipped` : ''}`
        : 'No new recipes imported'
    );
    options.onImported?.();
  });
}
