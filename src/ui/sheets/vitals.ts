import { dayLabel, monthDay, todayKey } from '../../lib/date';
import { escapeHtml } from '../../lib/format';
import {
  removeVitals,
  saveVitals,
  VITAL_RANGES,
  vitalsFor,
  vitalsSorted,
  type VitalKey,
  type VitalLog,
} from '../../lib/store';
import {
  formatVital,
  hasVital,
  parseVitalInput,
  vitalLabel,
  vitalUnit,
  VITAL_GROUPS,
} from '../../lib/vital-format';
import { confirmSheet, icon, must, openSheet, toast } from '../dom';

const FIELD_KEYS: VitalKey[] = VITAL_GROUPS.flatMap((group) => group.keys);

function display(key: VitalKey, value: number | undefined): string {
  if (!hasVital(value, key === 'ketones')) return '';
  return key === 'bodyFat' || key === 'sleepHours' || key === 'ketones'
    ? value.toFixed(1)
    : String(Math.round(value));
}

/** One compact line for the recent check-ins list. */
function summary(log: VitalLog): string {
  const parts: string[] = [];
  const bodyFat = log.bodyFat;
  const restingHr = log.restingHr;
  const systolic = log.systolic;
  const diastolic = log.diastolic;
  const sleepHours = log.sleepHours;
  const glucose = log.glucose;
  const ketones = log.ketones;
  if (hasVital(bodyFat)) parts.push(`Body fat ${formatVital('bodyFat', bodyFat)}`);
  if (hasVital(restingHr)) parts.push(`RHR ${formatVital('restingHr', restingHr)}`);
  if (hasVital(systolic) && hasVital(diastolic)) {
    parts.push(`BP ${Math.round(systolic)}/${Math.round(diastolic)} mmHg`);
  }
  if (hasVital(sleepHours)) parts.push(`Sleep ${formatVital('sleepHours', sleepHours)}`);
  if (hasVital(glucose)) parts.push(`Glucose ${formatVital('glucose', glucose)}`);
  if (hasVital(ketones, true)) parts.push(`Ketones ${formatVital('ketones', ketones)}`);
  return parts.join(' · ');
}

/** Optional health metrics that sit beside measurements in Progress. */
export function openVitalsSheet(options?: { date?: string }): void {
  const date = options?.date ?? todayKey();
  const existing = vitalsFor(date);
  const recent = vitalsSorted().slice(-5).reverse();
  const { panel, close } = openSheet({ label: 'Log vitals', className: 'sheet--vitals' });

  panel.innerHTML = `
    <header class="sheet__head">
      <div class="sheet__headtext">
        <h2 class="sheet__title">Vitals</h2>
        <p class="sheet__sub">${escapeHtml(dayLabel(date))} · optional health check-in</p>
      </div>
      <button class="iconbtn" type="button" data-close aria-label="Close">${icon('close')}</button>
    </header>
    <div class="sheet__body">
      <form class="measure-form" id="vitals-form">
        ${VITAL_GROUPS.map((group) => {
          const fields = group.keys
            .map((key) => {
              const meta = VITAL_RANGES[key];
              const step = meta.decimals > 0 ? `0.${'0'.repeat(meta.decimals - 1)}1` : '1';
              return `<label class="field">
                <span class="field__label">${vitalLabel(key)} (${vitalUnit(key)})</span>
                <input class="field__input" name="${key}" type="number" inputmode="decimal" min="${meta.min}" max="${meta.max}" step="${step}" value="${display(key, existing?.[key])}" placeholder="—" />
              </label>`;
            })
            .join('');
          return `<p class="section-label">${group.label}</p>
            <div class="pf__grid pf__grid--tight">${fields}</div>`;
        }).join('')}
        <p class="fine fine--dim">One check-in per day. Blank fields keep a saved number; a new check-in needs at least one. Blood pressure needs both numbers.</p>
        <p class="fine fine--dim">Blood glucose and ketones are manual log values, not a meter connection. Not medical advice.</p>
        <div class="row row--end">
          ${existing ? `<button class="btn btn--ghost btn--danger-text" type="button" id="delete-vitals">Delete this check-in</button>` : ''}
          <button class="btn btn--primary" type="submit">Save vitals</button>
        </div>
      </form>
      ${
        recent.length > 1
          ? `<details class="measure-history">
               <summary>Recent check-ins · ${recent.length}</summary>
               <ul>${recent
                 .map(
                   (log) =>
                     `<li><span>${escapeHtml(monthDay(log.date))}</span><span>${escapeHtml(summary(log))}</span></li>`
                 )
                 .join('')}</ul>
             </details>`
          : ''
      }
    </div>`;

  const form = must<HTMLFormElement>(panel, '#vitals-form');
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const data = new FormData(form);
    const values: Partial<Record<VitalKey, number>> = {};
    for (const key of FIELD_KEYS) {
      // A blank field keeps the saved value. Delete this check-in removes all.
      const value = parseVitalInput(key, data.get(key), existing?.[key]);
      if (value !== undefined) values[key] = value;
    }
    const hasSystolic = values.systolic !== undefined;
    const hasDiastolic = values.diastolic !== undefined;
    if (hasSystolic !== hasDiastolic) {
      toast('Enter both blood pressure numbers');
      return;
    }
    if (!Object.keys(values).length) {
      toast('Add at least one vital');
      return;
    }
    saveVitals(date, values);
    toast('Vitals saved');
    close();
  });

  panel.querySelector('#delete-vitals')?.addEventListener('click', async () => {
    const ok = await confirmSheet({
      title: 'Delete this check-in?',
      body: `${escapeHtml(dayLabel(date))} vitals will be removed. This cannot be undone.`,
      confirm: 'Delete check-in',
      danger: true,
    });
    if (!ok) return;
    removeVitals(date);
    toast('Vitals removed');
    close();
  });

  const firstInput = panel.querySelector<HTMLInputElement>('input[name="bodyFat"]');
  if (firstInput) requestAnimationFrame(() => firstInput.focus());
}
