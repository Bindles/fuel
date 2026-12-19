/**
 * The store. One plain object in memory, small pure selectors on top.
 * Every mutation updates memory, notifies subscribers and schedules a
 * background write. Nothing here touches the DOM.
 */
import { FOODS, FOOD_BY_ID, type Food } from '../data/foods';
import { uid } from './format';
import { save, writeMirror } from './db';
import { addDays, daysBetween, isDateKey, todayKey, weekStartKey } from './date';
import type { Programme, ProgrammeDay } from './programme';
import {
  autoTargets,
  exerciseBurn,
  normalizeMealSplit,
  scaleFood,
  scaleSnapshot,
  weekBalance,
  EXTRA_MICRO_KEYS,
  normalizeMicroTarget,
  type ExtraMicros,
  type Macro,
  type Micro,
  type MicroTargets,
  type Profile,
  type Targets,
  EMPTY_MACRO,
} from './nutrition';
import { buildIndex, type SearchIndex } from './search';
import { recipeFood, type Recipe, type RecipeIngredient } from './recipes';
import { normalizeBarcode } from './barcode';
import { evaluateCoachSafety, type SafetyResult } from './coach/safety';
import {
  resolveFoodRestrictions,
  sanitizeOverrides,
  sanitizeStoredRestrictions,
} from './coach/restrictions';
import {
  isAllergenId,
  isDietId,
  isWeeklyChangeCode,
  type CoachReview,
  type CoachSettings,
  type CoachStatus,
  type StoredRestrictions,
} from './coach/types';
import { weeklyReview, type WeeklyReview } from './coach/weeklyReview';
import { recipeRebuildReport, type RecipeRebuildReport } from './coach/rebuild';

export type Meal = 'breakfast' | 'lunch' | 'dinner' | 'snack';

export const MEALS: Meal[] = ['breakfast', 'lunch', 'dinner', 'snack'];

export const MEAL_LABEL: Record<Meal, string> = {
  breakfast: 'Breakfast',
  lunch: 'Lunch',
  dinner: 'Dinner',
  snack: 'Snacks',
};

export interface Entry extends Macro, Micro {
  id: string;
  date: string;
  meal: Meal;
  name: string;
  foodId?: string;
  grams?: number;
  quick?: boolean;
  at: number;
}

export interface Workout {
  id: string;
  date: string;
  name: string;
  minutes: number;
  kcal: number;
}

export interface WeightLog {
  date: string;
  kg: number;
  /** Profile weight before the first weigh-in was saved, so deleting it can restore targets. */
  profileBefore?: number;
}

export interface WaterLog {
  date: string;
  ml: number;
}

export interface Fast {
  id: string;
  /** epoch milliseconds */
  start: number;
  /** absent while the fast is running */
  end?: number;
  goalHours: number;
}

export interface StrengthSet {
  reps: number;
  kg: number;
}

export interface StrengthExercise {
  id: string;
  name: string;
  sets: StrengthSet[];
}

export interface StrengthSession {
  id: string;
  date: string;
  name: string;
  minutes: number;
  /** burned calories captured when the session was saved */
  kcal: number;
  exercises: StrengthExercise[];
  /** Routine this session was started from, so a programme can mark the day done. */
  templateId?: string;
  at: number;
}

/** A saved routine: the exercises and target sets to start a new session from. */
export interface StrengthTemplate {
  id: string;
  name: string;
  exercises: StrengthExercise[];
  createdAt: number;
  /** Last time a session was started from it, so the list can put recents first. */
  at: number;
}

export type MeasurementKey = 'waist' | 'hips' | 'chest' | 'arm' | 'thigh';

export interface Measurement {
  date: string;
  /** Always centimetres, whichever units the profile uses. */
  waist?: number;
  hips?: number;
  chest?: number;
  arm?: number;
  thigh?: number;
}

export type VitalKey =
  | 'bodyFat'
  | 'restingHr'
  | 'systolic'
  | 'diastolic'
  | 'sleepHours'
  | 'glucose'
  | 'ketones';

/** One optional check-in per day; blood pressure is stored as the two numbers. */
export interface VitalLog {
  date: string;
  /** percent */
  bodyFat?: number;
  /** beats per minute */
  restingHr?: number;
  /** mmHg */
  systolic?: number;
  diastolic?: number;
  /** hours */
  sleepHours?: number;
  /** blood glucose, mg/dL */
  glucose?: number;
  /** blood ketones, mmol/L */
  ketones?: number;
}

export interface DailyNote {
  date: string;
  text: string;
  at: number;
}

export interface PlannedMeal {
  id: string;
  date: string;
  meal: Meal;
  /** A planned recipe. Older saves only have this field. */
  recipeId?: string;
  /** A planned single food; new rows carry one of recipeId or foodId. */
  foodId?: string;
  servings: number;
}

/** One planned item inside a saved week, relative to Monday (day 0–6). */
export interface PlanWeekItem {
  day: number;
  meal: Meal;
  recipeId?: string;
  foodId?: string;
  servings: number;
}

/** A named week of planned meals that can be applied to any calendar week. */
export interface PlanWeek {
  id: string;
  name: string;
  items: PlanWeekItem[];
  createdAt: number;
  /** Last time the week was applied, so recent weeks sort first. */
  at: number;
}

export type BudgetMode = 'daily' | 'weekly';

export interface Habits {
  waterMl: number;
  fastHours: number;
  /** Display and target carbs after subtracting fibre. */
  netCarbs: boolean;
  /** Add exercise burn to the day's calorie budget. */
  exerciseCredit: boolean;
  /** Share of the calorie budget for breakfast, lunch, dinner and snacks. */
  mealSplit: number[];
  /** Show a daily ring plus a weekly balance, or judge the week as one budget. */
  budgetMode: BudgetMode;
}

export interface ShoppingRow {
  foodId: string;
  name: string;
  grams: number;
}

/** A saved, named combination of logged rows. It owns the values it held. */
export interface PlateItem extends Macro, Micro {
  name: string;
  foodId?: string;
  grams?: number;
}

export interface Plate {
  id: string;
  name: string;
  items: PlateItem[];
  createdAt: number;
  at: number;
}

export interface BarcodeLink {
  /** Canonical GTIN digits (UPC-A is stored as its 13-digit EAN form). */
  code: string;
  foodId: string;
  at: number;
}

export interface Settings {
  profile: Profile;
  /** When false, targets are derived from the profile every read. */
  manual: boolean;
  manualTargets: Targets;
  /** Optional daily goals for the twenty extra micronutrients. */
  microTargets: MicroTargets;
  habits: Habits;
  /** Device-local food coach preferences and restrictions. */
  coach: CoachSettings;
}

export interface AppState {
  version: 3;
  /** Monotonic write timestamp, used to pick the freshest snapshot on load. */
  savedAt?: number;
  /** Written by migrate/commit: the snapshot already has current shape and defaults. */
  clean?: boolean;
  entries: Entry[];
  workouts: Workout[];
  weights: WeightLog[];
  water: WaterLog[];
  fasts: Fast[];
  strength: StrengthSession[];
  templates: StrengthTemplate[];
  programmes: Programme[];
  measurements: Measurement[];
  vitals: VitalLog[];
  notes: DailyNote[];
  plan: PlannedMeal[];
  planWeeks: PlanWeek[];
  barcodes: BarcodeLink[];
  plates: Plate[];
  favorites: string[];
  customFoods: Food[];
  recipes: Recipe[];
  /** Grams last logged for a food, so a repeat log does not re-ask. */
  portions: Record<string, number>;
  /** Epoch milliseconds of the last JSON backup; 0 when never exported. */
  lastExportAt: number;
  settings: Settings;
  onboarded: boolean;
}

const DEFAULT_PROFILE: Profile = {
  sex: 'male',
  age: 30,
  heightCm: 175,
  weightKg: 75,
  activity: 'moderate',
  goal: 'maintain',
  rateKgPerWeek: 0.5,
  units: 'metric',
};

function defaultSettings(): Settings {
  return {
    profile: { ...DEFAULT_PROFILE },
    manual: false,
    manualTargets: autoTargets(DEFAULT_PROFILE),
    microTargets: {},
    habits: {
      waterMl: 2500,
      fastHours: 16,
      netCarbs: false,
      exerciseCredit: true,
      mealSplit: [25, 30, 35, 10],
      budgetMode: 'daily',
    },
    coach: defaultCoachSettings(),
  };
}

export function defaultCoachSettings(): CoachSettings {
  return {
    status: 'unset',
    restrictions: { diet: 'none', allergens: [] },
    medicalCaution: false,
    overrides: {},
  };
}

const COACH_WEEK_RE = /^\d{4}-\d{2}-\d{2}$/;

function sanitizeCoachReview(raw: unknown): CoachReview | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const value = raw as Partial<CoachReview>;
  if (typeof value.week !== 'string' || !COACH_WEEK_RE.test(value.week)) return undefined;
  if (!isWeeklyChangeCode(value.code)) return undefined;
  if (value.decision !== 'accepted' && value.decision !== 'dismissed') return undefined;
  const basis =
    typeof value.basis === 'string' && value.basis.length > 0 && value.basis.length <= 600
      ? value.basis
      : undefined;
  return {
    week: value.week,
    code: value.code,
    decision: value.decision,
    ...(basis ? { basis } : {}),
  };
}

function sanitizeCoach(raw: unknown): CoachSettings {
  const base = defaultCoachSettings();
  if (!raw || typeof raw !== 'object') return base;
  const value = raw as Partial<CoachSettings>;
  const status: CoachStatus = ['unset', 'active', 'paused', 'blocked'].includes(
    String(value.status)
  )
    ? (value.status as CoachStatus)
    : 'unset';
  const diet =
    value.restrictions?.diet === 'none'
      ? 'none'
      : isDietId(value.restrictions?.diet)
        ? value.restrictions.diet
        : 'none';
  const allergens = Array.isArray(value.restrictions?.allergens)
    ? [...new Set(value.restrictions.allergens.filter(isAllergenId))]
    : [];
  const review = sanitizeCoachReview(value.review);
  return {
    status,
    restrictions: { diet, allergens },
    medicalCaution: value.medicalCaution === true,
    overrides: sanitizeOverrides(value.overrides),
    ...(review ? { review } : {}),
  };
}

export function emptyState(): AppState {
  return {
    version: 3,
    savedAt: 0,
    clean: true,
    entries: [],
    workouts: [],
    weights: [],
    water: [],
    fasts: [],
    strength: [],
    templates: [],
    programmes: [],
    measurements: [],
    vitals: [],
    notes: [],
    plan: [],
    planWeeks: [],
    barcodes: [],
    plates: [],
    favorites: [],
    customFoods: [],
    recipes: [],
    portions: {},
    lastExportAt: 0,
    settings: defaultSettings(),
    onboarded: false,
  };
}

let state: AppState = emptyState();
const listeners = new Set<() => void>();
const commitListeners = new Set<() => void>();

export function getState(): AppState {
  return state;
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Every committed state change, including silent ones that deliberately skip
 * a view render. Background work such as the automatic backup uses this.
 */
export function subscribeCommits(listener: () => void): () => void {
  commitListeners.add(listener);
  return () => commitListeners.delete(listener);
}

function commit(options?: { silent?: boolean }): void {
  boostsCache = null;
  state.savedAt = Date.now();
  state.clean = true;
  save(state);
  for (const listener of commitListeners) listener();
  if (!options?.silent) for (const listener of listeners) listener();
}

function num(value: unknown, fallback: number, min: number, max: number): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

/** Accept only well-formed data; fill gaps from defaults. */
export function migrate(raw: unknown): AppState {
  const base = emptyState();
  if (!raw || typeof raw !== 'object') return base;
  const data = raw as Partial<AppState>;
  const profile = { ...DEFAULT_PROFILE, ...(data.settings?.profile ?? {}) };
  profile.age = num(profile.age, DEFAULT_PROFILE.age, 13, 100);
  profile.heightCm = num(profile.heightCm, DEFAULT_PROFILE.heightCm, 100, 250);
  profile.weightKg = num(profile.weightKg, DEFAULT_PROFILE.weightKg, 30, 400);
  profile.rateKgPerWeek = num(profile.rateKgPerWeek, DEFAULT_PROFILE.rateKgPerWeek, 0.1, 1);
  if (!['female', 'male'].includes(profile.sex)) profile.sex = DEFAULT_PROFILE.sex;
  if (!['sedentary', 'light', 'moderate', 'high', 'athlete'].includes(profile.activity)) {
    profile.activity = DEFAULT_PROFILE.activity;
  }
  if (!['lose', 'maintain', 'gain'].includes(profile.goal)) profile.goal = DEFAULT_PROFILE.goal;
  if (!['metric', 'imperial'].includes(profile.units)) profile.units = DEFAULT_PROFILE.units;
  const goalWeight = profile.goalWeightKg;
  if (typeof goalWeight !== 'number' || !Number.isFinite(goalWeight) || goalWeight < 30 || goalWeight > 400) {
    delete profile.goalWeightKg;
  } else {
    profile.goalWeightKg = Math.round(goalWeight * 10) / 10;
  }

  const auto = autoTargets(profile);
  const manual = data.settings?.manualTargets;
  const manualTargets: Targets = {
    kcal: num(manual?.kcal, auto.kcal, 800, 8000),
    protein: num(manual?.protein, auto.protein, 0, 500),
    carbs: num(manual?.carbs, auto.carbs, 0, 1000),
    fat: num(manual?.fat, auto.fat, 0, 400),
    fiber: num(manual?.fiber, auto.fiber, 0, 200),
  };
  const coach = sanitizeCoach(data.settings?.coach);
  const settings: Settings = {
    profile,
    manual: Boolean(data.settings?.manual),
    manualTargets,
    microTargets: sanitizeMicroTargets(data.settings?.microTargets),
    habits: {
      waterMl: num(data.settings?.habits?.waterMl, 2500, 500, 6000),
      fastHours: num(data.settings?.habits?.fastHours, 16, 10, 48),
      netCarbs: Boolean(data.settings?.habits?.netCarbs),
      exerciseCredit: data.settings?.habits?.exerciseCredit !== false,
      mealSplit: normalizeMealSplit(data.settings?.habits?.mealSplit),
      budgetMode: data.settings?.habits?.budgetMode === 'weekly' ? 'weekly' : 'daily',
    },
    coach,
  };

  // A backup or an earlier session may carry an active coach whose profile has
  // since become unsafe. Never trust the stored status on its own.
  const safety = evaluateCoachSafety({
    profile,
    targets: settings.manual ? manualTargets : auto,
    manual: settings.manual,
    medicalCaution: coach.medicalCaution,
  });
  if (!safety.allowed && (coach.status === 'active' || coach.status === 'paused')) {
    coach.status = 'blocked';
  }

  const customFoods = Array.isArray(data.customFoods)
    ? data.customFoods.filter(isFood).map(sanitizeFood)
    : [];
  const customIds = new Set(customFoods.map((food) => food.id));
  // A missing food is kept on the ingredient list so the recipe can be
  // repaired, never silently shortened into a different dish. It cannot be
  // logged while unresolved, and it is never trusted by the coach.
  const recipes = Array.isArray(data.recipes)
    ? dedupeRecipes(
        data.recipes
          .filter(isRecipe)
          .map(sanitizeRecipe)
          .map((recipe) => {
            const resolvable = recipe.ingredients.every(
              (item) => FOOD_BY_ID.has(item.foodId) || customIds.has(item.foodId)
            );
            const restrictionTrust: Recipe['restrictionTrust'] =
              resolvable && recipe.restrictionTrust === 'complete' ? 'complete' : 'unknown';
            return { ...recipe, restrictionTrust };
          })
          .filter((recipe) => recipe.ingredients.length > 0)
      )
    : [];
  const recipeIds = new Set(recipes.map((recipe) => recipe.id));
  // A link is useful only while its food still resolves. Prefer the newest
  // link when an imported payload maps one code twice.
  const barcodes = dedupeBarcodes(
    Array.isArray(data.barcodes)
      ? data.barcodes
          .map(sanitizeBarcodeLink)
          .filter((link): link is BarcodeLink => link !== null)
          .filter(
            (link) =>
              FOOD_BY_ID.has(link.foodId) || customIds.has(link.foodId) || recipeIds.has(link.foodId)
          )
      : []
  );
  const plates = dedupePlates(
    Array.isArray(data.plates)
      ? data.plates
          .filter(isPlate)
          .map(sanitizePlate)
          .filter((plate) => plate.items.length > 0)
      : []
  );
  // A saved week keeps only items whose recipe or food still exists, so an
  // old backup cannot bring back a plan row that can never be logged.
  const planRefExists = (recipeId: string | undefined, foodId: string | undefined): boolean =>
    recipeId !== undefined
      ? recipeIds.has(recipeId)
      : foodId !== undefined && (FOOD_BY_ID.has(foodId) || customIds.has(foodId));
  const planWeeks = dedupePlanWeeks(
    Array.isArray(data.planWeeks)
      ? data.planWeeks
          .map(sanitizePlanWeek)
          .filter((week): week is PlanWeek => week !== null)
          .map((week) => ({
            ...week,
            items: week.items.filter((item) => planRefExists(item.recipeId, item.foodId)),
          }))
          .filter((week) => week.items.length > 0)
      : []
  );
  const templates = dedupeStrengthTemplates(
    Array.isArray(data.templates)
      ? data.templates
          .filter(isStrengthTemplate)
          .map(sanitizeStrengthTemplate)
          .filter((template) => template.exercises.length > 0)
      : []
  );
  const templateIds = new Set(templates.map((template) => template.id));
  const programmes = dedupeProgrammes(
    Array.isArray(data.programmes)
      ? data.programmes
          .map((programme) => sanitizeProgramme(programme, templateIds))
          .filter((programme): programme is Programme => programme !== null)
      : []
  );

  return {
    version: 3,
    savedAt: num((data as { savedAt?: unknown }).savedAt, 0, 0, Number.MAX_SAFE_INTEGER),
    clean: true,
    entries: Array.isArray(data.entries) ? data.entries.filter(isEntry).map(sanitizeEntry) : [],
    workouts: Array.isArray(data.workouts) ? data.workouts.filter(isWorkout).map(sanitizeWorkout) : [],
    weights: dedupeWeights(
      Array.isArray(data.weights) ? data.weights.filter(isWeight).map(sanitizeWeight) : []
    ),
    water: dedupeWater(
      Array.isArray(data.water) ? data.water.filter(isWater).map(sanitizeWater) : []
    ),
    fasts: Array.isArray(data.fasts) ? data.fasts.filter(isFast).map(sanitizeFast) : [],
    strength: Array.isArray(data.strength)
      ? data.strength
          .filter(isStrengthSession)
          .map(sanitizeStrengthSession)
          .filter((session) => session.exercises.length > 0)
      : [],
    templates,
    programmes,
    measurements: dedupeMeasurements(
      Array.isArray(data.measurements)
        ? data.measurements.filter(isMeasurement).map(sanitizeMeasurement)
        : []
    ),
    vitals: dedupeVitals(
      Array.isArray(data.vitals) ? data.vitals.filter(isVital).map(sanitizeVital) : []
    ),
    notes: dedupeNotes(
      Array.isArray(data.notes)
        ? data.notes
            .filter(isNote)
            .map(sanitizeNote)
            .filter((note): note is DailyNote => note !== null)
        : []
    ),
    plan: Array.isArray(data.plan)
      ? data.plan
          .filter(isPlanItem)
          .map(sanitizePlanItem)
          .filter((item) => planRefExists(item.recipeId, item.foodId))
      : [],
    planWeeks,
    barcodes,
    plates,
    favorites: Array.isArray(data.favorites) ? data.favorites.filter((id) => typeof id === 'string') : [],
    customFoods,
    recipes,
    portions: sanitizePortions(data.portions),
    lastExportAt: num(
      (data as { lastExportAt?: unknown }).lastExportAt,
      0,
      0,
      Number.MAX_SAFE_INTEGER
    ),
    settings,
    onboarded: Boolean(data.onboarded),
  };
}

function sanitizePortions(raw: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!id || id.length > 80) continue;
    const grams = typeof value === 'number' ? value : Number(value);
    if (!Number.isFinite(grams) || grams <= 0) continue;
    out[id] = Math.round(Math.min(5_000, Math.max(1, grams)));
  }
  return out;
}

function isDate(value: unknown): value is string {
  return typeof value === 'string' && isDateKey(value);
}

function optionalNutrient(value: unknown, max: number): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return undefined;
  return Math.round(Math.min(max, value) * 10) / 10;
}

/** Keep finite non-negative extra micros; an absent value stays absent. */
function sanitizeExtraMicros(value: unknown): ExtraMicros | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const source = value as Record<string, unknown>;
  const out: ExtraMicros = {};
  for (const key of EXTRA_MICRO_KEYS) {
    const amount = source[key];
    if (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0) continue;
    out[key] = Math.round(Math.min(100_000, amount) * 100) / 100;
  }
  return Object.keys(out).length ? out : undefined;
}

/**
 * Optional daily targets. Invalid entries are dropped; a missing key means
 * "use the reference for this profile", so an empty object is valid.
 */
function sanitizeMicroTargets(value: unknown): MicroTargets {
  const out: MicroTargets = {};
  if (!value || typeof value !== 'object') return out;
  const source = value as Record<string, unknown>;
  for (const key of EXTRA_MICRO_KEYS) {
    const target = normalizeMicroTarget(key, source[key]);
    if (target === undefined) continue;
    out[key] = target;
  }
  return out;
}

function isEntry(value: unknown): value is Entry {
  if (!value || typeof value !== 'object') return false;
  const entry = value as Entry;
  return (
    typeof entry.id === 'string' &&
    isDate(entry.date) &&
    typeof entry.name === 'string' &&
    entry.name.trim().length > 0 &&
    Number.isFinite(entry.kcal) &&
    MEALS.includes(entry.meal)
  );
}

function isWorkout(value: unknown): value is Workout {
  if (!value || typeof value !== 'object') return false;
  const workout = value as Workout;
  return (
    typeof workout.id === 'string' &&
    isDate(workout.date) &&
    typeof workout.name === 'string' &&
    Number.isFinite(workout.kcal)
  );
}

function isWeight(value: unknown): value is WeightLog {
  if (!value || typeof value !== 'object') return false;
  const log = value as WeightLog;
  return isDate(log.date) && Number.isFinite(log.kg) && log.kg > 0;
}

function sanitizeEntry(entry: Entry): Entry {
  return {
    ...entry,
    kcal: num(entry.kcal, 0, 0, 100_000),
    p: num(entry.p, 0, 0, 10_000),
    c: num(entry.c, 0, 0, 10_000),
    f: num(entry.f, 0, 0, 10_000),
    fiber: num(entry.fiber, 0, 0, 10_000),
    sugar: optionalNutrient(entry.sugar, 10_000),
    satFat: optionalNutrient(entry.satFat, 10_000),
    sodium: optionalNutrient(entry.sodium, 100_000),
    micros: sanitizeExtraMicros(entry.micros),
    grams: entry.grams === undefined ? undefined : num(entry.grams, 0, 0, 100_000),
    at: num(entry.at, 0, 0, Number.MAX_SAFE_INTEGER),
  };
}

function sanitizeWorkout(workout: Workout): Workout {
  return {
    ...workout,
    minutes: num(workout.minutes, 0, 0, 1440),
    kcal: num(workout.kcal, 0, 0, 100_000),
  };
}

function sanitizeWeight(log: WeightLog): WeightLog {
  return {
    ...log,
    kg: num(log.kg, 0, 0, 500),
    profileBefore:
      typeof log.profileBefore === 'number' && Number.isFinite(log.profileBefore) && log.profileBefore > 0
        ? num(log.profileBefore, 0, 1, 500)
        : undefined,
  };
}

function isWater(value: unknown): value is WaterLog {
  if (!value || typeof value !== 'object') return false;
  const log = value as WaterLog;
  return isDate(log.date) && Number.isFinite(log.ml);
}

function sanitizeWater(log: WaterLog): WaterLog {
  return { date: log.date, ml: num(log.ml, 0, 0, 10_000) };
}

function dedupeWater(logs: WaterLog[]): WaterLog[] {
  const byDate = new Map<string, WaterLog>();
  for (const log of logs) {
    const current = byDate.get(log.date);
    byDate.set(log.date, { date: log.date, ml: Math.min(10_000, (current?.ml ?? 0) + log.ml) });
  }
  return [...byDate.values()];
}

function isFast(value: unknown): value is Fast {
  if (!value || typeof value !== 'object') return false;
  const fast = value as Fast;
  return (
    typeof fast.id === 'string' &&
    fast.id.length > 0 &&
    Number.isFinite(fast.start) &&
    Number.isFinite(fast.goalHours) &&
    (fast.end === undefined || Number.isFinite(fast.end))
  );
}

function sanitizeFast(fast: Fast): Fast {
  const start = num(fast.start, Date.now(), 0, Number.MAX_SAFE_INTEGER);
  const end = fast.end === undefined ? undefined : num(fast.end, start, start, Number.MAX_SAFE_INTEGER);
  return {
    id: fast.id.slice(0, 80),
    start,
    end,
    goalHours: num(fast.goalHours, 16, 10, 48),
  };
}

function isStrengthSession(value: unknown): value is StrengthSession {
  if (!value || typeof value !== 'object') return false;
  const session = value as StrengthSession;
  return (
    typeof session.id === 'string' &&
    isDate(session.date) &&
    typeof session.name === 'string' &&
    Array.isArray(session.exercises)
  );
}

function sanitizeStrengthSession(session: StrengthSession): StrengthSession {
  const exercises: StrengthExercise[] = [];
  for (const exercise of session.exercises.slice(0, 30)) {
    if (!exercise || typeof exercise !== 'object') continue;
    if (typeof exercise.name !== 'string' || !exercise.name.trim()) continue;
    if (!Array.isArray(exercise.sets)) continue;
    const sets: StrengthSet[] = [];
    for (const set of exercise.sets.slice(0, 20)) {
      if (!set || typeof set !== 'object') continue;
      if (!Number.isFinite(set.reps) || !Number.isFinite(set.kg)) continue;
      const reps = Math.round(num(set.reps, 0, 0, 1_000));
      if (reps <= 0) continue;
      sets.push({
        reps,
        kg: Math.round(num(set.kg, 0, 0, 1_000) * 10) / 10,
      });
    }
    if (!sets.length) continue;
    exercises.push({
      id: typeof exercise.id === 'string' && exercise.id ? exercise.id.slice(0, 80) : `exercise-${exercises.length}`,
      name: exercise.name.trim().slice(0, 80),
      sets,
    });
  }
  return {
    id: session.id.slice(0, 80),
    date: session.date,
    name: session.name.trim().slice(0, 80) || 'Workout',
    minutes: num(session.minutes, 45, 0, 600),
    kcal: num(session.kcal, 0, 0, 10_000),
    exercises,
    ...(typeof session.templateId === 'string' && session.templateId.trim()
      ? { templateId: session.templateId.trim().slice(0, 80) }
      : {}),
    at: num(session.at, 0, 0, Number.MAX_SAFE_INTEGER),
  };
}

function isStrengthTemplate(value: unknown): value is StrengthTemplate {
  if (!value || typeof value !== 'object') return false;
  const template = value as StrengthTemplate;
  return (
    typeof template.id === 'string' &&
    template.id.length > 0 &&
    typeof template.name === 'string' &&
    Array.isArray(template.exercises)
  );
}

function sanitizeTemplateExercises(raw: unknown): StrengthExercise[] {
  const exercises: StrengthExercise[] = [];
  for (const exercise of Array.isArray(raw) ? raw.slice(0, 30) : []) {
    if (!exercise || typeof exercise !== 'object') continue;
    if (typeof exercise.name !== 'string' || !exercise.name.trim()) continue;
    if (!Array.isArray(exercise.sets)) continue;
    const sets: StrengthSet[] = [];
    for (const set of exercise.sets.slice(0, 20)) {
      if (!set || typeof set !== 'object') continue;
      if (!Number.isFinite(set.reps) || !Number.isFinite(set.kg)) continue;
      const reps = Math.round(num(set.reps, 0, 0, 1_000));
      if (reps <= 0) continue;
      sets.push({
        reps,
        kg: Math.round(num(set.kg, 0, 0, 1_000) * 10) / 10,
      });
    }
    if (!sets.length) continue;
    exercises.push({
      id: typeof exercise.id === 'string' && exercise.id ? exercise.id.slice(0, 80) : `exercise-${exercises.length}`,
      name: exercise.name.trim().slice(0, 80),
      sets,
    });
  }
  return exercises;
}

function sanitizeStrengthTemplate(template: StrengthTemplate): StrengthTemplate {
  const safeId = template.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
  return {
    id: safeId || `template-${template.createdAt ?? 0}`,
    name: template.name.trim().slice(0, 80) || 'My routine',
    exercises: sanitizeTemplateExercises(template.exercises),
    createdAt: num(template.createdAt, 0, 0, Number.MAX_SAFE_INTEGER),
    at: num(template.at, 0, 0, Number.MAX_SAFE_INTEGER),
  };
}

function dedupeStrengthTemplates(templates: StrengthTemplate[]): StrengthTemplate[] {
  const byId = new Map<string, StrengthTemplate>();
  for (const template of templates) byId.set(template.id, template);
  return [...byId.values()].slice(0, 100);
}

const PROGRAMME_LIMIT = 20;

function sanitizeProgrammeDays(raw: unknown, templateIds: ReadonlySet<string>): ProgrammeDay[] {
  const byDay = new Map<number, ProgrammeDay>();
  for (const value of Array.isArray(raw) ? raw.slice(0, 28) : []) {
    if (!value || typeof value !== 'object') continue;
    const day = value as Partial<ProgrammeDay>;
    const weekday = Number(day.weekday);
    if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6) continue;
    if (typeof day.routineId !== 'string' || !day.routineId) continue;
    if (!templateIds.has(day.routineId)) continue;
    // A later row for the same weekday replaces the earlier one.
    byDay.set(weekday, { weekday, routineId: day.routineId.slice(0, 80) });
  }
  return [...byDay.values()].sort((a, b) => a.weekday - b.weekday);
}

function sanitizeProgramme(value: unknown, templateIds: ReadonlySet<string>): Programme | null {
  if (!value || typeof value !== 'object') return null;
  const programme = value as Partial<Programme>;
  if (typeof programme.id !== 'string' || !programme.id || programme.id.length > 120) return null;
  if (typeof programme.start !== 'string' || !isDateKey(programme.start)) return null;
  const rawWeeks = Number(programme.weeks);
  if (!Number.isFinite(rawWeeks)) return null;
  const days = sanitizeProgrammeDays(programme.days, templateIds);
  if (!days.length) return null;
  return {
    id: programme.id,
    name:
      typeof programme.name === 'string' && programme.name.trim()
        ? programme.name.trim().slice(0, 80)
        : 'My programme',
    start: weekStartKey(programme.start),
    weeks: Math.max(1, Math.min(52, Math.round(rawWeeks))),
    days,
    active: programme.active === true,
    createdAt: num(programme.createdAt, 0, 0, Number.MAX_SAFE_INTEGER),
    at: num(programme.at, 0, 0, Number.MAX_SAFE_INTEGER),
  };
}

function dedupeProgrammes(programmes: Programme[]): Programme[] {
  const byId = new Map<string, Programme>();
  for (const programme of programmes) {
    const current = byId.get(programme.id);
    if (!current || programme.at > current.at) byId.set(programme.id, programme);
  }
  const kept = [...byId.values()]
    .sort((a, b) => Number(b.active) - Number(a.active) || b.at - a.at)
    .slice(0, PROGRAMME_LIMIT);
  // Only one programme can be active; the first one in the list keeps it.
  let activeSeen = false;
  for (const programme of kept) {
    if (programme.active && !activeSeen) activeSeen = true;
    else programme.active = false;
  }
  return kept;
}

const MEASUREMENT_KEYS: MeasurementKey[] = ['waist', 'hips', 'chest', 'arm', 'thigh'];

function isMeasurement(value: unknown): value is Measurement {
  if (!value || typeof value !== 'object') return false;
  const measurement = value as Measurement;
  if (!isDate(measurement.date)) return false;
  return MEASUREMENT_KEYS.some((key) => Number.isFinite(measurement[key]));
}

function sanitizeMeasurement(measurement: Measurement): Measurement {
  const out: Measurement = { date: measurement.date };
  for (const key of MEASUREMENT_KEYS) {
    const value = measurement[key];
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
      out[key] = Math.round(num(value, 0, 0, 500) * 10) / 10;
    }
  }
  return out;
}

function dedupeMeasurements(logs: Measurement[]): Measurement[] {
  const byDate = new Map<string, Measurement>();
  for (const log of logs) byDate.set(log.date, log);
  return [...byDate.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
}

/** One owner for form ranges, store clamps and display precision. */
export const VITAL_RANGES: Record<VitalKey, { min: number; max: number; decimals: number }> = {
  bodyFat: { min: 1, max: 75, decimals: 1 },
  restingHr: { min: 20, max: 250, decimals: 0 },
  systolic: { min: 50, max: 300, decimals: 0 },
  diastolic: { min: 30, max: 200, decimals: 0 },
  sleepHours: { min: 0.1, max: 24, decimals: 1 },
  glucose: { min: 20, max: 600, decimals: 0 },
  ketones: { min: 0, max: 10, decimals: 1 },
};
const VITAL_KEYS = Object.keys(VITAL_RANGES) as VitalKey[];
/** Zero is a real lab result for ketones, but not for the other vitals. */
export const ZERO_ALLOWED: ReadonlySet<VitalKey> = new Set<VitalKey>(['ketones']);

function validVital(key: VitalKey, value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    (value > 0 || (value === 0 && ZERO_ALLOWED.has(key)))
  );
}

function isVital(value: unknown): value is VitalLog {
  if (!value || typeof value !== 'object') return false;
  const log = value as VitalLog;
  if (!isDate(log.date)) return false;
  return VITAL_KEYS.some((key) => validVital(key, log[key]));
}

function sanitizeVital(log: VitalLog): VitalLog {
  const next: VitalLog = { date: log.date };
  for (const key of VITAL_KEYS) {
    const value = log[key];
    if (!validVital(key, value)) continue;
    const range = VITAL_RANGES[key];
    const factor = 10 ** range.decimals;
    next[key] = Math.round(Math.min(range.max, Math.max(range.min, value)) * factor) / factor;
  }
  return next;
}

function dedupeVitals(logs: VitalLog[]): VitalLog[] {
  const byDate = new Map<string, VitalLog>();
  for (const log of logs) byDate.set(log.date, log);
  return [...byDate.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
}

function isNote(value: unknown): value is DailyNote {
  if (!value || typeof value !== 'object') return false;
  const note = value as DailyNote;
  return isDate(note.date) && typeof note.text === 'string';
}

function sanitizeNote(note: DailyNote): DailyNote | null {
  const text = note.text.replace(/\r\n/g, '\n').trim().slice(0, 2_000);
  if (!text) return null;
  return {
    date: note.date,
    text,
    at: num(note.at, 0, 0, Number.MAX_SAFE_INTEGER),
  };
}

function dedupeNotes(notes: DailyNote[]): DailyNote[] {
  const byDate = new Map<string, DailyNote>();
  for (const note of notes) {
    const current = byDate.get(note.date);
    if (!current || note.at >= current.at) byDate.set(note.date, note);
  }
  return [...byDate.values()];
}

function isPlanItem(value: unknown): value is PlannedMeal {
  if (!value || typeof value !== 'object') return false;
  const item = value as Partial<PlannedMeal>;
  const hasRecipe = typeof item.recipeId === 'string' && item.recipeId.length > 0;
  const hasFood = typeof item.foodId === 'string' && item.foodId.length > 0;
  return (
    typeof item.id === 'string' &&
    isDate(item.date) &&
    MEALS.includes(item.meal as Meal) &&
    (hasRecipe || hasFood) &&
    typeof item.servings === 'number' &&
    Number.isFinite(item.servings)
  );
}

function sanitizeBarcodeLink(value: unknown): BarcodeLink | null {
  if (!value || typeof value !== 'object') return null;
  const link = value as Partial<BarcodeLink>;
  if (typeof link.foodId !== 'string' || !link.foodId) return null;
  const code = normalizeBarcode(String(link.code ?? ''));
  if (!code) return null;
  return {
    code,
    foodId: link.foodId.slice(0, 80),
    at: num(link.at, 0, 0, Number.MAX_SAFE_INTEGER),
  };
}

function dedupeBarcodes(links: BarcodeLink[]): BarcodeLink[] {
  const byCode = new Map<string, BarcodeLink>();
  for (const link of links) {
    const current = byCode.get(link.code);
    if (!current || link.at >= current.at) byCode.set(link.code, link);
  }
  return [...byCode.values()];
}

function sanitizePlanItem(item: PlannedMeal): PlannedMeal {
  const base = {
    id: item.id.slice(0, 80),
    date: item.date,
    meal: item.meal,
    servings: Math.round(num(item.servings, 1, 1, 12)),
  };
  // Prefer recipeId when a malformed row carries both, matching older saves.
  if (typeof item.recipeId === 'string' && item.recipeId.length > 0) {
    return { ...base, recipeId: item.recipeId.slice(0, 80) };
  }
  return { ...base, foodId: (item.foodId ?? '').slice(0, 80) };
}

function sanitizePlanWeekItem(value: unknown): PlanWeekItem | null {
  if (!value || typeof value !== 'object') return null;
  const item = value as Partial<PlanWeekItem>;
  const day = Number(item.day);
  if (!Number.isInteger(day) || day < 0 || day > 6) return null;
  if (!MEALS.includes(item.meal as Meal)) return null;
  const hasRecipe = typeof item.recipeId === 'string' && item.recipeId.length > 0;
  const hasFood = typeof item.foodId === 'string' && item.foodId.length > 0;
  // A saved item names exactly one source: a recipe or a single food.
  if (hasRecipe === hasFood) return null;
  return {
    day,
    meal: item.meal as Meal,
    ...(hasRecipe
      ? { recipeId: (item.recipeId as string).slice(0, 80) }
      : { foodId: (item.foodId as string).slice(0, 80) }),
    servings: Math.max(1, Math.min(12, Math.round(num(item.servings, 1, 1, 12)))),
  };
}

function sanitizePlanWeek(value: unknown): PlanWeek | null {
  if (!value || typeof value !== 'object') return null;
  const week = value as Partial<PlanWeek>;
  if (typeof week.id !== 'string' || !week.id || week.id.length > 120) return null;
  if (!Array.isArray(week.items)) return null;
  const items: PlanWeekItem[] = [];
  for (const rawItem of week.items.slice(0, 200)) {
    const item = sanitizePlanWeekItem(rawItem);
    if (item) items.push(item);
  }
  if (!items.length) return null;
  return {
    id: week.id,
    name:
      typeof week.name === 'string' && week.name.trim()
        ? week.name.trim().slice(0, 80)
        : 'My week',
    items,
    createdAt: num(week.createdAt, 0, 0, Number.MAX_SAFE_INTEGER),
    at: num(week.at, 0, 0, Number.MAX_SAFE_INTEGER),
  };
}

function dedupePlanWeeks(weeks: PlanWeek[]): PlanWeek[] {
  const byId = new Map<string, PlanWeek>();
  for (const week of weeks) {
    const current = byId.get(week.id);
    if (!current || week.at > current.at) byId.set(week.id, week);
  }
  return trimPlanWeeks([...byId.values()]);
}

function isFood(value: unknown): value is Food {
  if (!value || typeof value !== 'object') return false;
  const food = value as Food;
  return (
    typeof food.id === 'string' &&
    typeof food.name === 'string' &&
    food.name.trim().length > 0 &&
    Number.isFinite(food.kcal)
  );
}

function sanitizeFood(food: Food): Food {
  const restrictions = sanitizeStoredRestrictions(food.restrictions);
  return {
    id: food.id,
    name: food.name.trim().slice(0, 80),
    kcal: num(food.kcal, 0, 0, 10_000),
    p: num(food.p, 0, 0, 1_000),
    c: num(food.c, 0, 0, 1_000),
    f: num(food.f, 0, 0, 1_000),
    fiber: num(food.fiber, 0, 0, 1_000),
    sugar: optionalNutrient(food.sugar, 1_000),
    satFat: optionalNutrient(food.satFat, 1_000),
    sodium: optionalNutrient(food.sodium, 100_000),
    micros: sanitizeExtraMicros(food.micros),
    // A portion cannot be zero-length: the sheet divides by these.
    sg: num(food.sg, 100, 1, 5_000),
    sl: typeof food.sl === 'string' && food.sl.trim() ? food.sl.trim().slice(0, 40) : '100 g',
    cat: 'snacks',
    ...(restrictions ? { restrictions } : {}),
  };
}

function isRecipe(value: unknown): value is Recipe {
  if (!value || typeof value !== 'object') return false;
  const recipe = value as Recipe;
  return (
    typeof recipe.id === 'string' &&
    recipe.id.length > 0 &&
    typeof recipe.name === 'string' &&
    recipe.name.trim().length > 0 &&
    Number.isFinite(recipe.servings) &&
    Array.isArray(recipe.ingredients)
  );
}

function sanitizeRecipe(recipe: Recipe): Recipe {
  const merged = new Map<string, number>();
  let droppedIngredient = recipe.ingredients.length > 100;
  for (const item of recipe.ingredients.slice(0, 100)) {
    if (!item || typeof item.foodId !== 'string' || !item.foodId) {
      droppedIngredient = true;
      continue;
    }
    const gramsValue = num(item.grams, 0, 0, 5_000);
    if (gramsValue <= 0) {
      droppedIngredient = true;
      continue;
    }
    const foodId = item.foodId.slice(0, 80);
    merged.set(foodId, Math.min(5_000, (merged.get(foodId) ?? 0) + gramsValue));
  }
  return {
    id: recipe.id.startsWith('recipe-') ? recipe.id.slice(0, 80) : `recipe-${recipe.id}`.slice(0, 80),
    name: recipe.name.trim().slice(0, 80) || 'Recipe',
    servings: Math.round(num(recipe.servings, 1, 1, 100)),
    ingredients: [...merged].map(([foodId, grams]) => ({ foodId, grams })),
    createdAt: num(recipe.createdAt, 0, 0, Number.MAX_SAFE_INTEGER),
    // Legacy/imported recipes have no trustworthy ingredient-level tags yet.
    restrictionTrust:
      recipe.restrictionTrust === 'complete' && !droppedIngredient ? 'complete' : 'unknown',
  };
}

function dedupeRecipes(recipes: Recipe[]): Recipe[] {
  const byId = new Map<string, Recipe>();
  for (const recipe of recipes) byId.set(recipe.id, recipe);
  return [...byId.values()].slice(0, 500);
}

function isPlate(value: unknown): value is Plate {
  if (!value || typeof value !== 'object') return false;
  const plate = value as Plate;
  return (
    typeof plate.id === 'string' &&
    plate.id.length > 0 &&
    typeof plate.name === 'string' &&
    Array.isArray(plate.items)
  );
}

function sanitizePlate(plate: Plate): Plate {
  const items: PlateItem[] = [];
  for (const item of plate.items) {
    if (!item || typeof item !== 'object') continue;
    if (typeof item.name !== 'string' || !item.name.trim()) continue;
    if (!Number.isFinite(item.kcal)) continue;
    items.push({
      name: item.name.trim().slice(0, 80),
      foodId: typeof item.foodId === 'string' && item.foodId ? item.foodId.slice(0, 80) : undefined,
      grams:
        item.grams === undefined ? undefined : num(item.grams, 0, 0, 100_000),
      kcal: num(item.kcal, 0, 0, 100_000),
      p: num(item.p, 0, 0, 10_000),
      c: num(item.c, 0, 0, 10_000),
      f: num(item.f, 0, 0, 10_000),
      fiber: num(item.fiber, 0, 0, 10_000),
      sugar: optionalNutrient(item.sugar, 10_000),
      satFat: optionalNutrient(item.satFat, 10_000),
      sodium: optionalNutrient(item.sodium, 100_000),
      micros: sanitizeExtraMicros(item.micros),
    });
  }
  const safeId = plate.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
  return {
    id: safeId || `plate-${plate.at ?? 0}`,
    name: plate.name.trim().slice(0, 80) || 'Plate',
    items,
    createdAt: num(plate.createdAt, 0, 0, Number.MAX_SAFE_INTEGER),
    at: num(plate.at, 0, 0, Number.MAX_SAFE_INTEGER),
  };
}

function dedupePlates(plates: Plate[]): Plate[] {
  const byId = new Map<string, Plate>();
  for (const plate of plates) byId.set(plate.id, plate);
  return [...byId.values()].slice(0, 100);
}

function dedupeWeights(logs: WeightLog[]): WeightLog[] {
  const byDate = new Map<string, WeightLog>();
  for (const log of logs) byDate.set(log.date, log);
  return [...byDate.values()];
}

function isPlanWeekShape(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  const week = value as Partial<PlanWeek>;
  if (typeof week.id !== 'string' || !week.id || typeof week.name !== 'string') return false;
  if (typeof week.createdAt !== 'number' || !Number.isFinite(week.createdAt)) return false;
  if (typeof week.at !== 'number' || !Number.isFinite(week.at)) return false;
  if (!Array.isArray(week.items) || !week.items.length) return false;
  return week.items.every((raw) => {
    if (!raw || typeof raw !== 'object') return false;
    const item = raw as Partial<PlanWeekItem>;
    const hasRecipe = typeof item.recipeId === 'string' && item.recipeId.length > 0;
    const hasFood = typeof item.foodId === 'string' && item.foodId.length > 0;
    return (
      Number.isInteger(item.day) &&
      (item.day as number) >= 0 &&
      (item.day as number) <= 6 &&
      MEALS.includes(item.meal as Meal) &&
      hasRecipe !== hasFood &&
      typeof item.servings === 'number' &&
      Number.isFinite(item.servings) &&
      item.servings >= 1 &&
      item.servings <= 12
    );
  });
}

function isProgrammeShape(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  const programme = value as Partial<Programme>;
  if (typeof programme.id !== 'string' || !programme.id || typeof programme.name !== 'string') return false;
  if (typeof programme.start !== 'string' || !isDateKey(programme.start)) return false;
  if (
    typeof programme.weeks !== 'number' ||
    !Number.isInteger(programme.weeks) ||
    programme.weeks < 1 ||
    programme.weeks > 52
  ) {
    return false;
  }
  if (typeof programme.active !== 'boolean') return false;
  if (typeof programme.createdAt !== 'number' || !Number.isFinite(programme.createdAt)) return false;
  if (typeof programme.at !== 'number' || !Number.isFinite(programme.at)) return false;
  if (!Array.isArray(programme.days) || !programme.days.length || programme.days.length > 7) return false;
  return programme.days.every((raw) => {
    if (!raw || typeof raw !== 'object') return false;
    const day = raw as Partial<ProgrammeDay>;
    return (
      Number.isInteger(day.weekday) &&
      (day.weekday as number) >= 0 &&
      (day.weekday as number) <= 6 &&
      typeof day.routineId === 'string' &&
      day.routineId.length > 0
    );
  });
}

const CLEAN_RECORD_CHECKS = [
  ['entries', isEntry],
  ['workouts', isWorkout],
  ['weights', isWeight],
  ['water', isWater],
  ['fasts', isFast],
  ['strength', isStrengthSession],
  ['templates', isStrengthTemplate],
  ['measurements', isMeasurement],
  ['vitals', isVital],
  ['notes', isNote],
  ['plan', isPlanItem],
  ['barcodes', (value: unknown) => sanitizeBarcodeLink(value) !== null],
  ['plates', isPlate],
  ['favorites', (value: unknown) => typeof value === 'string'],
  ['customFoods', isFood],
  ['recipes', isRecipe],
  // Added in 2.4.0: a mirror from before saved weeks or programmes is migrated
  // instead of adopted, so those arrays always exist after hydration.
  ['planWeeks', isPlanWeekShape],
  ['programmes', isProgrammeShape],
] as const;

/**
 * The sync mirror is written by this module, so a clean snapshot can skip the
 * full migration pass on a warm launch. Anything old, incomplete or edited by
 * hand fails these shape checks and falls back to migrate().
 */
function isCleanState(value: unknown): value is AppState {
  if (!value || typeof value !== 'object') return false;
  const data = value as Partial<AppState>;
  if (data.version !== 3 || data.clean !== true) return false;
  if (typeof data.savedAt !== 'number' || typeof data.onboarded !== 'boolean') return false;
  if (!data.settings?.profile || !data.settings.habits || !data.settings.coach) return false;
  if (typeof data.settings.manual !== 'boolean' || !data.settings.manualTargets) return false;
  // A mirror from before custom micronutrient targets is not clean: migrate it
  // instead of adopting a state where the field is missing.
  if (!data.settings.microTargets || typeof data.settings.microTargets !== 'object') return false;
  if (!data.portions || typeof data.portions !== 'object') return false;
  for (const grams of Object.values(data.portions)) {
    if (typeof grams !== 'number' || !Number.isFinite(grams) || grams <= 0) return false;
  }
  for (const [key, check] of CLEAN_RECORD_CHECKS) {
    const list = data[key];
    if (!Array.isArray(list) || !list.every((item) => check(item))) return false;
  }
  return true;
}

function adopt(next: AppState): void {
  state = next;
  boostsCache = null;
  invalidateFoods();
  for (const listener of listeners) listener();
}

export function hydrate(loaded: unknown): void {
  adopt(migrate(loaded));
}

/** Warm path for localStorage; falls back to full migration when not clean. */
export function hydrateMirror(loaded: unknown): void {
  if (isCleanState(loaded)) {
    adopt(loaded);
    return;
  }
  const migrated = migrate(loaded);
  adopt(migrated);
  // Upgrade the mirror once so the next launch can take the fast path. This
  // deliberately does not write IndexedDB, which may still hold a newer state.
  writeMirror(migrated);
}

/* ---------------------------------------------------------------- foods -- */

let indexCache: SearchIndex | null = null;
let foodsCache: Food[] | null = null;
let recipeMapCache: Map<string, Food> | null = null;

/** Ingredients are foods, custom foods and built-ins — never another recipe. */
function ingredientFood(id: string): Food | undefined {
  return state.customFoods.find((food) => food.id === id) ?? FOOD_BY_ID.get(id);
}

function recipeMap(): Map<string, Food> {
  if (!recipeMapCache) {
    const map = new Map<string, Food>();
    for (const recipe of state.recipes) {
      const food = recipeFood(recipe, ingredientFood);
      if (food) map.set(food.id, food);
    }
    recipeMapCache = map;
  }
  return recipeMapCache;
}

function invalidateFoods(): void {
  indexCache = null;
  foodsCache = null;
  recipeMapCache = null;
}

/** Recipes first, then custom foods, then the starter database. Cached. */
export function allFoods(): Food[] {
  if (foodsCache) return foodsCache;
  const recipes = recipeMap();
  foodsCache =
    recipes.size || state.customFoods.length
      ? [...recipes.values(), ...state.customFoods, ...FOODS]
      : FOODS;
  return foodsCache;
}

export function foodIndex(): SearchIndex {
  if (!indexCache) indexCache = buildIndex(allFoods());
  return indexCache;
}

export function findFood(id: string | undefined): Food | undefined {
  if (!id) return undefined;
  return (
    recipeMap().get(id) ??
    state.customFoods.find((food) => food.id === id) ??
    FOOD_BY_ID.get(id)
  );
}

/* -------------------------------------------------------------- barcodes -- */

/** Resolve a scanned code through the local link table; no catalog request. */
export function lookupBarcode(raw: string): Food | undefined {
  const code = normalizeBarcode(raw);
  if (!code) return undefined;
  const link = state.barcodes.find((item) => item.code === code);
  return link ? findFood(link.foodId) : undefined;
}

export function linkBarcode(raw: string, foodId: string): BarcodeLink | null {
  const code = normalizeBarcode(raw);
  if (!code || !findFood(foodId)) return null;
  state.barcodes = state.barcodes.filter((link) => link.code !== code);
  const link: BarcodeLink = { code, foodId, at: Date.now() };
  state.barcodes.push(link);
  commit();
  return link;
}

export function unlinkBarcode(raw: string): boolean {
  const code = normalizeBarcode(raw);
  if (!code) return false;
  const before = state.barcodes.length;
  state.barcodes = state.barcodes.filter((link) => link.code !== code);
  if (state.barcodes.length === before) return false;
  commit();
  return true;
}

export function barcodeLinks(): Array<BarcodeLink & { food: Food }> {
  return state.barcodes
    .map((link) => {
      const food = findFood(link.foodId);
      return food ? { ...link, food } : null;
    })
    .filter((link): link is BarcodeLink & { food: Food } => link !== null)
    .sort((a, b) => b.at - a.at);
}

export function recipesAsFoods(): Food[] {
  return [...recipeMap().values()];
}

export function recipeById(id: string): Recipe | undefined {
  return state.recipes.find((recipe) => recipe.id === id);
}

type RecipeInput = { name: string; servings: number; ingredients: RecipeIngredient[] };

function mergeRecipeIngredients(ingredients: RecipeIngredient[]): RecipeIngredient[] {
  const merged = new Map<string, number>();
  for (const item of ingredients) {
    if (!item || !ingredientFood(item.foodId)) continue;
    const gramsValue = Math.round(item.grams);
    if (!Number.isFinite(gramsValue) || gramsValue <= 0) continue;
    merged.set(item.foodId, Math.min(5_000, (merged.get(item.foodId) ?? 0) + gramsValue));
  }
  return [...merged].map(([foodId, grams]) => ({ foodId, grams }));
}

function recipeFromInput(
  input: RecipeInput,
  id: string,
  createdAt: number,
  restrictionTrust: Recipe['restrictionTrust'],
  ingredients: RecipeIngredient[]
): Recipe | null {
  if (!ingredients.length) return null;
  return {
    id,
    name: input.name.trim().slice(0, 80) || 'My recipe',
    servings: Math.round(num(input.servings, 1, 1, 100)),
    ingredients,
    createdAt,
    restrictionTrust,
  };
}

export function addRecipe(input: RecipeInput): Recipe | null {
  const ingredients = mergeRecipeIngredients(input.ingredients);
  // A new recipe is confirmed for the coach only when every ingredient it
  // actually keeps has a complete tag set. A composite start becomes an
  // explicit Coach check instead of a false claim of readiness.
  const trust = ingredientsFullyTagged(ingredients) ? 'complete' : 'unknown';
  const recipe = recipeFromInput(input, `recipe-${uid()}`, Date.now(), trust, ingredients);
  if (!recipe) return null;
  state.recipes.push(recipe);
  invalidateFoods();
  commit();
  return recipe;
}

function ingredientsFullyTagged(ingredients: RecipeIngredient[]): boolean {
  if (!ingredients.length) return false;
  return ingredients.every((item) => {
    const food = ingredientFood(item.foodId);
    return Boolean(food && resolveFoodRestrictions(food, state.settings.coach.overrides).complete);
  });
}

export function updateRecipe(id: string, input: RecipeInput): Recipe | null {
  const index = state.recipes.findIndex((recipe) => recipe.id === id);
  if (index < 0) return null;
  const existing = state.recipes[index];
  const merged = mergeRecipeIngredients(input.ingredients);
  if (!merged.length) return null;
  // Trust belongs to the ingredient list that was confirmed. A name or serving
  // edit keeps it; changing the list returns the recipe to the explicit Coach
  // check, even when every new ingredient happens to be fully tagged.
  const listChanged =
    merged.length !== existing.ingredients.length ||
    merged.some((item, index) => {
      const before = existing.ingredients[index];
      return !before || before.foodId !== item.foodId || before.grams !== item.grams;
    });
  const trust =
    !listChanged && existing.restrictionTrust === 'complete' && ingredientsFullyTagged(merged)
      ? 'complete'
      : 'unknown';
  const recipe = recipeFromInput(input, id, existing.createdAt, trust, merged);
  if (!recipe) return null;
  state.recipes[index] = recipe;
  invalidateFoods();
  commit();
  return recipe;
}

export interface RecipeImportFood {
  id: string;
  name: string;
}

/** Foods an imported recipe may use: custom foods first, then the starter table. */
export function recipeImportFoods(): RecipeImportFood[] {
  const seen = new Set<string>();
  const out: RecipeImportFood[] = [];
  for (const food of [...state.customFoods, ...FOODS]) {
    if (seen.has(food.id)) continue;
    seen.add(food.id);
    out.push({ id: food.id, name: food.name });
  }
  return out;
}

export interface ImportedRecipeInput {
  name: string;
  servings: number;
  ingredients: RecipeIngredient[];
}

/**
 * Add imported recipes in one commit. Names already in the book are skipped,
 * missing or bad ingredients are dropped again, and imported recipes start
 * with unknown coach trust until the explicit Coach check confirms them.
 */
export function importRecipes(inputs: ImportedRecipeInput[]): { added: number } {
  // Only names saved before this batch are duplicates: two recipes with the
  // same name in one file both import, so an exported recipe book round trips.
  const names = new Set(state.recipes.map((recipe) => recipe.name.trim().toLowerCase()));
  const now = Date.now();
  let added = 0;
  for (const input of inputs) {
    const name = String(input?.name ?? '').trim().slice(0, 80);
    const key = name.toLowerCase();
    if (!name || names.has(key)) continue;
    const merged = mergeRecipeIngredients(input.ingredients ?? []);
    if (!merged.length) continue;
    const recipe = recipeFromInput(
      { name, servings: input.servings, ingredients: merged },
      `recipe-${uid()}`,
      now,
      'unknown',
      merged
    );
    if (!recipe) continue;
    state.recipes.push(recipe);
    added++;
  }
  if (added) {
    invalidateFoods();
    commit();
  }
  return { added };
}

export function removeRecipe(id: string): void {
  const before = state.recipes.length;
  state.recipes = state.recipes.filter((recipe) => recipe.id !== id);
  if (state.recipes.length === before) return;
  state.favorites = state.favorites.filter((foodId) => foodId !== id);
  state.plan = state.plan.filter((item) => item.recipeId !== id);
  state.barcodes = state.barcodes.filter((link) => link.foodId !== id);
  invalidateFoods();
  commit();
}

/* --------------------------------------------------------------- selectors */

export function targets(): Targets {
  return state.settings.manual
    ? state.settings.manualTargets
    : autoTargets(state.settings.profile);
}

/** Custom targets only. Missing keys use the reference for the current profile. */
export function microTargets(): MicroTargets {
  return state.settings.microTargets;
}

export function entriesForMeal(date: string, meal: Meal): Entry[] {
  return state.entries.filter((entry) => entry.date === date && entry.meal === meal);
}

export function totalsFor(date: string): Macro {
  let kcal = 0;
  let p = 0;
  let c = 0;
  let f = 0;
  let fiber = 0;
  for (const entry of state.entries) {
    if (entry.date !== date) continue;
    kcal += entry.kcal;
    p += entry.p;
    c += entry.c;
    f += entry.f;
    fiber += entry.fiber;
  }
  return { kcal, p, c, f, fiber };
}

export function burnedFor(date: string): number {
  let total = 0;
  for (const workout of state.workouts) if (workout.date === date) total += workout.kcal;
  for (const session of state.strength) if (session.date === date) total += session.kcal;
  return total;
}

export function workoutsFor(date: string): Workout[] {
  return state.workouts.filter((workout) => workout.date === date);
}

/* --------------------------------------------------------------- wellness */

export function waterFor(date: string): number {
  return state.water.find((log) => log.date === date)?.ml ?? 0;
}

export function addWater(date: string, deltaMl: number): void {
  if (!Number.isFinite(deltaMl) || deltaMl === 0) return;
  const existing = state.water.find((log) => log.date === date);
  const next = Math.max(0, Math.min(10_000, Math.round((existing?.ml ?? 0) + deltaMl)));
  if (existing) {
    if (next === 0) state.water = state.water.filter((log) => log.date !== date);
    else existing.ml = next;
  } else if (next > 0) {
    state.water.push({ date, ml: next });
  }
  commit();
}

export function activeFast(): Fast | undefined {
  return state.fasts.find((fast) => fast.end === undefined);
}

export function fastsSorted(): Fast[] {
  return [...state.fasts].sort((a, b) => b.start - a.start);
}

export function startFast(goalHours: number): Fast {
  const running = activeFast();
  if (running) return running;
  const fast: Fast = {
    id: uid(),
    start: Date.now(),
    goalHours: Math.max(10, Math.min(48, Math.round(goalHours))),
  };
  state.fasts.push(fast);
  commit();
  return fast;
}

export function endFast(): void {
  const fast = activeFast();
  if (!fast) return;
  fast.end = Math.max(fast.start + 60_000, Date.now());
  commit();
}

export function strengthFor(date: string): StrengthSession[] {
  return state.strength
    .filter((session) => session.date === date)
    .sort((a, b) => b.at - a.at);
}

export function strengthSorted(): StrengthSession[] {
  return [...state.strength].sort((a, b) => (a.date === b.date ? b.at - a.at : b.date.localeCompare(a.date)));
}

export function lastStrengthSession(): StrengthSession | undefined {
  return strengthSorted()[0];
}

/** Trim names and drop sets with no reps; add and edit share this rule. */
function cleanStrengthExercises(raw: StrengthExercise[]): StrengthExercise[] {
  return raw
    .map((exercise) => ({
      ...exercise,
      name: exercise.name.trim(),
      sets: exercise.sets.filter((set) => set.reps > 0 && set.kg >= 0),
    }))
    .filter((exercise) => exercise.name && exercise.sets.length);
}

export function addStrengthSession(input: {
  date: string;
  name: string;
  minutes: number;
  exercises: StrengthExercise[];
  /** Routine the workout was started from. */
  templateId?: string;
}): StrengthSession | null {
  const exercises = cleanStrengthExercises(input.exercises);
  if (!exercises.length) return null;
  const minutes = Math.max(1, Math.min(600, Math.round(input.minutes)));
  const session: StrengthSession = {
    id: uid(),
    date: input.date,
    name: input.name.trim() || 'Workout',
    minutes,
    kcal: exerciseBurn(3.5, state.settings.profile.weightKg, minutes),
    exercises,
    ...(typeof input.templateId === 'string' && input.templateId.trim()
      ? { templateId: input.templateId.trim().slice(0, 80) }
      : {}),
    at: Date.now(),
  };
  state.strength.push(session);
  commit();
  return session;
}

/**
 * Replace a saved session in place. Its id and saved order are kept, so an
 * edit does not become a second workout. The burn is re-priced only when the
 * minutes change, because the old burn belonged to the old duration.
 */
export function updateStrengthSession(
  id: string,
  input: {
    date: string;
    name: string;
    minutes: number;
    exercises: StrengthExercise[];
  }
): StrengthSession | null {
  const session = state.strength.find((item) => item.id === id);
  if (!session) return null;
  const exercises = cleanStrengthExercises(input.exercises);
  if (!exercises.length) return null;
  const minutes = Math.max(1, Math.min(600, Math.round(input.minutes)));
  session.date = input.date;
  session.name = input.name.trim() || 'Workout';
  // Keep the captured burn when only sets or notes change. Re-price it only
  // when the duration changes, because that is what the burn was based on.
  if (minutes !== session.minutes) {
    session.kcal = exerciseBurn(3.5, state.settings.profile.weightKg, minutes);
  }
  session.minutes = minutes;
  session.exercises = exercises;
  commit();
  return session;
}

export function removeStrengthSession(id: string): void {
  state.strength = state.strength.filter((session) => session.id !== id);
  commit();
}

/* -------------------------------------------------------------- routines -- */

/** Saved routines, most recently used first. */
export function strengthTemplates(): StrengthTemplate[] {
  return [...state.templates].sort((a, b) => b.at - a.at || a.name.localeCompare(b.name));
}

export function strengthTemplateById(id: string): StrengthTemplate | undefined {
  return state.templates.find((template) => template.id === id);
}

/**
 * Save a routine from an exercise list. Load targets are kept so the next
 * session starts near the working weight, but they are targets, not history.
 */
export function addStrengthTemplate(input: {
  name: string;
  exercises: StrengthExercise[];
}): StrengthTemplate | null {
  const exercises = sanitizeTemplateExercises(input.exercises);
  if (!exercises.length) return null;
  const at = Date.now();
  const template: StrengthTemplate = {
    id: `template-${uid()}`,
    name: input.name.trim().slice(0, 80) || 'My routine',
    exercises,
    createdAt: at,
    at,
  };
  state.templates.push(template);
  if (state.templates.length > 100) {
    const keep = new Set(
      [...state.templates]
        .sort((a, b) => b.at - a.at)
        .slice(0, 100)
        .map((item) => item.id)
    );
    state.templates = state.templates.filter((item) => keep.has(item.id));
  }
  commit();
  return template;
}

export function renameStrengthTemplate(id: string, name: string): boolean {
  const template = strengthTemplateById(id);
  const value = name.trim().slice(0, 80);
  if (!template || !value) return false;
  template.name = value;
  commit();
  return true;
}

/**
 * Replace a routine's name, exercises, order and target sets in place.
 * The id and creation time stay; editing does not count as using the routine.
 */
export function updateStrengthTemplate(
  id: string,
  input: { name: string; exercises: StrengthExercise[] }
): StrengthTemplate | null {
  const template = strengthTemplateById(id);
  if (!template) return null;
  const exercises = sanitizeTemplateExercises(input.exercises);
  if (!exercises.length) return null;
  template.name = input.name.trim().slice(0, 80) || 'My routine';
  template.exercises = exercises;
  commit();
  return template;
}

/** Mark a routine as just used so it moves to the top of the list. */
export function touchStrengthTemplate(id: string): void {
  const template = strengthTemplateById(id);
  if (!template) return;
  template.at = Date.now();
  commit();
}

export function removeStrengthTemplate(id: string): void {
  const before = state.templates.length;
  state.templates = state.templates.filter((template) => template.id !== id);
  let changed = state.templates.length !== before;
  // Programmes that planned this routine lose those days; an empty
  // programme is removed because it no longer has anything to show.
  for (const programme of state.programmes) {
    const days = programme.days.filter((day) => day.routineId !== id);
    if (days.length !== programme.days.length) {
      programme.days = days;
      changed = true;
    }
  }
  const kept = state.programmes.filter((programme) => programme.days.length > 0);
  if (kept.length !== state.programmes.length) {
    state.programmes = kept;
    changed = true;
  }
  if (changed) commit();
}

/* ----------------------------------------------------------- programmes -- */

export interface ProgrammeInput {
  name: string;
  start: string;
  weeks: number;
  days: ProgrammeDay[];
}

function cleanProgrammeInput(
  input: ProgrammeInput
): { name: string; start: string; weeks: number; days: ProgrammeDay[] } | null {
  if (!input || typeof input.start !== 'string' || !isDateKey(input.start)) return null;
  const weeksRaw = Number(input.weeks);
  if (!Number.isFinite(weeksRaw)) return null;
  const weeks = Math.round(weeksRaw);
  if (weeks < 1 || weeks > 52) return null;
  const templateIds = new Set(state.templates.map((template) => template.id));
  const days = sanitizeProgrammeDays(input.days, templateIds);
  if (!days.length) return null;
  const name = typeof input.name === 'string' ? input.name.trim().slice(0, 80) : '';
  return { name: name || 'My programme', start: weekStartKey(input.start), weeks, days };
}

/** Saved programmes: the active one first, then most recently added. */
export function programmesSorted(): Programme[] {
  return [...state.programmes].sort(
    (a, b) => Number(b.active) - Number(a.active) || b.at - a.at || a.name.localeCompare(b.name)
  );
}

export function activeProgramme(): Programme | undefined {
  return state.programmes.find((programme) => programme.active);
}

export function programmeById(id: string): Programme | undefined {
  return state.programmes.find((programme) => programme.id === id);
}

/**
 * Create a programme from routines. A new programme becomes the active one so
 * the Train card starts showing it right away; the start date snaps back to
 * the Monday of its week.
 */
export function addProgramme(input: ProgrammeInput): Programme | null {
  const clean = cleanProgrammeInput(input);
  if (!clean) return null;
  const at = Date.now();
  const programme: Programme = {
    id: `programme-${uid()}`,
    ...clean,
    active: true,
    createdAt: at,
    at,
  };
  for (const existing of state.programmes) existing.active = false;
  state.programmes = dedupeProgrammes([...state.programmes, programme]);
  commit();
  return programmeById(programme.id) ?? null;
}

/** Change a programme's name, start, length or days in place. */
export function updateProgramme(id: string, input: ProgrammeInput): Programme | null {
  const programme = programmeById(id);
  if (!programme) return null;
  const clean = cleanProgrammeInput(input);
  if (!clean) return null;
  Object.assign(programme, clean);
  commit();
  return programme;
}

/** Make one programme the active one; the others stop being active. */
export function setActiveProgramme(id: string): boolean {
  const programme = programmeById(id);
  if (!programme) return false;
  if (!programme.active) {
    for (const item of state.programmes) item.active = item.id === id;
    commit();
  }
  return true;
}

/** Stop showing a programme on Train; saved data stays. */
export function stopProgramme(id: string): boolean {
  const programme = programmeById(id);
  if (!programme) return false;
  if (!programme.active) return true;
  programme.active = false;
  commit();
  return true;
}

export function removeProgramme(id: string): Programme | null {
  const programme = programmeById(id);
  if (!programme) return null;
  state.programmes = state.programmes.filter((item) => item.id !== id);
  commit();
  return programme;
}

/* ------------------------------------------------------------- csv import -- */

export interface ImportedEntry {
  date: string;
  meal: Meal;
  name: string;
  kcal: number;
  p: number;
  c: number;
  f: number;
  fiber?: number;
  sugar?: number;
  satFat?: number;
  sodium?: number;
  micros?: ExtraMicros;
  grams?: number;
}

/**
 * Append diary rows from a CSV export. A row that matches an existing entry on
 * date, meal, name and rounded calories is treated as the same meal and skipped,
 * so importing the same file twice does not double the diary.
 */
export function addImportedEntries(rows: ImportedEntry[]): { added: number; skipped: number } {
  const signature = (date: string, meal: string, name: string, kcal: number): string =>
    `${date}|${meal}|${name.trim().toLowerCase()}|${Math.round(kcal)}`;
  // Count matching rows already in the diary, so re-importing a file with two
  // identical items (two coffees) skips both, while a first import keeps both.
  const remaining = new Map<string, number>();
  for (const entry of state.entries) {
    const key = signature(entry.date, entry.meal, entry.name, entry.kcal);
    remaining.set(key, (remaining.get(key) ?? 0) + 1);
  }
  let added = 0;
  let skipped = 0;
  const at = Date.now();
  for (const row of rows) {
    const name = row.name.trim().slice(0, 80);
    if (!name || !isDate(row.date) || !MEALS.includes(row.meal) || !Number.isFinite(row.kcal)) {
      skipped++;
      continue;
    }
    const key = signature(row.date, row.meal, name, row.kcal);
    const matches = remaining.get(key) ?? 0;
    if (matches > 0) {
      remaining.set(key, matches - 1);
      skipped++;
      continue;
    }
    state.entries.push({
      id: uid(),
      date: row.date,
      meal: row.meal,
      name,
      kcal: Math.round(num(row.kcal, 0, 0, 100_000)),
      p: Math.round(num(row.p, 0, 0, 10_000) * 10) / 10,
      c: Math.round(num(row.c, 0, 0, 10_000) * 10) / 10,
      f: Math.round(num(row.f, 0, 0, 10_000) * 10) / 10,
      fiber: Math.round(num(row.fiber, 0, 0, 10_000) * 10) / 10,
      ...(row.sugar !== undefined ? { sugar: Math.round(num(row.sugar, 0, 0, 10_000) * 10) / 10 } : {}),
      ...(row.satFat !== undefined ? { satFat: Math.round(num(row.satFat, 0, 0, 10_000) * 10) / 10 } : {}),
      ...(row.sodium !== undefined ? { sodium: Math.round(num(row.sodium, 0, 0, 100_000)) } : {}),
      ...(sanitizeExtraMicros(row.micros) ? { micros: sanitizeExtraMicros(row.micros) } : {}),
      ...(row.grams !== undefined ? { grams: Math.round(num(row.grams, 0, 0, 100_000)) } : {}),
      quick: true,
      at: at + added,
    });
    added++;
  }
  if (added) commit();
  return { added, skipped };
}

/* ---------------------------------------------------------- health import -- */

export interface HealthImportApplyRow {
  date: string;
  weightKg?: number;
  vitals?: Partial<Omit<VitalLog, 'date'>>;
}

/**
 * Apply validated health-import rows in one commit. Existing weigh-ins are
 * kept, and an imported vital fills only an empty field on that date. Rows are
 * applied oldest first so the latest weigh-in sets the profile weight.
 */
export function applyHealthImport(
  rows: readonly HealthImportApplyRow[]
): { weights: number; vitals: number } {
  let weights = 0;
  let vitals = 0;
  const sorted = rows
    .filter((row) => isDate(row.date))
    .sort((a, b) => a.date.localeCompare(b.date));
  for (const row of sorted) {
    if (row.weightKg !== undefined && Number.isFinite(row.weightKg) && row.weightKg > 0) {
      if (!state.weights.some((log) => log.date === row.date)) {
        const kg = Math.round(row.weightKg * 10) / 10;
        state.weights.push({ date: row.date, kg, profileBefore: state.settings.profile.weightKg });
        const latest = latestWeight();
        if (latest && row.date >= latest.date) state.settings.profile.weightKg = kg;
        weights++;
      }
    }
    if (!row.vitals) continue;
    let day = vitalsFor(row.date);
    for (const key of VITAL_KEYS) {
      const value = row.vitals[key];
      if (!validVital(key, value)) continue;
      if (day && day[key] !== undefined) continue;
      const range = VITAL_RANGES[key];
      const factor = 10 ** range.decimals;
      const rounded =
        Math.round(Math.min(range.max, Math.max(range.min, value)) * factor) / factor;
      if (!day) {
        day = { date: row.date };
        state.vitals.push(day);
      }
      day[key] = rounded;
      vitals++;
    }
  }
  if (weights || vitals) commit();
  return { weights, vitals };
}

export function measurementsSorted(): Measurement[] {
  return [...state.measurements].sort((a, b) => a.date.localeCompare(b.date));
}

export function latestMeasurement(): Measurement | undefined {
  const sorted = measurementsSorted();
  return sorted[sorted.length - 1];
}

export function saveMeasurement(date: string, values: Partial<Omit<Measurement, 'date'>>): void {
  const existing = state.measurements.find((log) => log.date === date);
  // Replace the day's fields rather than merging: clearing an input must clear
  // that measurement. Blank fields are intentionally omitted by the sheet.
  const next: Measurement = { date };
  for (const key of MEASUREMENT_KEYS) {
    const value = values[key];
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
      next[key] = Math.round(Math.min(500, value) * 10) / 10;
    }
  }
  if (!MEASUREMENT_KEYS.some((key) => next[key] !== undefined)) return;
  if (existing) state.measurements = state.measurements.map((log) => (log.date === date ? next : log));
  else state.measurements.push(next);
  commit();
}

export function removeMeasurement(date: string): void {
  state.measurements = state.measurements.filter((log) => log.date !== date);
  commit();
}

export function vitalsSorted(): VitalLog[] {
  return [...state.vitals].sort((a, b) => a.date.localeCompare(b.date));
}

export function latestVitals(): VitalLog | undefined {
  const sorted = vitalsSorted();
  return sorted[sorted.length - 1];
}

export function vitalsFor(date: string): VitalLog | undefined {
  return state.vitals.find((log) => log.date === date);
}

/** Replace the day's check-in with the supplied metrics; omitted keys are cleared. */
export function saveVitals(date: string, values: Partial<Omit<VitalLog, 'date'>>): void {
  const existing = vitalsFor(date);
  const next: VitalLog = { date };
  for (const key of VITAL_KEYS) {
    const value = values[key];
    if (!validVital(key, value)) continue;
    const range = VITAL_RANGES[key];
    const factor = 10 ** range.decimals;
    next[key] = Math.round(Math.min(range.max, Math.max(range.min, value)) * factor) / factor;
  }
  if (!VITAL_KEYS.some((key) => next[key] !== undefined)) return;
  if (existing) state.vitals = state.vitals.map((log) => (log.date === date ? next : log));
  else state.vitals.push(next);
  commit();
}

export function removeVitals(date: string): void {
  state.vitals = state.vitals.filter((log) => log.date !== date);
  commit();
}

export function noteFor(date: string): string {
  return state.notes.find((note) => note.date === date)?.text ?? '';
}

export function saveNote(date: string, text: string): void {
  const value = text.replace(/\r\n/g, '\n').trim().slice(0, 2_000);
  if (!value) {
    removeNote(date);
    return;
  }
  const existing = state.notes.find((note) => note.date === date);
  if (existing) {
    existing.text = value;
    existing.at = Date.now();
  } else {
    state.notes.push({ date, text: value, at: Date.now() });
  }
  commit();
}

export function removeNote(date: string): void {
  const before = state.notes.length;
  state.notes = state.notes.filter((note) => note.date !== date);
  if (state.notes.length !== before) commit();
}

/* ------------------------------------------------------------------- plan */

export function plannedFor(date: string): PlannedMeal[] {
  const order = new Map(MEALS.map((meal, index) => [meal, index]));
  return state.plan
    .filter((item) => item.date === date)
    .sort((a, b) => (order.get(a.meal) ?? 0) - (order.get(b.meal) ?? 0));
}

export function plannedFood(item: PlannedMeal): { food: Food; grams: number; macros: Macro } | null {
  const food = findFood(item.recipeId ?? item.foodId);
  if (!food) return null;
  const grams = food.sg * item.servings;
  return { food, grams, macros: scaleFood(food, grams) };
}

/**
 * Plan a recipe or a single food. `refId` is checked as a recipe first, then
 * as a food; older callers only pass recipe ids.
 */
export function addPlannedMeal(date: string, meal: Meal, refId: string, servings = 1): boolean {
  const isRecipe = recipeById(refId) !== undefined;
  if (!isRecipe && !findFood(refId)) return false;
  state.plan.push({
    id: uid(),
    date,
    meal,
    ...(isRecipe ? { recipeId: refId } : { foodId: refId }),
    servings: Math.max(1, Math.min(12, Math.round(Number.isFinite(servings) ? servings : 1))),
  });
  commit();
  return true;
}

export function removePlannedMeal(id: string): void {
  state.plan = state.plan.filter((item) => item.id !== id);
  commit();
}

/** Log one planned recipe as a normal, snapshot-owning diary entry. */
export function logPlannedMeal(id: string): Entry | null {
  const item = state.plan.find((planned) => planned.id === id);
  if (!item) return null;
  const resolved = plannedFood(item);
  if (!resolved) return null;
  const entry: Entry = {
    id: uid(),
    date: item.date,
    meal: item.meal,
    name: resolved.food.name,
    foodId: resolved.food.id,
    grams: Math.round(resolved.grams),
    at: Date.now(),
    ...resolved.macros,
  };
  state.entries.push(entry);
  state.plan = state.plan.filter((planned) => planned.id !== id);
  commit();
  return entry;
}

export function logPlannedDay(date: string): number {
  const items = plannedFor(date);
  let count = 0;
  const logged = new Set<string>();
  const at = Date.now();
  for (const item of items) {
    const resolved = plannedFood(item);
    if (!resolved) continue;
    logged.add(item.id);
    state.entries.push({
      id: uid(),
      date,
      meal: item.meal,
      name: resolved.food.name,
      foodId: resolved.food.id,
      grams: Math.round(resolved.grams),
      at: at + count,
      ...resolved.macros,
    });
    count++;
  }
  if (count) {
    state.plan = state.plan.filter((item) => !logged.has(item.id));
    commit();
  }
  return count;
}

/* ------------------------------------------------------------ saved weeks -- */

export function planWeeksSorted(): PlanWeek[] {
  return [...state.planWeeks].sort((a, b) => b.at - a.at || a.name.localeCompare(b.name));
}

export function planWeekById(id: string): PlanWeek | undefined {
  return state.planWeeks.find((week) => week.id === id);
}

const PLAN_WEEK_LIMIT = 50;

function trimPlanWeeks(list: PlanWeek[]): PlanWeek[] {
  if (list.length <= PLAN_WEEK_LIMIT) return list;
  const keep = new Set(
    [...list]
      .sort((a, b) => b.at - a.at)
      .slice(0, PLAN_WEEK_LIMIT)
      .map((week) => week.id)
  );
  return list.filter((week) => keep.has(week.id));
}

/** Save the planned meals of one Monday–Sunday week as a named reusable week. */
export function savePlanWeek(name: string, weekStart: string): PlanWeek | null {
  if (!isDateKey(weekStart)) return null;
  const weekEnd = addDays(weekStart, 6);
  const items: PlanWeekItem[] = [];
  for (const item of state.plan) {
    if (item.date < weekStart || item.date > weekEnd) continue;
    const day = daysBetween(weekStart, item.date);
    if (day < 0 || day > 6) continue;
    items.push({
      day,
      meal: item.meal,
      ...(item.recipeId !== undefined ? { recipeId: item.recipeId } : { foodId: item.foodId }),
      servings: item.servings,
    });
  }
  if (!items.length) return null;
  const at = Date.now();
  const week: PlanWeek = {
    id: `week-${uid()}`,
    name: name.trim().slice(0, 80) || 'My week',
    items,
    createdAt: at,
    at,
  };
  state.planWeeks = trimPlanWeeks([...state.planWeeks, week]);
  commit();
  return week;
}

/**
 * Copy a saved week onto a calendar week. Replace clears only the target
 * week's planned meals first; add keeps them. Items whose recipe or food has
 * gone are skipped, and the saved week's last-used time moves when anything lands.
 */
export function applyPlanWeek(id: string, weekStart: string, replace = false): number {
  if (!isDateKey(weekStart)) return 0;
  const week = planWeekById(id);
  if (!week) return 0;
  const dates = new Set(Array.from({ length: 7 }, (_, index) => addDays(weekStart, index)));
  const next = replace ? state.plan.filter((item) => !dates.has(item.date)) : [...state.plan];
  let added = 0;
  for (const item of week.items) {
    const valid =
      item.recipeId !== undefined
        ? recipeById(item.recipeId) !== undefined
        : findFood(item.foodId) !== undefined;
    if (!valid) continue;
    next.push({
      id: uid(),
      date: addDays(weekStart, item.day),
      meal: item.meal,
      ...(item.recipeId !== undefined ? { recipeId: item.recipeId } : { foodId: item.foodId }),
      servings: Math.max(1, Math.min(12, Math.round(item.servings))),
    });
    added++;
  }
  if (!added) return 0;
  state.plan = next;
  week.at = Date.now();
  commit();
  return added;
}

/** Remove a saved week and return a copy for the Undo action. */
export function removePlanWeek(id: string): PlanWeek | null {
  const week = planWeekById(id);
  if (!week) return null;
  state.planWeeks = state.planWeeks.filter((item) => item.id !== id);
  commit();
  return { ...week, items: week.items.map((item) => ({ ...item })) };
}

/** Put a deleted saved week back. Refuses an id that already exists. */
export function restorePlanWeek(week: PlanWeek): boolean {
  if (!week || typeof week.id !== 'string' || !week.id || planWeekById(week.id)) return false;
  const items = week.items.filter((item) =>
    item.recipeId !== undefined
      ? recipeById(item.recipeId) !== undefined
      : findFood(item.foodId) !== undefined
  );
  if (!items.length) return false;
  state.planWeeks = trimPlanWeeks([
    ...state.planWeeks,
    { ...week, items: items.map((item) => ({ ...item })) },
  ]);
  commit();
  return true;
}

/** Aggregate recipe ingredients and planned single foods across planned dates. */
export function shoppingList(dates: string[]): ShoppingRow[] {
  const wanted = new Set(dates);
  const grams = new Map<string, number>();
  for (const item of state.plan) {
    if (!wanted.has(item.date)) continue;
    if (item.recipeId !== undefined) {
      const recipe = recipeById(item.recipeId);
      if (!recipe) continue;
      const scale = item.servings / Math.max(1, recipe.servings);
      for (const ingredient of recipe.ingredients) {
        grams.set(ingredient.foodId, (grams.get(ingredient.foodId) ?? 0) + ingredient.grams * scale);
      }
      continue;
    }
    // A planned single food contributes its own serving grams, so the list
    // still covers everything planned without inventing ingredients for it.
    const food = findFood(item.foodId);
    if (!food) continue;
    grams.set(food.id, (grams.get(food.id) ?? 0) + food.sg * item.servings);
  }
  const rows: ShoppingRow[] = [];
  for (const [foodId, value] of grams) {
    const food = findFood(foodId);
    if (food) rows.push({ foodId, name: food.name, grams: Math.round(value) });
  }
  return rows.sort((a, b) => a.name.localeCompare(b.name));
}

/** A new log owns the source entry's snapshot; never re-read a food or recipe. */
function cloneLoggedEntry(entry: Entry, date: string, meal: Meal, at: number): Entry {
  return { ...entry, id: uid(), date, meal, at };
}

/** Copy one meal into a day and meal, returning the new snapshot-owning rows. */
export function repeatMeal(
  fromDate: string,
  toDate: string,
  fromMeal: Meal,
  toMeal: Meal = fromMeal
): Entry[] {
  const source = entriesForMeal(fromDate, fromMeal);
  if (!source.length) return [];
  const at = Date.now();
  const copies = source.map((entry, index) => cloneLoggedEntry(entry, toDate, toMeal, at + index));
  state.entries.push(...copies);
  commit();
  return copies;
}

/** Backwards-compatible count wrapper for the old one-tap copy. */
export function copyMeal(fromDate: string, toDate: string, meal: Meal): number {
  return repeatMeal(fromDate, toDate, meal, meal).length;
}

/** Copy every food entry from one day, keeping each row's original meal and snapshot. */
export function copyDay(fromDate: string, toDate: string): Entry[] {
  if (fromDate === toDate) return [];
  const source = state.entries.filter((entry) => entry.date === fromDate);
  if (!source.length) return [];
  const at = Date.now();
  const copies = source.map((entry, index) => cloneLoggedEntry(entry, toDate, entry.meal, at + index));
  state.entries.push(...copies);
  commit();
  return copies;
}

/** Duplicate one logged row in place, preserving its exact nutrition snapshot. */
export function duplicateEntry(id: string): Entry | null {
  const index = state.entries.findIndex((entry) => entry.id === id);
  if (index < 0) return null;
  const source = state.entries[index];
  const copy = cloneLoggedEntry(source, source.date, source.meal, Date.now());
  // Keep the copy beside the row it came from, not at the bottom of the day.
  state.entries.splice(index + 1, 0, copy);
  commit();
  return copy;
}

/** Add several library foods in one commit, each with its own snapshot. */
export function addFoodsToDiary(
  items: { food: Food; grams: number }[],
  date: string,
  meal: Meal
): Entry[] {
  if (!items.length) return [];
  const at = Date.now();
  const entries: Entry[] = [];
  items.forEach(({ food, grams }, index) => {
    const gramsValue = Math.max(1, Math.round(grams));
    entries.push({
      id: uid(),
      date,
      meal,
      name: food.name,
      foodId: food.id,
      grams: gramsValue,
      at: at + index,
      ...scaleFood(food, gramsValue),
    });
    state.portions[food.id] = gramsValue;
  });
  state.entries.push(...entries);
  commit();
  return entries;
}

/** Undo a batch without disturbing any rows that were already in the diary. */
export function removeEntries(ids: string[]): number {
  const wanted = new Set(ids);
  if (!wanted.size) return 0;
  const before = state.entries.length;
  state.entries = state.entries.filter((entry) => !wanted.has(entry.id));
  const removed = before - state.entries.length;
  if (removed) commit();
  return removed;
}

export function weightsSorted(): WeightLog[] {
  return [...state.weights].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

export function latestWeight(): WeightLog | undefined {
  const sorted = weightsSorted();
  return sorted[sorted.length - 1];
}

/** The portion a food was last logged at, or its default serving. */
export function portionFor(food: Food): number {
  const saved = state.portions[food.id];
  return saved && saved > 0 ? saved : food.sg;
}

/**
 * The foods most often logged into this meal, in one-tap order. Only foods
 * that still resolve are returned, and only from real repeats: a new diary has
 * no "usual" yet.
 */
export function usualFoods(meal: Meal, limit = 5): Array<{ food: Food; grams: number; kcal: number }> {
  const usage = new Map<string, { count: number; at: number }>();
  for (const entry of state.entries) {
    if (!entry.foodId || entry.meal !== meal) continue;
    const current = usage.get(entry.foodId);
    if (current) {
      current.count += 1;
      current.at = Math.max(current.at, entry.at);
    } else {
      usage.set(entry.foodId, { count: 1, at: entry.at });
    }
  }
  const out: Array<{ food: Food; grams: number; kcal: number }> = [];
  const ranked = [...usage.entries()].sort((a, b) => b[1].count - a[1].count || b[1].at - a[1].at);
  for (const [foodId] of ranked) {
    if (out.length >= limit) break;
    const food = findFood(foodId);
    if (!food) continue;
    const grams = portionFor(food);
    out.push({ food, grams, kcal: scaleFood(food, grams).kcal });
  }
  return out;
}

/** Rolling seven-day balance, used when the weekly budget is on. */
export function weeklyBudget(date = todayKey()): {
  start: string;
  end: string;
  target: number;
  consumed: number;
  balance: number;
} {
  const kcalByDay = new Map<string, number>();
  for (const entry of state.entries) {
    kcalByDay.set(entry.date, (kcalByDay.get(entry.date) ?? 0) + entry.kcal);
  }
  // The daily budget credits training, so the weekly target must too.
  let trainingCredit = 0;
  if (state.settings.habits.exerciseCredit) {
    const start = addDays(date, -6);
    for (let offset = 0; offset < 7; offset++) trainingCredit += burnedFor(addDays(start, offset));
  }
  return weekBalance(kcalByDay, date, targets().kcal, trainingCredit);
}

export interface MicroTotals {
  sugar: number;
  satFat: number;
  sodium: number;
  /** Entries carrying at least one micro value. */
  known: number;
  /** All entries on the day. */
  total: number;
  /** Whether this day has at least one known value for each nutrient. */
  sugarDays: number;
  satFatDays: number;
  sodiumDays: number;
}

/** Sum the optional micros, keeping coverage visible instead of faking zeroes. */
export function microsFor(date: string): MicroTotals {
  let sugar = 0;
  let satFat = 0;
  let sodium = 0;
  let known = 0;
  let total = 0;
  let sugarKnown = false;
  let satFatKnown = false;
  let sodiumKnown = false;
  for (const entry of state.entries) {
    if (entry.date !== date) continue;
    total++;
    let has = false;
    if (entry.sugar !== undefined) {
      sugar += entry.sugar;
      has = true;
      sugarKnown = true;
    }
    if (entry.satFat !== undefined) {
      satFat += entry.satFat;
      has = true;
      satFatKnown = true;
    }
    if (entry.sodium !== undefined) {
      sodium += entry.sodium;
      has = true;
      sodiumKnown = true;
    }
    if (has) known++;
  }
  return {
    sugar: Math.round(sugar * 10) / 10,
    satFat: Math.round(satFat * 10) / 10,
    sodium: Math.round(sodium),
    known,
    total,
    sugarDays: sugarKnown ? 1 : 0,
    satFatDays: satFatKnown ? 1 : 0,
    sodiumDays: sodiumKnown ? 1 : 0,
  };
}

/* ----------------------------------------------------------------- plates */

export function platesSorted(): Plate[] {
  return [...state.plates].sort((a, b) => b.at - a.at);
}

/** Freeze a meal or day into a named plate; nothing re-reads a later edit. */
export function savePlate(name: string, source: Entry[]): Plate | null {
  if (!source.length) return null;
  const now = Date.now();
  const plate: Plate = {
    id: uid(),
    name: name.trim().slice(0, 80) || 'My plate',
    items: source.map((entry) => ({
      name: entry.name,
      foodId: entry.foodId,
      grams: entry.grams,
      kcal: entry.kcal,
      p: entry.p,
      c: entry.c,
      f: entry.f,
      fiber: entry.fiber,
      sugar: entry.sugar,
      satFat: entry.satFat,
      sodium: entry.sodium,
      micros: sanitizeExtraMicros(entry.micros),
    })),
    createdAt: now,
    at: now,
  };
  state.plates.push(plate);
  commit();
  return plate;
}

export function removePlate(id: string): void {
  const before = state.plates.length;
  state.plates = state.plates.filter((plate) => plate.id !== id);
  if (state.plates.length !== before) commit();
}

/** Log a plate's saved snapshot into any meal, in one action. */
export function logPlate(id: string, date: string, meal: Meal): Entry[] {
  const plate = state.plates.find((item) => item.id === id);
  if (!plate) return [];
  const at = Date.now();
  const entries: Entry[] = plate.items.map((item, index) => ({
    id: uid(),
    date,
    meal,
    name: item.name,
    foodId: item.foodId,
    grams: item.grams,
    kcal: item.kcal,
    p: item.p,
    c: item.c,
    f: item.f,
    fiber: item.fiber,
    sugar: item.sugar,
    satFat: item.satFat,
    sodium: item.sodium,
    micros: sanitizeExtraMicros(item.micros),
    at: at + index,
  }));
  state.entries.push(...entries);
  commit();
  return entries;
}

/** Record that the diary has been exported, so the backup nudge can clear. */
export function markExported(options?: { silent?: boolean }): void {
  state.lastExportAt = Date.now();
  commit({ silent: options?.silent });
}

/** Weight change across the last 7 days of logs. */
export function weeklyWeightChange(): number | null {
  const sorted = weightsSorted();
  if (sorted.length < 2) return null;
  const latest = sorted[sorted.length - 1];
  // An old pair of weigh-ins is history, not a current weekly trend.
  if (latest.date < addDays(todayKey(), -14)) return null;
  const cutoff = addDays(latest.date, -7);
  let earliest: WeightLog | null = null;
  for (const log of sorted) if (log.date >= cutoff && log.date < latest.date) earliest = log;
  if (!earliest) return null;
  // The card says "/ week", so normalise short gaps instead of reporting the
  // raw change (two days of movement is not a weekly rate).
  const days = Math.max(1, daysBetween(earliest.date, latest.date));
  return ((latest.kg - earliest.kg) / days) * 7;
}

let boostsCache: Map<string, number> | null = null;

/** Usage boost so frequently and recently logged foods rank first. */
export function usageBoosts(): Map<string, number> {
  if (boostsCache) return boostsCache;
  const map = new Map<string, number>();
  const recent = new Map<string, number>();
  const now = Date.now();
  for (const entry of state.entries) {
    if (!entry.foodId) continue;
    map.set(entry.foodId, (map.get(entry.foodId) ?? 0) + 1);
    recent.set(entry.foodId, Math.max(recent.get(entry.foodId) ?? 0, entry.at || 0));
  }
  for (const [id, at] of recent) {
    const days = Math.max(0, (now - at) / 86_400_000);
    const recency = days < 2 ? 24 : days < 7 ? 12 : days < 30 ? 4 : 0;
    map.set(id, (map.get(id) ?? 0) + recency);
  }
  boostsCache = map;
  return map;
}

export function recentFoods(limit = 8): Food[] {
  const seen = new Set<string>();
  const out: Food[] = [];
  for (let i = state.entries.length - 1; i >= 0 && out.length < limit; i--) {
    const entry = state.entries[i];
    if (!entry.foodId || seen.has(entry.foodId)) continue;
    seen.add(entry.foodId);
    const food = findFood(entry.foodId);
    if (food) out.push(food);
  }
  return out;
}

export function favoriteFoods(): Food[] {
  const out: Food[] = [];
  for (const id of state.favorites) {
    const food = findFood(id);
    if (food) out.push(food);
  }
  return out;
}

export function isFavorite(foodId: string): boolean {
  return state.favorites.includes(foodId);
}

/** Consecutive days with at least one entry, ending today (or yesterday). */
export function streak(): number {
  const days = new Set(state.entries.map((entry) => entry.date));
  let cursor = days.has(todayKey()) ? todayKey() : addDays(todayKey(), -1);
  let count = 0;
  while (days.has(cursor) && count < 3650) {
    count++;
    cursor = addDays(cursor, -1);
  }
  return count;
}

export interface DaySeries {
  date: string;
  totals: Macro;
  burned: number;
  logged: boolean;
}

export function series(endKey: string, days: number): DaySeries[] {
  const map = new Map<string, Macro>();
  for (const entry of state.entries) {
    if (entry.date > endKey) continue;
    const current = map.get(entry.date);
    if (current) {
      current.kcal += entry.kcal;
      current.p += entry.p;
      current.c += entry.c;
      current.f += entry.f;
      current.fiber += entry.fiber;
    } else {
      map.set(entry.date, {
        kcal: entry.kcal,
        p: entry.p,
        c: entry.c,
        f: entry.f,
        fiber: entry.fiber,
      });
    }
  }
  const out: DaySeries[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const date = addDays(endKey, -i);
    const totals = map.get(date);
    out.push({
      date,
      totals: totals ?? { ...EMPTY_MACRO },
      burned: burnedFor(date),
      logged: Boolean(totals),
    });
  }
  return out;
}

/* --------------------------------------------------------------- mutations */

export function addEntryFromFood(
  food: Food,
  gramsValue: number,
  date: string,
  meal: Meal
): Entry {
  const macros = scaleFood(food, gramsValue);
  const grams = Math.round(gramsValue);
  const entry: Entry = {
    id: uid(),
    date,
    meal,
    name: food.name,
    foodId: food.id,
    grams,
    at: Date.now(),
    ...macros,
  };
  state.entries.push(entry);
  // Remember the portion so the next log of this food starts there.
  state.portions[food.id] = grams;
  commit();
  return entry;
}

/** Log one food into several days at its current portion; each day owns a snapshot. */
export function logFoodToDates(
  food: Food,
  gramsValue: number,
  meal: Meal,
  dates: string[]
): Entry[] {
  const unique = [...new Set(dates)].filter((date) => isDate(date)).slice(0, 7);
  if (!unique.length) return [];
  const grams = Math.max(1, Math.round(gramsValue));
  const at = Date.now();
  const entries = unique.map((date, index) => ({
    id: uid(),
    date,
    meal,
    name: food.name,
    foodId: food.id,
    grams,
    at: at + index,
    ...scaleFood(food, grams),
  }));
  state.entries.push(...entries);
  state.portions[food.id] = grams;
  commit();
  return entries;
}

export function addQuickEntry(
  input: { name: string; kcal: number; p: number; c: number; f: number },
  date: string,
  meal: Meal,
  saveAsFood: boolean
): void {
  const name = input.name.trim() || 'Quick entry';
  const entry: Entry = {
    id: uid(),
    date,
    meal,
    name,
    kcal: Math.max(0, Math.round(input.kcal)),
    p: Math.max(0, input.p),
    c: Math.max(0, input.c),
    f: Math.max(0, input.f),
    fiber: 0,
    quick: true,
    at: Date.now(),
  };
  state.entries.push(entry);
  if (saveAsFood) {
    addCustomFood({ ...input, name, fiber: 0 });
  } else {
    commit();
  }
}

export function updateEntry(id: string, patch: Partial<Pick<Entry, 'meal' | 'grams' | 'name' | 'kcal'>>): void {
  const entry = state.entries.find((item) => item.id === id);
  if (!entry) return;
  if (patch.meal) entry.meal = patch.meal;
  if (patch.name) entry.name = patch.name;
  if (typeof patch.kcal === 'number') entry.kcal = Math.max(0, Math.round(patch.kcal));

  // A logged entry owns its nutrition snapshot. Changing the portion scales
  // that snapshot; it never re-reads a food or recipe edited since.
  const fromGrams = entry.grams;
  if (fromGrams && fromGrams > 0 && typeof patch.grams === 'number' && patch.grams > 0) {
    const grams = Math.round(patch.grams);
    if (grams !== fromGrams) {
      const scaled = scaleSnapshot(entry, fromGrams, grams);
      entry.kcal = scaled.kcal;
      entry.p = scaled.p;
      entry.c = scaled.c;
      entry.f = scaled.f;
      entry.fiber = scaled.fiber;
      entry.sugar = scaled.sugar;
      entry.satFat = scaled.satFat;
      entry.sodium = scaled.sodium;
      entry.micros = sanitizeExtraMicros(scaled.micros);
    }
    entry.grams = grams;
    // The last portion the user chose is the next default, edits included.
    if (entry.foodId) state.portions[entry.foodId] = grams;
  }
  commit();
}

export function removeEntry(id: string): void {
  state.entries = state.entries.filter((entry) => entry.id !== id);
  commit();
}

export function restoreEntry(entry: Entry): void {
  if (state.entries.some((item) => item.id === entry.id)) return;
  state.entries.push(entry);
  commit();
}

export function addWorkout(workout: Omit<Workout, 'id'>): void {
  state.workouts.push({ ...workout, id: uid() });
  commit();
}

export function removeWorkout(id: string): void {
  state.workouts = state.workouts.filter((item) => item.id !== id);
  commit();
}

export function setWeight(date: string, kgValue: number): void {
  const value = Math.round(kgValue * 10) / 10;
  if (!Number.isFinite(value) || value <= 0) return;
  const existing = state.weights.find((log) => log.date === date);
  if (existing) {
    if (existing.profileBefore === undefined) {
      existing.profileBefore = state.settings.profile.weightKg;
    }
    existing.kg = value;
  } else {
    // Keep the profile weight from before weigh-ins existed. Deleting the
    // latest log can then restore targets instead of leaving them stale.
    state.weights.push({
      date,
      kg: value,
      profileBefore: state.settings.profile.weightKg,
    });
  }
  const latest = latestWeight();
  if (latest && date >= latest.date) state.settings.profile.weightKg = value;
  commit();
}

export function removeWeight(date: string): void {
  const latest = latestWeight();
  const removed = state.weights.find((log) => log.date === date);
  if (!removed) return;
  const wasLatest = latest?.date === date;
  state.weights = state.weights.filter((log) => log.date !== date);
  if (wasLatest) {
    // Only follow the weight history if the profile was still tracking it;
    // a later manual profile edit must not be overwritten by a deletion.
    const profileTracksLog = Math.abs(state.settings.profile.weightKg - removed.kg) < 0.05;
    if (profileTracksLog) {
      const next = latestWeight();
      if (next) state.settings.profile.weightKg = next.kg;
      else if (removed.profileBefore !== undefined) {
        state.settings.profile.weightKg = removed.profileBefore;
      }
    }
  }
  commit();
}

export function toggleFavorite(foodId: string): boolean {
  const has = state.favorites.includes(foodId);
  state.favorites = has ? state.favorites.filter((id) => id !== foodId) : [...state.favorites, foodId];
  commit();
  return !has;
}

export interface CustomFoodInput {
  name: string;
  kcal: number;
  p: number;
  c: number;
  f: number;
  fiber: number;
  sugar?: number;
  satFat?: number;
  sodium?: number;
  micros?: ExtraMicros;
  sg?: number;
  sl?: string;
  restrictions?: StoredRestrictions;
}

function buildCustomFood(input: CustomFoodInput): Food {
  const sugar = optionalNutrient(input.sugar, 1_000);
  const satFat = optionalNutrient(input.satFat, 1_000);
  const sodium = optionalNutrient(input.sodium, 100_000);
  const extra = sanitizeExtraMicros(input.micros);
  return {
    id: `custom-${uid()}`,
    name: input.name.trim() || 'My food',
    kcal: Math.max(0, input.kcal),
    p: Math.max(0, input.p),
    c: Math.max(0, input.c),
    f: Math.max(0, input.f),
    fiber: Math.max(0, input.fiber),
    ...(sugar !== undefined ? { sugar } : {}),
    ...(satFat !== undefined ? { satFat } : {}),
    ...(sodium !== undefined ? { sodium } : {}),
    ...(extra ? { micros: extra } : {}),
    sg: Math.max(1, Math.min(5_000, Math.round(input.sg ?? 100))),
    sl: input.sl?.trim().slice(0, 40) || '100 g',
    cat: 'snacks',
    ...(sanitizeStoredRestrictions(input.restrictions)
      ? { restrictions: sanitizeStoredRestrictions(input.restrictions) }
      : {}),
  };
}

export function addCustomFood(input: CustomFoodInput): Food {
  const food = buildCustomFood(input);
  state.customFoods.push(food);
  invalidateFoods();
  commit();
  return food;
}

export interface CustomFoodImportItem {
  input: CustomFoodInput;
  /** Optional barcode to link to the new food in the same commit. */
  code?: string;
}

/**
 * Add imported custom foods and link their barcodes in one commit, so a large
 * product file causes one save and one repaint instead of hundreds.
 */
export function importCustomFoods(
  items: readonly CustomFoodImportItem[]
): { foods: Food[]; linked: number } {
  if (!items.length) return { foods: [], linked: 0 };
  const at = Date.now();
  const foods = items.map((item) => buildCustomFood(item.input));
  state.customFoods.push(...foods);
  let linked = 0;
  items.forEach((item, index) => {
    const code = item.code ? normalizeBarcode(item.code) : null;
    if (!code || state.barcodes.some((link) => link.code === code)) return;
    state.barcodes.push({ code, foodId: foods[index].id, at: at + index });
    linked++;
  });
  invalidateFoods();
  commit();
  return { foods, linked };
}

export function updateCustomFood(id: string, input: CustomFoodInput): Food | null {
  const food = state.customFoods.find((item) => item.id === id);
  if (!food) return null;
  food.name = input.name.trim().slice(0, 80) || 'My food';
  food.kcal = Math.max(0, Math.min(10_000, input.kcal));
  food.p = Math.max(0, Math.min(1_000, input.p));
  food.c = Math.max(0, Math.min(1_000, input.c));
  food.f = Math.max(0, Math.min(1_000, input.f));
  food.fiber = Math.max(0, Math.min(1_000, input.fiber));
  food.sugar = optionalNutrient(input.sugar, 1_000);
  food.satFat = optionalNutrient(input.satFat, 1_000);
  food.sodium = optionalNutrient(input.sodium, 100_000);
  food.micros = sanitizeExtraMicros(input.micros);
  food.sg = Math.max(1, Math.min(5_000, Math.round(input.sg ?? 100)));
  food.sl = input.sl?.trim().slice(0, 40) || '100 g';
  food.restrictions = sanitizeStoredRestrictions(input.restrictions);
  invalidateFoods();
  commit();
  return food;
}

/** Removing a food used by a recipe would silently change that recipe, so refuse. */
export function removeCustomFood(id: string): { ok: boolean; usedBy: number } {
  const usedBy = state.recipes.filter((recipe) =>
    recipe.ingredients.some((item) => item.foodId === id)
  ).length;
  if (usedBy) return { ok: false, usedBy };
  const before = state.customFoods.length;
  state.customFoods = state.customFoods.filter((food) => food.id !== id);
  if (state.customFoods.length === before) return { ok: false, usedBy: 0 };
  state.favorites = state.favorites.filter((foodId) => foodId !== id);
  state.barcodes = state.barcodes.filter((link) => link.foodId !== id);
  invalidateFoods();
  commit();
  return { ok: true, usedBy: 0 };
}

export function updateHabits(patch: Partial<Habits>): void {
  if (typeof patch.waterMl === 'number') {
    state.settings.habits.waterMl = Math.max(500, Math.min(6_000, Math.round(patch.waterMl)));
  }
  if (typeof patch.fastHours === 'number') {
    state.settings.habits.fastHours = Math.max(10, Math.min(48, Math.round(patch.fastHours)));
  }
  if (typeof patch.netCarbs === 'boolean') state.settings.habits.netCarbs = patch.netCarbs;
  if (typeof patch.exerciseCredit === 'boolean') {
    state.settings.habits.exerciseCredit = patch.exerciseCredit;
  }
  if (patch.mealSplit) state.settings.habits.mealSplit = normalizeMealSplit(patch.mealSplit);
  if (patch.budgetMode === 'daily' || patch.budgetMode === 'weekly') {
    state.settings.habits.budgetMode = patch.budgetMode;
  }
  commit({ silent: true });
}

/* ----------------------------------------------------------------- coach -- */

export function coachSafety(): SafetyResult {
  return evaluateCoachSafety({
    profile: state.settings.profile,
    targets: targets(),
    manual: state.settings.manual,
    medicalCaution: state.settings.coach.medicalCaution,
  });
}

export interface CoachSetupInput {
  restrictions: CoachSettings['restrictions'];
  medicalCaution: boolean;
  /** False saves a paused setup rather than turning suggestions on. */
  activate: boolean;
}

export function saveCoachSetup(input: CoachSetupInput): SafetyResult {
  const diet =
    input.restrictions.diet === 'none' || isDietId(input.restrictions.diet)
      ? input.restrictions.diet
      : 'none';
  const allergens = [...new Set(input.restrictions.allergens.filter(isAllergenId))];
  state.settings.coach.restrictions = { diet, allergens };
  state.settings.coach.medicalCaution = Boolean(input.medicalCaution);
  const safety = coachSafety();
  state.settings.coach.status = safety.allowed ? (input.activate ? 'active' : 'paused') : 'blocked';
  commit();
  return safety;
}

export function setCoachStatus(status: CoachStatus): SafetyResult {
  let next = status;
  if (status === 'active' && !coachSafety().allowed) next = 'blocked';
  state.settings.coach.status = next;
  commit();
  return coachSafety();
}

/** Local corrections are sanitized and only ever strengthen a tag. */
export function setCoachOverride(foodId: string, tags: StoredRestrictions | null): void {
  if (!foodId) return;
  const safe = tags ? sanitizeStoredRestrictions(tags) : undefined;
  if (safe) state.settings.coach.overrides[foodId] = safe;
  else delete state.settings.coach.overrides[foodId];
  commit();
}

/**
 * The completed week’s one change, plus this week’s decision if one was made.
 * A paused, blocked or unset coach has no review at all.
 */
export function coachWeeklyReview(
  today = todayKey()
): { review: WeeklyReview; decision: CoachReview | null; stale: CoachReview | null } | null {
  if (state.settings.coach.status !== 'active' || !coachSafety().allowed) return null;
  const review = weeklyReview({
    today,
    entries: state.entries,
    targets: targets(),
    mealSplit: state.settings.habits.mealSplit,
    // A food retrospective uses the same base target as Insights and the
    // Progress adherence tile, not Today's training-credited ring.
  });
  const saved = state.settings.coach.review;
  let decision: CoachReview | null = null;
  let stale: CoachReview | null = null;
  if (saved && saved.week === review.week) {
    // A dismissal is a decision for the week, even if the underlying numbers
    // move. An acceptance is tied to the change and evidence that were shown:
    // if either changed, the old acceptance is stale and the current suggestion
    // must be offered again. A decision saved before evidence was stored keeps
    // working when its code still matches.
    const sameBasis = saved.basis === undefined || saved.basis === review.change.evidence;
    if (saved.decision === 'dismissed' || (saved.code === review.change.code && sameBasis)) {
      decision = saved;
    } else {
      stale = saved;
    }
  }
  return { review, decision, stale };
}

/**
 * Record the user’s choice for this week’s change. It only stores a decision:
 * no target, habit or diary value is edited. Returns null when there is no
 * active review or this week already has a decision.
 */
export function recordCoachReview(
  decision: CoachReview['decision'],
  today = todayKey()
): WeeklyReview | null {
  const pending = coachWeeklyReview(today);
  if (!pending || pending.decision) return null;
  state.settings.coach.review = {
    week: pending.review.week,
    code: pending.review.change.code,
    decision,
    basis: pending.review.change.evidence,
  };
  commit();
  return pending.review;
}

/**
 * Remove this week’s decision, reopening the review. Used by Undo after an
 * accidental accept or dismiss; it never touches a target or a diary row.
 */
export function clearCoachReview(today = todayKey()): boolean {
  const saved = state.settings.coach.review;
  if (!saved) return false;
  const pending = coachWeeklyReview(today);
  if (!pending || saved.week !== pending.review.week) return false;
  delete state.settings.coach.review;
  commit();
  return true;
}

/** A compact, shared answer for every coach-check entry point. */
export interface RecipeCoachStatus {
  checked: boolean;
  listConfirmed: boolean;
  tagsComplete: boolean;
  missing: number;
  missingFoods: number;
}

export function recipeCoachStatus(id: string): RecipeCoachStatus | null {
  const report = recipeRebuildReportFor(id);
  if (!report) return null;
  return {
    checked: report.listConfirmed && report.tagsComplete,
    listConfirmed: report.listConfirmed,
    tagsComplete: report.tagsComplete,
    missing: report.unresolved.length,
    // A deleted food cannot be tagged. The builder must offer an edit, not a
    // tag decision that can never succeed.
    missingFoods: report.ingredients.filter((item) => !item.exists).length,
  };
}

/** Inspect one saved recipe through the same resolver “What fits?” uses. */
export function recipeRebuildReportFor(id: string): RecipeRebuildReport | null {
  const recipe = recipeById(id);
  if (!recipe) return null;
  return recipeRebuildReport(
    recipe,
    { food: ingredientFood, recipe: recipeById },
    state.settings.coach.overrides,
    state.settings.coach.restrictions
  );
}

/**
 * Explicitly confirm a legacy recipe’s ingredient list for the coach. It only
 * succeeds when every ingredient has a complete tag set; an unresolved one
 * leaves the recipe excluded and returns the report so the UI can explain why.
 */
export function rebuildRecipeRestrictions(
  id: string
): { ok: boolean; report: RecipeRebuildReport; reason?: 'unresolved' | 'not-found' } | null {
  const report = recipeRebuildReportFor(id);
  if (!report) return null;
  // Tag completeness is checked before list trust: a confirmed list with an
  // untagged ingredient is still not a usable coach recipe.
  if (!report.tagsComplete) return { ok: false, report, reason: 'unresolved' };
  if (report.listConfirmed) return { ok: true, report };
  if (!report.canConfirm) return { ok: false, report, reason: 'unresolved' };
  const index = state.recipes.findIndex((recipe) => recipe.id === id);
  if (index < 0) return { ok: false, report, reason: 'not-found' };
  state.recipes[index] = { ...state.recipes[index], restrictionTrust: 'complete' };
  invalidateFoods();
  commit();
  return { ok: true, report: recipeRebuildReportFor(id) ?? report };
}

export function updateProfile(patch: Partial<Profile>, silent = false): void {
  Object.assign(state.settings.profile, patch);
  commit({ silent });
}

export function setManualTargets(patch: Partial<Targets>): void {
  state.settings.manualTargets = { ...targets(), ...patch };
  state.settings.manual = true;
  commit({ silent: true });
}

/** Replace all optional micronutrient targets. An empty object uses references. */
export function setMicroTargets(next: MicroTargets): void {
  state.settings.microTargets = sanitizeMicroTargets(next);
  commit({ silent: true });
}

export function setManual(manual: boolean): void {
  if (manual && !state.settings.manual) {
    state.settings.manualTargets = autoTargets(state.settings.profile);
  }
  state.settings.manual = manual;
  commit({ silent: true });
}

export function setOnboarded(value: boolean): void {
  state.onboarded = value;
  commit();
}

export function importState(raw: unknown): void {
  // The imported diary replaces everything portable, but coach restrictions
  // are this device's private settings. Carry them across, then re-check the
  // imported profile before letting an active coach keep running.
  const coach = { ...state.settings.coach, restrictions: { ...state.settings.coach.restrictions } };
  hydrate(raw);
  state.settings.coach = coach;
  if (!coachSafety().allowed && (coach.status === 'active' || coach.status === 'paused')) {
    coach.status = 'blocked';
  }
  commit();
}

/** Clear the diary only. Custom foods, recipes, favourites and targets stay. */
export function clearEntries(): void {
  // If the current profile weight came from the latest weigh-in, put back the
  // weight that existed before the diary's weight history.
  const latest = latestWeight();
  if (latest && Math.abs(state.settings.profile.weightKg - latest.kg) < 0.05) {
    const first = [...state.weights].sort((a, b) => a.date.localeCompare(b.date))[0];
    if (first?.profileBefore !== undefined) state.settings.profile.weightKg = first.profileBefore;
  }
  state.entries = [];
  state.workouts = [];
  state.weights = [];
  state.water = [];
  state.fasts = [];
  state.strength = [];
  state.measurements = [];
  state.vitals = [];
  state.notes = [];
  state.plan = [];
  commit();
}

/* ------------------------------------------------------------ demo content */

export function loadSampleDay(date: string): void {
  // Replace, never append: loading the sample twice must not duplicate the day.
  state.entries = state.entries.filter((entry) => entry.date !== date);
  state.workouts = state.workouts.filter((workout) => workout.date !== date);
  state.weights = state.weights.filter((log) => log.date !== date);
  state.water = state.water.filter((log) => log.date !== date);
  state.strength = state.strength.filter((session) => session.date !== date);
  state.measurements = state.measurements.filter((log) => log.date !== date);
  state.vitals = state.vitals.filter((log) => log.date !== date);
  state.notes = state.notes.filter((note) => note.date !== date);

  const foods: [string, number, Meal][] = [
    ['oats-dry', 60, 'breakfast'],
    ['blueberries', 100, 'breakfast'],
    ['whey-protein-powder', 30, 'breakfast'],
    ['chicken-breast-raw', 150, 'lunch'],
    ['white-rice-cooked', 200, 'lunch'],
    ['broccoli', 100, 'lunch'],
    ['olive-oil', 10, 'lunch'],
    ['latte-whole-milk', 350, 'breakfast'],
    ['greek-yogurt-nonfat', 170, 'snack'],
    ['banana', 118, 'snack'],
    ['almonds', 20, 'snack'],
    ['peanut-butter', 30, 'snack'],
    ['salmon-baked', 150, 'dinner'],
    ['sweet-potato-baked', 200, 'dinner'],
  ];
  const now = Date.now();
  foods.forEach(([id, gramsValue, meal], index) => {
    const food = FOOD_BY_ID.get(id);
    if (!food) return;
    const macros = scaleFood(food, gramsValue);
    state.entries.push({
      id: uid(),
      date,
      meal,
      name: food.name,
      foodId: food.id,
      grams: gramsValue,
      at: now - index * 1000,
      ...macros,
    });
  });
  state.workouts.push({
    id: uid(),
    date,
    name: 'Running (10 km/h)',
    minutes: 35,
    kcal: 412,
  });
  state.water.push({ date, ml: 2_000 });
  state.strength.push({
    id: uid(),
    date,
    name: 'Lower strength',
    minutes: 45,
    kcal: exerciseBurn(3.5, state.settings.profile.weightKg, 45),
    exercises: [
      {
        id: 'back-squat',
        name: 'Back squat',
        sets: [
          { reps: 8, kg: 70 },
          { reps: 8, kg: 80 },
          { reps: 6, kg: 85 },
        ],
      },
      {
        id: 'romanian-deadlift',
        name: 'Romanian deadlift',
        sets: [
          { reps: 10, kg: 60 },
          { reps: 10, kg: 65 },
        ],
      },
    ],
    at: Date.now(),
  });
  state.measurements.push({ date, waist: 82, chest: 100, arm: 34, thigh: 56 });
  state.vitals.push({ date, bodyFat: 18.4, restingHr: 58, systolic: 118, diastolic: 76, sleepHours: 7.5 });
  state.notes.push({ date, text: 'Sample day: steady energy, good session.', at: Date.now() });
  state.weights.push({
    date,
    kg: state.settings.profile.weightKg,
    profileBefore: state.settings.profile.weightKg,
  });
  commit();
}

/* ------------------------------------------------------------- merge import */

export interface MergeCounts {
  /** New food entries. */
  added: number;
  /** Food entries replaced because the imported snapshot was newer. */
  updated: number;
  /** Food entries already present and at least as new. */
  skipped: number;
  /** Other records (weigh-ins, training, notes, custom foods, plates) added. */
  other: number;
}

/**
 * Merge a backup into the diary instead of replacing it. Food entries conflict
 * by id and the newest `at` wins; every other collection dedupes by its own
 * natural key. Settings, profile and targets always stay local.
 */
export function mergeState(raw: unknown, dryRun = false): MergeCounts {
  const incoming = migrate(raw);

  const entries = [...state.entries];
  const entryIndex = new Map(entries.map((entry, index) => [entry.id, index]));
  let added = 0;
  let updated = 0;
  let skipped = 0;
  for (const entry of incoming.entries) {
    const index = entryIndex.get(entry.id);
    if (index === undefined) {
      entryIndex.set(entry.id, entries.length);
      entries.push(entry);
      added++;
    } else if (entry.at > entries[index].at) {
      entries[index] = entry;
      updated++;
    } else {
      skipped++;
    }
  }

  let other = 0;
  const workouts = [...state.workouts];
  const workoutIds = new Set(workouts.map((item) => item.id));
  for (const item of incoming.workouts) {
    if (workoutIds.has(item.id)) continue;
    workoutIds.add(item.id);
    workouts.push(item);
    other++;
  }

  const strength = [...state.strength];
  const strengthIds = new Set(strength.map((item) => item.id));
  for (const item of incoming.strength) {
    if (strengthIds.has(item.id)) continue;
    strengthIds.add(item.id);
    strength.push(item);
    other++;
  }

  const fasts = [...state.fasts];
  const fastIds = new Set(fasts.map((item) => item.id));
  for (const item of incoming.fasts) {
    if (fastIds.has(item.id)) continue;
    fastIds.add(item.id);
    fasts.push(item);
    other++;
  }

  const weights = [...state.weights];
  const weightDates = new Set(weights.map((item) => item.date));
  for (const item of incoming.weights) {
    if (weightDates.has(item.date)) continue;
    weightDates.add(item.date);
    weights.push(item);
    other++;
  }

  const water = [...state.water];
  const waterDates = new Set(water.map((item) => item.date));
  for (const item of incoming.water) {
    if (waterDates.has(item.date)) continue;
    waterDates.add(item.date);
    water.push(item);
    other++;
  }

  const measurements = [...state.measurements];
  const measurementDates = new Set(measurements.map((item) => item.date));
  for (const item of incoming.measurements) {
    if (measurementDates.has(item.date)) continue;
    measurementDates.add(item.date);
    measurements.push(item);
    other++;
  }

  const vitals = [...state.vitals];
  const vitalDates = new Set(vitals.map((item) => item.date));
  for (const item of incoming.vitals) {
    if (vitalDates.has(item.date)) continue;
    vitalDates.add(item.date);
    vitals.push(item);
    other++;
  }

  const notes = [...state.notes];
  const noteIndex = new Map(notes.map((note, index) => [note.date, index]));
  for (const note of incoming.notes) {
    const index = noteIndex.get(note.date);
    if (index === undefined) {
      noteIndex.set(note.date, notes.length);
      notes.push(note);
      other++;
    } else if (note.at > notes[index].at) {
      notes[index] = note;
      other++;
    }
  }

  const customFoods = [...state.customFoods];
  const customIds = new Set(customFoods.map((food) => food.id));
  for (const food of incoming.customFoods) {
    if (customIds.has(food.id)) continue;
    customIds.add(food.id);
    customFoods.push(food);
    other++;
  }

  const recipes = [...state.recipes];
  const recipeIds = new Set(recipes.map((recipe) => recipe.id));
  for (const recipe of incoming.recipes) {
    if (recipeIds.has(recipe.id)) continue;
    // Keep an imported recipe even when a food is missing: the ingredient list
    // is the only way the user can see what needs repairing. It stays out of
    // the log and the coach until it is fixed.
    const resolvable = recipe.ingredients.every(
      (item) => FOOD_BY_ID.has(item.foodId) || customIds.has(item.foodId)
    );
    recipeIds.add(recipe.id);
    recipes.push({
      ...recipe,
      restrictionTrust: resolvable ? recipe.restrictionTrust : 'unknown',
    });
    other++;
  }

  const plan = [...state.plan];
  const planIds = new Set(plan.map((item) => item.id));
  for (const item of incoming.plan) {
    if (planIds.has(item.id)) continue;
    const valid = item.recipeId
      ? recipeIds.has(item.recipeId)
      : item.foodId !== undefined &&
        (FOOD_BY_ID.has(item.foodId) || customIds.has(item.foodId));
    if (!valid) continue;
    planIds.add(item.id);
    plan.push(item);
    other++;
  }

  const planRefOk = (item: PlanWeekItem): boolean =>
    item.recipeId !== undefined
      ? recipeIds.has(item.recipeId)
      : item.foodId !== undefined && (FOOD_BY_ID.has(item.foodId) || customIds.has(item.foodId));
  const planWeeks = [...state.planWeeks];
  const planWeekIds = new Set(planWeeks.map((week) => week.id));
  for (const week of incoming.planWeeks) {
    if (planWeekIds.has(week.id)) continue;
    const items = week.items.filter(planRefOk);
    if (!items.length) continue;
    planWeekIds.add(week.id);
    planWeeks.push({ ...week, items });
    other++;
  }

  const barcodes = [...state.barcodes];
  const barcodeIndex = new Map(barcodes.map((link, index) => [link.code, index]));
  for (const link of incoming.barcodes) {
    if (!FOOD_BY_ID.has(link.foodId) && !customIds.has(link.foodId) && !recipeIds.has(link.foodId)) {
      continue;
    }
    const index = barcodeIndex.get(link.code);
    if (index === undefined) {
      barcodeIndex.set(link.code, barcodes.length);
      barcodes.push(link);
      other++;
    } else if (link.at > barcodes[index].at) {
      barcodes[index] = link;
      other++;
    }
  }

  const plates = [...state.plates];
  const plateIds = new Set(plates.map((plate) => plate.id));
  for (const plate of incoming.plates) {
    if (plateIds.has(plate.id)) continue;
    plateIds.add(plate.id);
    plates.push(plate);
    other++;
  }

  const templates = [...state.templates];
  const templateIds = new Set(templates.map((template) => template.id));
  for (const template of incoming.templates) {
    if (templateIds.has(template.id)) continue;
    templateIds.add(template.id);
    templates.push(template);
    other++;
  }

  const programmes = [...state.programmes];
  const programmeIds = new Set(programmes.map((programme) => programme.id));
  let activeProgrammeSeen = programmes.some((programme) => programme.active);
  for (const programme of incoming.programmes) {
    if (programmeIds.has(programme.id)) continue;
    const days = programme.days.filter((day) => templateIds.has(day.routineId));
    if (!days.length) continue;
    const active = programme.active && !activeProgrammeSeen;
    if (active) activeProgrammeSeen = true;
    programmeIds.add(programme.id);
    programmes.push({ ...programme, days, active });
    other++;
  }

  const favorites = [...new Set([...state.favorites, ...incoming.favorites])];
  const portions = { ...incoming.portions, ...state.portions };
  const lastExportAt = Math.max(state.lastExportAt, incoming.lastExportAt);

  if (dryRun) return { added, updated, skipped, other };

  state.entries = entries;
  state.workouts = workouts;
  state.strength = strength;
  state.fasts = fasts;
  state.weights = weights;
  state.water = water;
  state.measurements = measurements;
  state.vitals = vitals;
  state.notes = notes;
  state.customFoods = customFoods;
  state.recipes = recipes;
  state.plan = plan;
  state.planWeeks = trimPlanWeeks(planWeeks);
  state.barcodes = barcodes;
  state.plates = plates;
  state.templates = templates;
  state.programmes = dedupeProgrammes(programmes);
  state.favorites = favorites;
  state.portions = portions;
  state.lastExportAt = lastExportAt;
  invalidateFoods();
  commit();
  return { added, updated, skipped, other };
}

/** Counts only, for the confirmation sheet before anything is written. */
export function previewMerge(raw: unknown): MergeCounts {
  return mergeState(raw, true);
}

