import { escapeHtml } from '../../lib/format';
import {
  HealthImportError,
  MAX_HEALTH_FILE_BYTES,
  MAX_HEALTH_ROWS,
  parseHealthCsv,
  planHealthImport,
  type HealthApplyRow,
  type HealthImportPlan,
  type VitalValues,
} from '../../lib/health-import';
import { applyHealthImport, getState } from '../../lib/store';
import { icon, must, openSheet, toast } from '../dom';

function blank(value: number): string {
  return value === 1 ? '' : 's';
}

function summaryText(values: VitalValues): string {
  const parts: string[] = [];
  if (values.bodyFat !== undefined) parts.push(`Body fat ${values.bodyFat.toFixed(1)}%`);
  if (values.restingHr !== undefined) parts.push(`Resting HR ${values.restingHr} bpm`);
  if (values.systolic !== undefined && values.diastolic !== undefined) {
    parts.push(`BP ${values.systolic}/${values.diastolic} mmHg`);
  }
  if (values.sleepHours !== undefined) parts.push(`Sleep ${values.sleepHours.toFixed(1)} h`);
  if (values.glucose !== undefined) parts.push(`Glucose ${values.glucose} mg/dL`);
  if (values.ketones !== undefined) parts.push(`Ketones ${values.ketones.toFixed(1)} mmol/L`);
  return parts.join(' · ');
}

function rowSummary(row: HealthApplyRow): string {
  const parts: string[] = [];
  if (row.weightKg !== undefined) parts.push(`Weight ${row.weightKg.toFixed(1)} kg`);
  if (row.vitals) {
    const vitals = summaryText(row.vitals);
    if (vitals) parts.push(vitals);
  }
  return parts.join(' · ');
}

/**
 * Import weight and vitals from a local health CSV file. Values already in
 * the diary are kept; only empty fields are filled. Nothing is uploaded and
 * no wearable or health store is connected.
 */
export function openHealthImportSheet(options: { onImported?: () => void } = {}): void {
  let plan: HealthImportPlan | null = null;

  const { panel, close } = openSheet({
    label: 'Import health CSV',
    className: 'sheet--import',
  });

  panel.innerHTML = `
    <header class="sheet__head">
      <div class="sheet__headtext">
        <h2 class="sheet__title">Import health data</h2>
        <p class="sheet__sub">Weight and vitals from a local CSV file</p>
      </div>
      <button class="iconbtn" type="button" data-close aria-label="Close">${icon('close')}</button>
    </header>
    <div class="sheet__body">
      <p class="sheet__copy">Bring weight and vitals from a health app export or spreadsheet. Fuel reads the file on this device; nothing is uploaded and no wearable is connected. Existing values are kept: an existing weigh-in is skipped, and a vital fills only an empty field on that date.</p>
      <label class="field field--wide">
        <span class="field__label">CSV file</span>
        <input class="field__input" id="health-file" type="file" accept=".csv,text/csv" />
      </label>
      <div class="notice">
        <p class="notice__title">Accepted columns</p>
        <p class="notice__body">Required: <b>date</b> (YYYY-MM-DD). Any of: weight_kg or weight_lb, body_fat_pct, resting_hr, systolic, diastolic, sleep_hours, glucose_mg_dl, ketones_mmol_l. A generic weight column is read as kg. Units: weight kg or lb, body fat %, resting HR bpm, blood pressure mmHg, sleep hours, glucose mg/dL, ketones mmol/L. Blood pressure needs both values. One row per date is enough; repeated values for the same date in one file are skipped after the first.</p>
      </div>
      <p class="fine fine--dim">Up to ${MAX_HEALTH_ROWS} rows and 2 MB. Zero ketones is kept as a real value. Nothing is imported until you choose Import below.</p>
      <div id="health-status" aria-live="polite">
        <p class="fine fine--dim">The file stays on this device.</p>
      </div>
    </div>
    <footer class="sheet__foot" id="health-foot" hidden>
      <button class="btn btn--primary btn--block" type="button" id="health-import" disabled>Import health data</button>
    </footer>`;

  const input = must<HTMLInputElement>(panel, '#health-file');
  const status = must<HTMLElement>(panel, '#health-status');
  const foot = must<HTMLElement>(panel, '#health-foot');
  const importButton = must<HTMLButtonElement>(panel, '#health-import');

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

  const paintPreview = (next: HealthImportPlan): void => {
    plan = next;
    const ready = next.apply.length;
    const rejected = next.rejected.length;
    const keptCount = next.skippedWeights + next.skippedVitals - next.duplicateValues;

    const preview = next.apply
      .slice(0, 5)
      .map(
        (row) => `<li class="item">
          <div class="item__main item__main--static">
            <span class="item__name">${escapeHtml(row.date)}</span>
            <span class="item__sub">${escapeHtml(rowSummary(row))}</span>
          </div>
        </li>`
      )
      .join('');
    const rejectedPreview = next.rejected
      .slice(0, 4)
      .map(
        (entry) => `<li class="item">
          <div class="item__main item__main--static">
            <span class="item__name">${entry.date ? escapeHtml(entry.date) : 'Unnamed date'}</span>
            <span class="item__sub">Line ${entry.line} · ${escapeHtml(entry.reason)}</span>
          </div>
        </li>`
      )
      .join('');
    const keptPreview = next.keptExisting
      .slice(0, 3)
      .map(
        (entry) => `<li class="item">
          <div class="item__main item__main--static">
            <span class="item__name">${escapeHtml(entry.date)}</span>
            <span class="item__sub">Kept existing: ${escapeHtml(entry.fields.join(', '))}</span>
          </div>
        </li>`
      )
      .join('');

    status.innerHTML = `
      <ul class="import-counts">
        <li><b>${ready}</b><span>${ready === 1 ? 'date' : 'dates'} ready</span></li>
        <li><b>${next.addedWeights}</b><span>weigh-in${blank(next.addedWeights)}</span></li>
        <li><b>${next.addedVitals}</b><span>vital value${blank(next.addedVitals)}</span></li>
        <li><b>${rejected}</b><span>${rejected === 1 ? 'row' : 'rows'} skipped</span></li>
      </ul>
      ${
        ready
          ? ''
          : `<div class="notice">
               <p class="notice__title">No new health data to import</p>
               <p class="notice__body">Every valid value is already recorded or repeats a date in this file. Existing data was kept.</p>
             </div>`
      }
      ${
        keptCount || next.duplicateValues
          ? `<p class="fine">${keptCount ? `${keptCount} existing ${keptCount === 1 ? 'value was' : 'values were'} kept` : ''}${
              keptCount && next.duplicateValues ? ' · ' : ''
            }${
              next.duplicateValues
                ? `${next.duplicateValues} repeated ${next.duplicateValues === 1 ? 'value was' : 'values were'} skipped`
                : ''
            }.</p>`
          : ''
      }
      ${ready ? `<ul class="items">${preview}</ul>` : ''}
      ${
        ready > 5
          ? `<p class="fine fine--dim">Plus ${ready - 5} more ${ready - 5 === 1 ? 'date' : 'dates'}.</p>`
          : ''
      }
      ${
        keptPreview
          ? `<p class="section-label">Existing values kept</p><ul class="items">${keptPreview}</ul>${
              next.keptExisting.length > 3
                ? `<p class="fine fine--dim">Plus ${next.keptExisting.length - 3} more ${next.keptExisting.length - 3 === 1 ? 'date' : 'dates'}.</p>`
                : ''
            }`
          : ''
      }
      ${
        rejectedPreview
          ? `<p class="section-label">Rows that could not be used</p><ul class="items">${rejectedPreview}</ul>${
              rejected > 4
                ? `<p class="fine fine--dim">Plus ${rejected - 4} more ${rejected - 4 === 1 ? 'row' : 'rows'}.</p>`
                : ''
            }`
          : ''
      }
      ${
        ready
          ? `<p class="fine fine--dim">${next.rows} valid ${next.rows === 1 ? 'row' : 'rows'} read from ${next.total} in the file. Importing writes weigh-ins and merges vitals into empty fields only.</p>`
          : ''
      }`;

    foot.hidden = ready === 0;
    importButton.disabled = ready === 0;
    importButton.textContent = ready
      ? `Import ${ready} ${ready === 1 ? 'date' : 'dates'}`
      : 'Import health data';
  };

  input.addEventListener('change', () => {
    const file = input.files?.[0];
    if (!file) return;
    // Allow choosing the same file again after correcting it outside Fuel.
    input.value = '';
    if (file.size > MAX_HEALTH_FILE_BYTES) {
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
        if (typeof reader.result !== 'string') throw new HealthImportError('empty');
        const parsed = parseHealthCsv(reader.result, { byteLength: file.size });
        paintPreview(
          planHealthImport(parsed, {
            weights: getState().weights,
            vitals: getState().vitals,
          })
        );
      } catch (error) {
        paintError(
          error instanceof HealthImportError
            ? error.message
            : 'That file is not a health CSV Fuel can read.'
        );
      }
    };
    reader.readAsText(file);
  });

  importButton.addEventListener('click', () => {
    if (!plan || !plan.apply.length) return;
    const applied = plan;
    const added = applyHealthImport(applied.apply);
    const parts: string[] = [];
    if (added.weights) {
      parts.push(`${added.weights} weigh-in${blank(added.weights)}`);
    }
    if (added.vitals) {
      parts.push(`${added.vitals} vital value${blank(added.vitals)}`);
    }
    const kept = applied.skippedWeights + applied.skippedVitals;
    close();
    toast(
      parts.length
        ? `Imported ${parts.join(' and ')}${kept ? ` · ${kept} existing or repeated value${blank(kept)} kept` : ''}`
        : 'No new health data to import'
    );
    options.onImported?.();
  });
}
