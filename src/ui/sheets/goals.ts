import { escapeHtml, kcal as fmtKcal } from '../../lib/format';
import {
  applyGoalPreset,
  CUSTOM_LIMITS,
  goalPresets,
  matchesCurrentTargets,
  validateCustomTargets,
  type CustomTargetField,
  type GoalPreset,
  type GoalPresetId,
} from '../../lib/goal-presets';
import { getState, setManualTargets, targets } from '../../lib/store';
import { icon, openSheet, toast } from '../dom';

const CUSTOM_FIELDS: Array<{
  field: CustomTargetField;
  id: string;
  label: string;
}> = [
  { field: 'kcal', id: 'goal-kcal', label: 'Calories' },
  { field: 'protein', id: 'goal-protein', label: 'Protein g' },
  { field: 'carbs', id: 'goal-carbs', label: 'Carbs g' },
  { field: 'fat', id: 'goal-fat', label: 'Fat g' },
  { field: 'fiber', id: 'goal-fiber', label: 'Fibre g' },
];

function deltaLabel(delta: number): string {
  if (delta === 0) return 'same as current';
  return delta > 0
    ? `+${fmtKcal(delta)} kcal vs current`
    : `−${fmtKcal(Math.abs(delta))} kcal vs current`;
}

function presetMarkup(
  preset: GoalPreset,
  selected: GoalPresetId | null,
  current: boolean
): string {
  const isSelected = preset.id === selected;
  return `
    <button class="choice" type="button" data-preset="${preset.id}" aria-pressed="${isSelected}">
      <span class="choice__main">
        <span class="choice__name">${escapeHtml(preset.label)}${current ? ' · current' : ''}</span>
        <span class="choice__meta">${escapeHtml(preset.detail)}</span>
        <span class="choice__meta">${fmtKcal(preset.kcal)} kcal · ${preset.protein} P / ${preset.carbs} C / ${preset.fat} F · ${preset.fiber} fibre</span>
        <span class="choice__meta">${deltaLabel(preset.deltaKcal)}</span>
      </span>
      <span class="choice__plus" aria-hidden="true">${isSelected ? icon('check', 16) : ''}</span>
    </button>`;
}

/**
 * Pick a starting target. Nothing is saved until the user presses the apply
 * button, so a stray tap on a preset cannot change the diary's budget.
 */
export function openGoalPresetSheet(onApplied?: () => void): void {
  const profile = getState().settings.profile;
  const current = targets();
  const presets = goalPresets(profile, current.kcal).filter((preset) => preset.id !== 'custom');
  // No match means these are intentional custom targets. Do not preselect
  // Maintain, or one tap would silently replace them.
  let selected: GoalPresetId | null =
    presets.find((preset) => matchesCurrentTargets(preset, current))?.id ?? null;

  const { panel, close } = openSheet({
    label: 'Goal presets',
    className: 'sheet--goals',
  });

  panel.innerHTML = `
    <header class="sheet__head">
      <div class="sheet__headtext">
        <h2 class="sheet__title">Goal presets</h2>
        <p class="sheet__sub">Current target ${fmtKcal(current.kcal)} kcal · ${current.protein} P</p>
      </div>
      <button class="iconbtn" type="button" data-close aria-label="Close">${icon('close')}</button>
    </header>
    <div class="sheet__body">
      <p class="fine">Pick a starting point, then adjust from real weekly results.</p>
      <div class="results results--compact">
        ${presets
          .map((preset) => presetMarkup(preset, selected, matchesCurrentTargets(preset, current)))
          .join('')}
      </div>
      <p class="section-label">Custom targets</p>
      <p class="fine fine--dim">Set all five numbers yourself. They replace your manual targets and do not have to add up exactly.</p>
      <div class="pf__grid pf__grid--tight">
        ${CUSTOM_FIELDS.map(
          (item) =>
            `<label class="field"><span class="field__label">${item.label}</span><input class="field__input" id="${item.id}" type="number" inputmode="numeric" min="${CUSTOM_LIMITS[item.field].min}" max="${CUSTOM_LIMITS[item.field].max}" step="1" value="${current[item.field]}" /></label>`
        ).join('')}
      </div>
      <button class="btn btn--ghost btn--block" type="button" id="apply-custom">Use custom targets</button>
      <p class="fine fine--dim">These are starting points, not medical advice. A very low intake or an aggressive cut should be planned with a clinician.</p>
    </div>
    <footer class="sheet__foot">
      <button class="btn btn--primary btn--block" type="button" id="apply-preset" ${selected ? '' : 'disabled'}>${
        selected
          ? `Use ${escapeHtml(presets.find((preset) => preset.id === selected)?.label ?? 'preset')}`
          : 'Choose a preset'
      }</button>
    </footer>`;

  /**
   * Update only the selected row and the footer. A full repaint would throw
   * away custom numbers the user already typed above.
   */
  function selectPreset(id: GoalPresetId): void {
    selected = id;
    panel.querySelectorAll<HTMLButtonElement>('[data-preset]').forEach((button) => {
      const on = button.dataset.preset === id;
      button.setAttribute('aria-pressed', String(on));
      const mark = button.querySelector<HTMLElement>('.choice__plus');
      if (mark) mark.innerHTML = on ? icon('check', 16) : '';
    });
    const chosen = presets.find((preset) => preset.id === id);
    const applyButton = panel.querySelector<HTMLButtonElement>('#apply-preset');
    if (chosen && applyButton) {
      applyButton.disabled = false;
      applyButton.textContent = `Use ${chosen.label}`;
    }
  }

  panel.querySelectorAll<HTMLButtonElement>('[data-preset]').forEach((button) => {
    button.addEventListener('click', () => {
      const id = button.dataset.preset as GoalPresetId | undefined;
      if (id) selectPreset(id);
    });
  });

  panel.querySelector('#apply-preset')?.addEventListener('click', () => {
    const chosen = presets.find((preset) => preset.id === selected);
    if (!chosen) {
      toast('Choose a preset first');
      return;
    }
    applyGoalPreset(chosen.id, profile);
    close();
    toast(`${chosen.label} target: ${fmtKcal(chosen.kcal)} kcal`);
    onApplied?.();
  });

  panel.querySelector('#apply-custom')?.addEventListener('click', () => {
    const values = {} as Record<CustomTargetField, number>;
    for (const item of CUSTOM_FIELDS) {
      const input = panel.querySelector<HTMLInputElement>(`#${item.id}`);
      // Number('') is 0. Reject the blank first so a cleared field cannot
      // quietly become a zero-gram target.
      if (!input || input.value.trim() === '') {
        toast(`${item.label} is required`);
        input?.focus();
        return;
      }
      values[item.field] = Number(input.value);
    }
    const result = validateCustomTargets(values);
    if (!result.ok) {
      toast(result.message);
      const field = CUSTOM_FIELDS.find((item) => item.field === result.field);
      panel.querySelector<HTMLInputElement>(`#${field?.id}`)?.focus();
      return;
    }
    setManualTargets(result.targets);
    close();
    toast(`Custom target: ${fmtKcal(result.targets.kcal)} kcal`);
    onApplied?.();
  });
}
