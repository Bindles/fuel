import { escapeHtml } from '../../lib/format';
import {
  EXTRA_MICRO_KEYS,
  EXTRA_MICRO_META,
  normalizeMicroTarget,
  type MicroTargets,
} from '../../lib/nutrition';
import { referenceIntakes } from '../../lib/nutrients';
import { getState, microTargets, setMicroTargets } from '../../lib/store';
import { icon, must, openSheet, toast } from '../dom';

const nf = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });

/**
 * Optional daily targets for the twenty extra micronutrients. Blank means the
 * age/sex reference; the reference stays visible as a placeholder and hint.
 */
export function openMicroTargetSheet(onSaved?: () => void): void {
  const state = getState();
  const reference = referenceIntakes(state.settings.profile);
  const saved = microTargets();
  const { panel, close } = openSheet({
    label: 'Micronutrient targets',
    className: 'sheet--goals',
  });

  const fields = EXTRA_MICRO_KEYS.map((key) => {
    const meta = EXTRA_MICRO_META[key];
    const custom = saved[key];
    const ref = reference[key].value;
    return `<label class="field">
      <span class="field__label">${escapeHtml(meta.label)} (${meta.unit})</span>
      <input class="field__input" id="micro-${key}" type="number" inputmode="decimal"
        min="0.01" max="${meta.max}" step="0.01"
        value="${custom ?? ''}" placeholder="${ref}"
        data-micro-target="${key}" aria-describedby="micro-reference-${key}">
      <span class="fine fine--dim" id="micro-reference-${key}">Reference ${nf.format(ref)} ${meta.unit}</span>
    </label>`;
  }).join('');

  panel.innerHTML = `
    <header class="sheet__head">
      <div class="sheet__headtext">
        <h2 class="sheet__title">Micronutrient targets</h2>
        <p class="sheet__sub">Optional daily goals for vitamins and minerals</p>
      </div>
      <button class="iconbtn" type="button" data-close aria-label="Close">${icon('close')}</button>
    </header>
    <div class="sheet__body">
      <p class="fine">Set your own average daily target for any of these nutrients. Leave a field blank to use the reference for your age and sex; the grey number is that reference.</p>
      <div class="pf__grid pf__grid--tight">${fields}</div>
      <button class="btn btn--ghost btn--block" type="button" id="use-reference-targets">Use all reference values</button>
      <p class="fine fine--dim">These targets shape the nutrient report's percentage, tone and top-source ranking. They are goals, not medical advice.</p>
    </div>
    <footer class="sheet__foot">
      <button class="btn btn--primary btn--block" type="button" id="save-micro-targets">Save targets</button>
    </footer>`;

  const inputs = EXTRA_MICRO_KEYS.map((key) =>
    must<HTMLInputElement>(panel, `#micro-${key}`)
  );

  for (const input of inputs) {
    input.addEventListener('input', () => input.removeAttribute('aria-invalid'));
  }

  panel.querySelector('#use-reference-targets')?.addEventListener('click', () => {
    setMicroTargets({});
    close();
    toast('Using reference micronutrient targets');
    onSaved?.();
  });

  panel.querySelector('#save-micro-targets')?.addEventListener('click', () => {
    const next: MicroTargets = {};
    for (const input of inputs) input.removeAttribute('aria-invalid');
    for (const input of inputs) {
      const key = input.dataset.microTarget as (typeof EXTRA_MICRO_KEYS)[number];
      const raw = input.value.trim();
      if (!raw) continue;
      const meta = EXTRA_MICRO_META[key];
      const rawValue = Number(raw);
      const value = normalizeMicroTarget(key, rawValue);
      if (value === undefined || rawValue > meta.max) {
        input.setAttribute('aria-invalid', 'true');
        toast(
          `${meta.label} must be at least 0.01 and at most ${nf.format(meta.max)} ${meta.unit}`
        );
        input.focus();
        return;
      }
      next[key] = value;
    }

    const count = Object.keys(next).length;
    setMicroTargets(next);
    close();
    toast(
      count
        ? `Saved ${count} custom ${count === 1 ? 'target' : 'targets'}`
        : 'Using reference micronutrient targets'
    );
    onSaved?.();
  });
}
