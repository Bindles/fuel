/** Local file export. No server, no upload: a Blob and a download link. */

import { todayKey } from './date';
import { journalCsv } from './journal';
import { recipeExportJson } from './recipe-export';
import { findFood, getState, markExported, type AppState, type Settings } from './store';

export function downloadText(content: string, type: string, name: string): void {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/**
 * The portable backup shape used by both the manual download and the
 * automatic folder writer. Coach restrictions are device-local and may reveal
 * health information, so they are deliberately absent.
 */
export function backupJson(state: AppState = getState(), exportedAt = new Date()): string {
  const backupSettings: Partial<Settings> = { ...state.settings };
  delete backupSettings.coach;
  // Custom-food tags and recipe trust are local coach data. They may reveal
  // diet or allergen information, so they stay out of every portable backup.
  const customFoods = state.customFoods.map((food) => {
    const next = { ...food };
    delete next.restrictions;
    return next;
  });
  const recipes = state.recipes.map((recipe) => {
    const next = { ...recipe };
    delete next.restrictionTrust;
    return next;
  });
  const payload = {
    app: 'fuel',
    version: 3,
    exportedAt: exportedAt.toISOString(),
    state: { ...state, customFoods, recipes, settings: backupSettings },
  };
  return JSON.stringify(payload, null, 2);
}

/** Full JSON backup. Records the export time in state so the nudge can clear. */
export function exportJson(): void {
  markExported();
  downloadText(backupJson(), 'application/json', `fuel-${todayKey()}.json`);
}

export type BackupShareResult = 'shared' | 'downloaded' | 'cancelled';

/**
 * Save a backup through the phone share sheet where that exists (notably
 * iPhone Safari), otherwise download it. Both paths record the export time.
 */
export async function shareBackup(): Promise<BackupShareResult> {
  const text = backupJson();
  const name = `fuel-${todayKey()}.json`;
  const nav = typeof navigator !== 'undefined' ? navigator : null;
  if (
    nav &&
    typeof nav.share === 'function' &&
    typeof nav.canShare === 'function' &&
    typeof File !== 'undefined'
  ) {
    try {
      const file = new File([text], name, { type: 'application/json' });
      if (nav.canShare({ files: [file] })) {
        await nav.share({ files: [file], title: 'Fuel backup' });
        markExported();
        return 'shared';
      }
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') return 'cancelled';
      // A failed share falls through to the download path.
    }
  }
  markExported();
  downloadText(text, 'application/json', name);
  return 'downloaded';
}

/** One flat CSV journal. Not counted as a full backup: it cannot be re-imported. */
export function exportCsv(): void {
  downloadText(journalCsv(getState()), 'text/csv;charset=utf-8', `fuel-${todayKey()}.csv`);
}

/** Recipes only, with ingredient food ids and names so another device can match them. */
export function exportRecipes(): void {
  const json = recipeExportJson(getState().recipes, (id) => findFood(id)?.name);
  downloadText(json, 'application/json', `fuel-recipes-${todayKey()}.json`);
}
