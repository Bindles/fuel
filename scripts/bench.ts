/**
 * Engine benchmark. Run with `bun run bench`.
 * Measures the pure modules the UI depends on; no browser, no network.
 */
import { FOODS } from '../src/data/foods';
import { buildIndex, searchFoods } from '../src/lib/search';
import { autoTargets, scaleFood, exerciseBurn, type Profile } from '../src/lib/nutrition';
import { buildNutrientReport } from '../src/lib/nutrients';
import { recipeFood, recipeNutrition } from '../src/lib/recipes';
import type { Entry } from '../src/lib/store';

const profile: Profile = {
  sex: 'male',
  age: 30,
  heightCm: 175,
  weightKg: 75,
  activity: 'moderate',
  goal: 'lose',
  rateKgPerWeek: 0.5,
  units: 'metric',
};

const results: { name: string; value: string }[] = [];
let failures = 0;

function check(label: string, condition: boolean): void {
  if (condition) return;
  failures++;
  console.error(`FAIL  ${label}`);
}

const index = buildIndex(FOODS);
const boosts = new Map<string, number>([
  ['banana', 12],
  ['chicken-breast-raw', 8],
]);

const queries = ['ch', 'chi', 'chicken', 'chicken breast', 'rice', 'greek', 'ban', 'egg', 'oat', 'salmon', 'coffee', 'yogurt', 'alm', 'broc'];

// --- correctness -----------------------------------------------------------
check('banana ranks first', searchFoods(index, 'banana')[0]?.id === 'banana');
check(
  'chicken breast ranks first',
  searchFoods(index, 'chicken breast')[0]?.id === 'chicken-breast-raw'
);
check('no result for nonsense', searchFoods(index, 'zzzzqqq').length === 0);
check(
  'multi-word search resolves a specific food',
  searchFoods(index, 'greek yogurt nonfat')[0]?.id === 'greek-yogurt-nonfat'
);
check('punctuation in the index is normalised', searchFoods(index, 'yogurt nonfat')[0]?.id === 'greek-yogurt-nonfat');
check('portion scaling', scaleFood({ kcal: 120, p: 22.5, c: 0, f: 2.6, fiber: 0 }, 150).kcal === 180);
check('MET burn is plausible', Math.abs(exerciseBurn(9.8, 75, 35) - 450) < 10);
check('fuzzy fallback still resolves a mid-word query', searchFoods(index, 'hknbr').some((food) => food.id === 'chicken-breast-raw'));

const foodById = new Map(FOODS.map((food) => [food.id, food]));
const benchRecipe = {
  id: 'recipe-bench',
  name: 'Chicken rice bowl',
  servings: 2,
  ingredients: [
    { foodId: 'chicken-breast-raw', grams: 200 },
    { foodId: 'white-rice-cooked', grams: 300 },
    { foodId: 'broccoli', grams: 150 },
  ],
  createdAt: 0,
};
const lookup = (id: string) => foodById.get(id);
const recipeNutritionResult = recipeNutrition(benchRecipe, lookup);
const recipeAsFood = recipeFood(benchRecipe, lookup);
check('recipe totals add up', recipeNutritionResult !== null && Math.abs(recipeNutritionResult.grams - 650) < 0.001);
check('recipe is loggable', recipeAsFood !== null && recipeAsFood.sg === 325);
check(
  'recipe is searchable',
  searchFoods(buildIndex([...FOODS, recipeAsFood!]), 'chicken rice')[0]?.id === 'recipe-bench'
);
const targets = autoTargets(profile);
check('macro targets roughly reconcile with kcal', Math.abs(targets.protein * 4 + targets.carbs * 4 + targets.fat * 9 - targets.kcal) < 40);

// --- search timing ---------------------------------------------------------
function timed(fn: () => void, iterations: number): number {
  const started = performance.now();
  for (let i = 0; i < iterations; i++) fn();
  return (performance.now() - started) / iterations;
}

const starterSamples: number[] = [];
for (let round = 0; round < 25; round++) {
  starterSamples.push(timed(() => {
    for (const query of queries) searchFoods(index, query, boosts, 40);
  }, 40) / queries.length);
}
const starterMedian = starterSamples.sort((a, b) => a - b)[Math.floor(starterSamples.length / 2)];
const starterP95 = starterSamples[Math.floor(starterSamples.length * 0.95)];
results.push({ name: `Starter index (${FOODS.length} foods)`, value: `${starterMedian.toFixed(3)} ms median · ${starterP95.toFixed(3)} ms p95` });

// --- large synthetic index -------------------------------------------------
const bigFoods = Array.from({ length: 10000 }, (_, i) => {
  const base = FOODS[i % FOODS.length];
  return { ...base, id: `${base.id}-${i}`, name: `${base.name} ${Math.floor(i / FOODS.length) + 1}` };
});
const bigIndex = buildIndex(bigFoods);
const bigSamples: number[] = [];
for (let round = 0; round < 9; round++) {
  bigSamples.push(timed(() => {
    searchFoods(bigIndex, 'chicken', boosts, 40);
  }, 5));
}
const bigMedian = bigSamples.sort((a, b) => a - b)[Math.floor(bigSamples.length / 2)];
results.push({ name: 'Synthetic index (10,000 foods)', value: `${bigMedian.toFixed(2)} ms per query` });

// --- recipe maths ----------------------------------------------------------
const recipeSamples = Array.from({ length: 2000 }, () =>
  timed(() => recipeNutrition(benchRecipe, lookup), 1)
).sort((a, b) => a - b);
results.push({ name: 'Recipe nutrition (3 ingredients)', value: `${recipeSamples[10].toFixed(4)} ms` });

// --- target maths ----------------------------------------------------------
const targetSamples = Array.from({ length: 2000 }, () => timed(() => autoTargets(profile), 1));
targetSamples.sort((a, b) => a - b);
results.push({ name: 'Target calculation (Mifflin–St Jeor)', value: `${targetSamples[10].toFixed(4)} ms` });

// --- nutrient report -------------------------------------------------------
const benchEntries: Entry[] = [];
let benchSeq = 0;
for (let day = 1; day <= 30; day++) {
  const date = `2026-11-${String(day).padStart(2, '0')}`;
  for (let row = 0; row < 500; row++) {
    benchSeq++;
    benchEntries.push({
      id: `bench-${benchSeq}`,
      date,
      meal: 'lunch',
      name: FOODS[benchSeq % FOODS.length].name,
      kcal: 100,
      p: 10,
      c: 10,
      f: 2,
      fiber: 2,
      sugar: 3,
      satFat: 1,
      sodium: 50,
      micros: {
        calcium: 100,
        iron: 1,
        potassium: 300,
        magnesium: 30,
        zinc: 1,
        vitaminA: 50,
        vitaminC: 10,
        folate: 40,
      },
      at: benchSeq,
    });
  }
}
const reportOptions = { days: 30 as const, today: '2026-11-30', targets, profile };
const benchReport = buildNutrientReport(benchEntries, reportOptions);
check('nutrient report sees every day', benchReport.loggedDays === 30);
check(
  'nutrient report keeps daily calcium coverage',
  benchReport.rows.find((row) => row.key === 'calcium')?.days === 30
);
const reportSamples = Array.from({ length: 25 }, () =>
  timed(() => buildNutrientReport(benchEntries, reportOptions), 1)
).sort((a, b) => a - b);
results.push({
  name: '30-day report (15,000 entries)',
  value: `${reportSamples[12].toFixed(2)} ms`,
});

// --- portion scaling -------------------------------------------------------
const portionSamples = Array.from({ length: 2000 }, () =>
  timed(() => scaleFood(FOODS[0], 173), 1)
);
portionSamples.sort((a, b) => a - b);
results.push({ name: 'Portion scaling', value: `${portionSamples[10].toFixed(4)} ms` });

console.log('\nFUEL ENGINE BENCHMARK');
console.log('='.repeat(56));
for (const row of results) console.log(`${row.name.padEnd(36)} ${row.value}`);
console.log('='.repeat(56));
console.log(`${failures === 0 ? 'All checks passed' : `${failures} check(s) failed`}\n`);
if (failures > 0) process.exit(1);
