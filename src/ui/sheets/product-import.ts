import { escapeHtml, kcal as fmtKcal } from '../../lib/format';
import {
  MAX_PRODUCT_FILE_BYTES,
  MAX_PRODUCT_ROWS,
  parseProductFile,
  planProductImport,
  ProductImportError,
  type ImportedProduct,
  type ProductImportPlan,
} from '../../lib/product-import';
import { EXTRA_MICRO_KEYS, EXTRA_MICRO_META } from '../../lib/nutrition';
import { getState, importCustomFoods } from '../../lib/store';
import { icon, must, openSheet, toast } from '../dom';

/** Column summary built from the shared nutrient table so the copy cannot drift. */
function microColumnsText(): string {
  return EXTRA_MICRO_KEYS.map((key) => {
    const meta = EXTRA_MICRO_META[key];
    return `${meta.label.replace(/ \(B\d\)$/, '')} (${meta.unit})`;
  }).join(', ');
}

function blank(value: number): string {
  return value === 1 ? '' : 's';
}

function rowLabel(plan: Pick<ProductImportPlan, 'format'>, line: number): string {
  return `${plan.format === 'csv' ? 'Line' : 'Item'} ${line}`;
}

/**
 * Import packaged foods or menu items as custom foods from a local CSV or
 * JSON file. The file is read on this device; nothing is uploaded or looked up.
 */
export function openProductImportSheet(options: { onImported?: () => void } = {}): void {
  let plan: ProductImportPlan | null = null;

  const { panel, close } = openSheet({
    label: 'Import products',
    className: 'sheet--import',
  });

  panel.innerHTML = `
    <header class="sheet__head">
      <div class="sheet__headtext">
        <h2 class="sheet__title">Import products</h2>
        <p class="sheet__sub">Custom foods from a local CSV or JSON file</p>
      </div>
      <button class="iconbtn" type="button" data-close aria-label="Close">${icon('close')}</button>
    </header>
    <div class="sheet__body">
      <p class="sheet__copy">Add packaged foods or menu items as custom foods. Fuel reads the file on this device and does not upload it or look anything up online. Every value is listed per serving and is saved per 100 g, like every other food.</p>
      <label class="field field--wide">
        <span class="field__label">CSV or JSON file</span>
        <input class="field__input" id="product-file" type="file" accept=".csv,.json,text/csv,application/json" />
      </label>
      <div class="notice">
        <p class="notice__title">Accepted columns</p>
        <p class="notice__body">Required: <b>name, kcal, protein, carbs, fat</b>. Optional: brand, barcode, serving_grams (default 100), serving_label, fiber (default 0), sugar, sat_fat, sodium, plus ${EXTRA_MICRO_KEYS.length} extra vitamins and minerals: ${microColumnsText()}. Values are per serving; weights are in g. Nutrient columns use the unit in brackets; a bare column name uses that unit. A kJ energy value is converted to kcal. Fuel converts every value to per 100 g using serving_grams.</p>
      </div>
      <p class="fine fine--dim">CSV needs a header row. JSON accepts an array of objects or { "products": [...] } with the same field names. Keep barcodes as strings in JSON so leading zeros stay. Up to ${MAX_PRODUCT_ROWS} rows and 2 MB. A barcode must pass its GTIN check digit. Duplicate barcodes, and custom foods with the same name and serving size, are skipped; starter foods are never overwritten.</p>
      <div id="product-status" aria-live="polite">
        <p class="fine fine--dim">The file stays on this device. Nothing is imported until you choose Import products below.</p>
      </div>
    </div>
    <footer class="sheet__foot" id="product-foot" hidden>
      <button class="btn btn--primary btn--block" type="button" id="product-import" disabled>Import products</button>
    </footer>`;

  const input = must<HTMLInputElement>(panel, '#product-file');
  const status = must<HTMLElement>(panel, '#product-status');
  const foot = must<HTMLElement>(panel, '#product-foot');
  const importButton = must<HTMLButtonElement>(panel, '#product-import');

  const paintError = (message: string): void => {
    plan = null;
    foot.hidden = true;
    importButton.disabled = true;
    status.innerHTML = `
      <div class="notice">
        <p class="notice__title">Could not import that file</p>
        <p class="notice__body">${escapeHtml(message)}</p>
      </div>
      <p class="fine fine--dim">Check the columns and values above, then choose the file again.</p>`;
  };

  const readyItem = (product: ImportedProduct): string => {
    const grams = `${product.servingGrams} g`;
    const meta = [
      escapeHtml(product.servingLabel === grams ? grams : `${product.servingLabel} · ${grams}`),
      product.code ? escapeHtml(product.code) : '',
    ]
      .filter(Boolean)
      .join(' · ');
    return `<li class="item">
      <div class="item__main item__main--static">
        <span class="item__name">${escapeHtml(product.name)}</span>
        <span class="item__sub">${meta}</span>
      </div>
      <span class="item__kcal">${fmtKcal(product.servingKcal)} <small>kcal</small></span>
    </li>`;
  };

  const previewList = (items: string[], shown: number, total: number, noun: string): string => {
    if (!items.length) return '';
    const list = `<ul class="items">${items.slice(0, shown).join('')}</ul>`;
    return total > shown
      ? `${list}<p class="fine fine--dim">Plus ${total - shown} more ${total - shown === 1 ? noun : `${noun}s`}.</p>`
      : list;
  };

  const paintPreview = (next: ProductImportPlan): void => {
    plan = next;
    const readyCount = next.ready.length;
    const duplicateCount = next.duplicates.length;
    const rejectedCount = next.rejected.length;

    const preview = previewList(next.ready.map(readyItem), 5, readyCount, 'product');
    const duplicatePreview = previewList(
      next.duplicates.map(
        (entry) => `<li class="item">
          <div class="item__main item__main--static">
            <span class="item__name">${escapeHtml(entry.product.name)}</span>
            <span class="item__sub">${rowLabel(next, entry.product.line)} · ${escapeHtml(entry.reason)}</span>
          </div>
        </li>`
      ),
      3,
      duplicateCount,
      'duplicate'
    );
    const rejectedPreview = previewList(
      next.rejected.map(
        (entry) => `<li class="item">
          <div class="item__main item__main--static">
            <span class="item__name">${entry.name ? escapeHtml(entry.name) : 'Unnamed row'}</span>
            <span class="item__sub">${rowLabel(next, entry.line)} · ${escapeHtml(entry.reason)}</span>
          </div>
        </li>`
      ),
      4,
      rejectedCount,
      'skipped row'
    );

    const noReady = readyCount
      ? ''
      : `<div class="notice">
          <p class="notice__title">No new products to import</p>
          <p class="notice__body">Every valid row is already in your foods or repeats a row in this file. Choose another file or fix the listed rows.</p>
        </div>`;

    status.innerHTML = `
      <ul class="import-counts">
        <li><b>${readyCount}</b><span>${readyCount === 1 ? 'product' : 'products'} ready</span></li>
        <li><b>${duplicateCount}</b><span>duplicate${blank(duplicateCount)}</span></li>
        <li><b>${rejectedCount}</b><span>${rejectedCount === 1 ? 'row' : 'rows'} skipped</span></li>
        <li><b>${next.total}</b><span>${next.total === 1 ? 'row' : 'rows'} in file</span></li>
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
          ? `<p class="section-label">Rows that could not be used</p>${rejectedPreview}`
          : ''
      }
      ${
        readyCount
          ? `<p class="fine fine--dim">Ready rows will be added as custom foods with the serving sizes shown. Existing foods and barcodes are not changed.</p>`
          : ''
      }`;

    foot.hidden = readyCount === 0;
    importButton.disabled = readyCount === 0;
    importButton.textContent = readyCount
      ? `Import ${readyCount} ${readyCount === 1 ? 'product' : 'products'}`
      : 'Import products';
  };

  input.addEventListener('change', () => {
    const file = input.files?.[0];
    if (!file) return;
    // Let the user choose the same file again after fixing it outside Fuel.
    input.value = '';
    if (file.size > MAX_PRODUCT_FILE_BYTES) {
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
        if (typeof reader.result !== 'string') throw new ProductImportError('empty');
        const parsed = parseProductFile(reader.result, {
          byteLength: file.size,
          filename: file.name,
        });
        paintPreview(
          planProductImport(parsed, {
            customFoods: getState().customFoods,
            barcodes: getState().barcodes,
          })
        );
      } catch (error) {
        paintError(
          error instanceof ProductImportError
            ? error.message
            : 'That file is not a product CSV or JSON list Fuel can read.'
        );
      }
    };
    reader.readAsText(file);
  });

  importButton.addEventListener('click', () => {
    if (!plan || !plan.ready.length) return;
    const ready = plan.ready;
    const skipped = plan.duplicates.length + plan.rejected.length;
    const { linked } = importCustomFoods(
      ready.map((product) => ({ input: product.input, code: product.code }))
    );
    close();
    toast(
      `${ready.length} ${ready.length === 1 ? 'product' : 'products'} imported${
        linked ? ` · ${linked} barcode${blank(linked)} linked` : ''
      }${skipped ? ` · ${skipped} skipped` : ''}`
    );
    options.onImported?.();
  });
}
