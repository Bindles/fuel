/**
 * Build the extra micronutrient table from USDA FoodData Central SR Legacy.
 *
 * The app ships a small generated map instead of the 44 MB source dataset.
 * Run with: bun scripts/build-micronutrients.ts
 *
 * A food is matched only when its name and calories/macros agree with one
 * SR Legacy row. Automatic matches use the existing sugar, saturated fat and
 * sodium values as a fingerprint: they must agree, or differ only in ways
 * explained by salt, rounding or normal recipe variation. A small reviewed
 * manual list covers common foods and composites whose USDA name or recipe
 * differs from the starter row; those rows are checked by exact description
 * and a macro limit instead of the classic fingerprint. Foods without a
 * defensible row stay absent, so the report shows "no data" instead of a
 * made-up zero.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FOODS } from '../src/data/foods';
import { EXTRA_MICRO_KEYS, type ExtraMicros } from '../src/lib/nutrition';

const SOURCE_URL =
  'https://fdc.nal.usda.gov/fdc-datasets/FoodData_Central_sr_legacy_food_csv_2018-04.zip';
const ROOT = join(tmpdir(), 'fuel-sr-legacy');
const DIR = join(ROOT, 'FoodData_Central_sr_legacy_food_csv_2018-04');
const ZIP = join(ROOT, 'sr-legacy.zip');

const NUTRIENT_IDS: Record<string, keyof ExtraMicros> = {
  '1087': 'calcium',
  '1089': 'iron',
  '1092': 'potassium',
  '1090': 'magnesium',
  '1095': 'zinc',
  '1106': 'vitaminA',
  '1162': 'vitaminC',
  '1114': 'vitaminD',
  '1178': 'vitaminB12',
  '1190': 'folate',
};
const BASE_IDS: Record<string, 'kcal' | 'p' | 'c' | 'f' | 'sugar' | 'satFat' | 'sodium'> = {
  '1008': 'kcal',
  '1003': 'p',
  '1004': 'f',
  '1005': 'c',
  '2000': 'sugar',
  '1258': 'satFat',
  '1093': 'sodium',
};

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      field = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else if (ch !== '\r') field += ch;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function table(name: string): Record<string, string>[] {
  const rows = parseCsv(readFileSync(join(DIR, name), 'utf8'));
  const header = rows[0];
  return rows.slice(1).map((values) => {
    const out: Record<string, string> = {};
    header.forEach((key, index) => (out[key] = values[index] ?? ''));
    return out;
  });
}

function ensureSource(): void {
  if (existsSync(join(DIR, 'food_nutrient.csv'))) return;
  mkdirSync(ROOT, { recursive: true });
  console.log('Downloading USDA SR Legacy CSV...');
  execFileSync('curl', ['-sL', SOURCE_URL, '-o', ZIP], { stdio: 'inherit' });
  execFileSync('unzip', ['-o', '-q', ZIP, '-d', ROOT], { stdio: 'inherit' });
}

const STOP = new Set([
  'commercially', 'with', 'without', 'added', 'salt', 'unsalted', 'includes', 'foods',
  'program', 'distribution', 'and', 'or', 'of', 'the', 'a', 'in', 'to', 'from', 'for',
  'usda', 'ready', 'eat', 'link', 'patty', 'pan', 'fried', 'only', 'all', 'varieties', 'meat',
  'dry',
]);

function stem(token: string): string {
  if (token.endsWith('ies') && token.length > 4) return `${token.slice(0, -3)}y`;
  if (token.endsWith('oes') && token.length > 4) return token.slice(0, -2);
  if (token.endsWith('s') && !token.endsWith('ss') && token.length > 3) return token.slice(0, -1);
  return token;
}

const SYNONYMS: Record<string, string> = {
  aubergine: 'eggplant',
  beetroot: 'beet',
  bell: 'sweet',
  chilli: 'chili',
  courgette: 'zucchini',
  fried: 'fry',
  mince: 'ground',
  prawn: 'shrimp',
  prune: 'plum',
  rocket: 'arugula',
  skim: 'nonfat',
  uncooked: 'raw',
  yoghurt: 'yogurt',
};

function tokens(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      // USDA source notes inside parentheses are not part of the food name.
      .replace(/\([^)]*(?:includes|usda|distribution|program)[^)]*\)/gi, ' ')
      .replace(/[^a-z0-9]+/g, ' ')
      .split(' ')
      .filter((token) => token.length > 1 && !STOP.has(token))
      .map(stem)
      .map((token) => SYNONYMS[token] ?? token)
  );
}

/** Word-level F1 and recall plus how early the Fuel words appear in the USDA name. */
function nameScore(
  fuelName: string,
  usdaName: string
): { f1: number; recall: number; position: number } {
  const left = tokens(fuelName);
  const right = tokens(usdaName);
  if (!left.size || !right.size) return { f1: 0, recall: 0, position: 1 };
  let overlap = 0;
  for (const token of left) if (right.has(token)) overlap++;
  if (!overlap) return { f1: 0, recall: 0, position: 1 };
  const precision = overlap / right.size;
  const recall = overlap / left.size;
  const f1 = (2 * precision * recall) / (precision + recall);
  const list = [...right];
  let position = 0;
  let seen = 0;
  for (const token of left) {
    const index = list.indexOf(token);
    if (index < 0) continue;
    position += index;
    seen++;
  }
  return { f1, recall, position: seen ? position / Math.max(1, list.length - 1) : 1 };
}

function macroScore(
  food: (typeof FOODS)[number],
  values: Record<string, number | undefined>
): number {
  return (
    Math.abs((values.kcal ?? 0) - food.kcal) / Math.max(25, food.kcal) +
    Math.abs((values.p ?? 0) - food.p) / Math.max(2, food.p) +
    Math.abs((values.f ?? 0) - food.f) / Math.max(2, food.f) +
    Math.abs((values.c ?? 0) - food.c) / Math.max(2, food.c)
  );
}

type ClassicDiffs = { sugar: number; satFat: number; sodium: number };

/** The existing three values are a fingerprint of the SR Legacy row. */
function classicDiffs(
  food: (typeof FOODS)[number],
  values: Record<string, number | undefined>
): ClassicDiffs | null {
  if (food.sugar === undefined || food.satFat === undefined || food.sodium === undefined) {
    return null;
  }
  const { sugar, satFat, sodium } = values;
  if (typeof sugar !== 'number' || typeof satFat !== 'number' || typeof sodium !== 'number') {
    return null;
  }
  return {
    sugar: Math.abs(sugar - food.sugar),
    satFat: Math.abs(satFat - food.satFat),
    sodium: Math.abs(sodium - food.sodium),
  };
}

/** The existing three values are a fingerprint of the SR Legacy row. */
function plausible(
  food: (typeof FOODS)[number],
  values: Record<string, number | undefined>
): boolean {
  if (food.sugar === undefined || food.satFat === undefined || food.sodium === undefined) {
    return false;
  }
  // USDA omits some zero values. A missing source value is treated as zero
  // only when the starter value is zero; otherwise it is unknown.
  const close = (source: number | undefined, target: number, tolerance: number): boolean =>
    source === undefined ? target === 0 : Math.abs(source - target) <= tolerance;
  // Decimal subtraction can land a hair above the boundary (21.2 - 21 > 0.2).
  if (!close(values.sugar, food.sugar, 0.2001)) return false;
  if (!close(values.satFat, food.satFat, 0.2001)) return false;
  if (!close(values.sodium, food.sodium, 5.001)) return false;
  return true;
}

type Row = { fdcId: string; description: string; values: Record<string, number | undefined> };

function extraValues(values: Record<string, number | undefined>): ExtraMicros {
  const extra: ExtraMicros = {};
  for (const key of EXTRA_MICRO_KEYS) {
    const value = values[key];
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) continue;
    extra[key] = Math.round(value * 100) / 100;
  }
  return extra;
}

type ManualMatch = { fdcId: string; description: string; note: string };

/**
 * Manual rows are reviewed by exact USDA description and this macro distance
 * ceiling. The ceiling allows normal recipe variation for composites while
 * still rejecting a row with different calories or macros. Automatic matches
 * use the stricter classic-value fingerprint instead.
 */
const MANUAL_MACRO_LIMIT = 0.8;

const MANUAL: Record<string, ManualMatch> = {
  'peach': { fdcId: '169928', description: 'Peaches, yellow, raw', note: 'exact yellow peach row' },
  'kiwi': { fdcId: '168153', description: 'Kiwifruit, green, raw', note: 'exact green kiwifruit row' },
  'radish': { fdcId: '169276', description: 'Radishes, raw', note: 'exact radish row' },
  'salmon-baked': { fdcId: '175168', description: 'Fish, salmon, Atlantic, farmed, cooked, dry heat', note: 'farmed Atlantic salmon, cooked; close macros' },
  'cod-baked': { fdcId: '171956', description: 'Fish, cod, Atlantic, cooked, dry heat', note: 'exact Atlantic cod row' },
  'tofu-firm': { fdcId: '172475', description: 'Tofu, raw, firm, prepared with calcium sulfate', note: 'exact firm tofu row' },
  'edamame-shelled': { fdcId: '168411', description: 'Edamame, frozen, prepared', note: 'exact prepared edamame row' },
  'cottage-cheese-full-fat': { fdcId: '172179', description: 'Cheese, cottage, creamed, large or small curd', note: 'creamed cottage cheese; exact macros' },
  'feta': { fdcId: '173420', description: 'Cheese, feta', note: 'feta row; close macros' },
  'parmesan': { fdcId: '170848', description: 'Cheese, parmesan, hard', note: 'hard parmesan; close macros' },
  'peanut-butter': { fdcId: '174266', description: "Peanut butter, smooth style, with salt (Includes foods for USDA's Food Distribution Program)", note: 'smooth salted peanut butter; close macros' },
  'brazil-nuts': { fdcId: '170569', description: 'Nuts, brazilnuts, dried, unblanched', note: 'exact Brazil nut row' },
  'coconut-flakes-unsweetened': { fdcId: '170170', description: 'Nuts, coconut meat, dried (desiccated), not sweetened', note: 'exact unsweetened coconut row' },
  'english-muffin': { fdcId: '175063', description: 'English muffins, plain, enriched, without calcium propionate(includes sourdough)', note: 'plain enriched English muffin; exact macros' },
  'waffle': { fdcId: '175039', description: 'Waffles, plain, prepared from recipe', note: 'plain waffle; exact macros' },
  'plantain-fried': { fdcId: '168200', description: 'Plantains, yellow, fried, Latino restaurant', note: 'yellow fried plantain; exact macros' },
  'salsa': { fdcId: '174524', description: 'Sauce, salsa, ready-to-serve', note: 'ready-to-serve salsa; close macros' },
  'pesto': { fdcId: '171580', description: 'Sauce, pesto, ready-to-serve, shelf stable', note: 'shelf-stable pesto; close macros' },
  'tomato-soup': { fdcId: '171574', description: 'Soup, tomato bisque, canned, prepared with equal volume water', note: 'tomato bisque prepared with water; generic soup row' },
  'mac-and-cheese': { fdcId: '169770', description: 'Macaroni and cheese, box mix with cheese sauce, prepared', note: 'box mix prepared; close macros' },
  'sourdough-bread': { fdcId: '172675', description: 'Bread, french or vienna (includes sourdough)', note: 'French/vienna row that includes sourdough' },
  'naan': { fdcId: '171845', description: 'Bread, naan, plain, commercially prepared, refrigerated', note: 'plain commercial naan; close macros' },
  'almond-milk-unsweetened': { fdcId: '174832', description: 'Beverages, almond milk, unsweetened, shelf stable', note: 'unsweetened shelf-stable almond milk; close macros' },
  'black-coffee': { fdcId: '171890', description: 'Beverages, coffee, brewed, prepared with tap water', note: 'brewed black coffee; exact macros and matching sodium' },
  'espresso': { fdcId: '171891', description: 'Beverages, coffee, brewed, espresso, restaurant-prepared', note: 'brewed espresso; exact food type and close macros' },
  'ketchup': { fdcId: '168556', description: 'Catsup', note: 'USDA uses Catsup for tomato ketchup; matching sodium and close macros' },
  'ranch-dressing': { fdcId: '173592', description: 'Salad dressing, ranch dressing, regular', note: 'regular ranch dressing; matching sodium and close macros' },
  'mayonnaise': { fdcId: '171009', description: 'Salad dressing, mayonnaise, regular', note: 'regular mayonnaise; matching sat fat and sodium' },
  'strawberry-jam': { fdcId: '169641', description: 'Jams and preserves', note: 'generic jam and preserves row; fruit varies slightly by recipe' },
  'pancakes': { fdcId: '175009', description: 'Pancakes, plain, prepared from recipe', note: 'plain pancakes; exact macros' },
  'brownie': { fdcId: '174949', description: 'Cookies, brownies, prepared from recipe', note: 'brownies prepared from recipe; close macros' },
  'chocolate-chip-cookie': { fdcId: '172716', description: 'Cookies, chocolate chip, commercially prepared, regular, higher fat, enriched', note: 'matching sugar, saturated fat and sodium; same food form' },
  'chocolate-pudding': { fdcId: '168778', description: 'Puddings, chocolate, ready-to-eat', note: 'ready-to-eat chocolate pudding; matching sugar, saturated fat and sodium' },
  'trail-mix': { fdcId: '167561', description: 'Snacks, trail mix, regular', note: 'regular trail mix; exact macros' },
  'rice-crackers': { fdcId: '173161', description: 'Rice crackers', note: 'exact food name; matching sugar, saturated fat and sodium' },
  'mustard': { fdcId: '172234', description: 'Mustard, prepared, yellow', note: 'prepared yellow mustard; matching sodium and close macros' },
  'popcorn-microwave': { fdcId: '174778', description: 'Snacks, popcorn, microwave, low fat', note: 'microwave popcorn; matching sugar, saturated fat and sodium' },
  'falafel': { fdcId: '172455', description: 'Falafel, home-prepared', note: 'home-prepared falafel; exact macros' },
  'coconut-water': { fdcId: '170174', description: 'Nuts, coconut water (liquid from coconuts)', note: 'coconut water; exact food and close macros' },
  'crab-meat': { fdcId: '174205', description: 'Crustaceans, crab, blue, cooked, moist heat', note: 'cooked blue crab meat; matching sugar, saturated fat and sodium' },
  'baked-beans': { fdcId: '173733', description: 'Beans, baked, canned, with pork and tomato sauce', note: 'canned baked beans in tomato sauce; close macros and sodium' },
  'energy-drink-sugar-free': { fdcId: '174822', description: 'Beverages, Energy Drink, sugar free', note: 'generic sugar-free energy drink; close macros' },
  'rose-wine': { fdcId: '171908', description: 'Alcoholic beverages, wine, rose', note: 'rose wine; matching sugar and sodium' },
  'vegetable-soup': { fdcId: '171559', description: 'Soup, chunky vegetable, canned, ready-to-serve', note: 'canned chunky vegetable soup; close macros' },
  'chicken-soup': { fdcId: '171148', description: 'Soup, chunky chicken noodle, canned, ready-to-serve', note: 'canned chunky chicken noodle soup; close macros' },
  'beef-brisket-cooked': { fdcId: '170212', description: 'Beef, brisket, point half, separable lean only, trimmed to 0" fat, all grades, cooked, braised', note: 'braised brisket point half, lean only; close macros' },
  'scallops-seared': { fdcId: '167742', description: 'Mollusks, scallop, (bay and sea), cooked, steamed', note: 'cooked bay and sea scallops; close macros and matching sat fat and sodium' },
  'snow-peas': { fdcId: '170010', description: 'Peas, edible-podded, raw', note: 'raw edible-podded peas; matching sugar and sodium' },
  'sugar-snap-peas': { fdcId: '170010', description: 'Peas, edible-podded, raw', note: 'raw edible-podded peas; matching sugar and sodium' },
  'bok-choy': { fdcId: '170390', description: 'Cabbage, chinese (pak-choi), raw', note: 'raw pak choi; matching sugar and sodium' },
  'soy-milk-unsweetened': { fdcId: '175215', description: 'Soymilk (all flavors), unsweetened, with added calcium, vitamins A and D', note: 'unsweetened soymilk with added calcium and vitamins; matching sugar, sat fat and sodium' },
  'instant-oatmeal-dry': { fdcId: '171661', description: 'Cereals, oats, instant, fortified, plain, dry', note: 'plain fortified instant oats, dry; matching sugar, sat fat and sodium' },
  'porridge-oats-cooked': { fdcId: '173905', description: 'Cereals, oats, regular and quick, unenriched, cooked with water (includes boiling and microwaving), without salt', note: 'cooked oats with water, without salt; matching sugar, sat fat and sodium' },
  'granola': { fdcId: '171646', description: 'Cereals ready-to-eat, granola, homemade', note: 'homemade granola; matching sodium and close sugar, fat and macros' },
  'cheddar-reduced-fat': { fdcId: '171292', description: 'Cheese, cheddar, reduced fat (Includes foods for USDA\'s Food Distribution Program)', note: 'reduced-fat cheddar; close macros' },
  'sunflower-oil': { fdcId: '171017', description: 'Oil, sunflower, linoleic (less than 60%)', note: 'sunflower oil; exact macros' },
  'chicken-nuggets': { fdcId: '172112', description: 'Chicken, nuggets, white meat, precooked, frozen, not reheated', note: 'frozen white-meat nuggets; matching sugar, sat fat and sodium' },
  'duck-breast-roasted': { fdcId: '171510', description: 'Duck, young duckling, domesticated, White Pekin, breast, meat and skin, boneless, cooked, roasted', note: 'roasted White Pekin duck breast; matching sat fat and sodium' },
  'mackerel-baked': { fdcId: '175120', description: 'Fish, mackerel, Atlantic, cooked, dry heat', note: 'Atlantic mackerel, cooked; matching sat fat and sodium' },
  'trout-baked': { fdcId: '172004', description: 'Fish, trout, mixed species, cooked, dry heat', note: 'cooked trout; matching sat fat and sodium' },
  'tilapia-baked': { fdcId: '175177', description: 'Fish, tilapia, cooked, dry heat', note: 'cooked tilapia; matching sat fat and sodium' },
  'ribeye-steak': { fdcId: '172165', description: 'Beef, rib eye steak, boneless, lip off, separable lean and fat, trimmed to 0" fat, choice, cooked, grilled', note: 'boneless rib eye steak, choice, grilled; matching sugar and sodium' },
  'lamb-chop': { fdcId: '174415', description: 'Lamb, Australian, imported, fresh, rib chop, frenched, bone-in, separable lean and fat, trimmed to 1/8" fat, cooked, grilled', note: 'grilled lamb rib chop; close macros' },
  'lager': { fdcId: '168746', description: 'Alcoholic beverage, beer, regular, all', note: 'regular beer; matching sugar, sat fat and sodium' },
  'ale': { fdcId: '168746', description: 'Alcoholic beverage, beer, regular, all', note: 'regular beer; matching sugar, sat fat and sodium' },
  'coconut-fresh': { fdcId: '170169', description: 'Nuts, coconut meat, raw', note: 'raw coconut meat; matching sugar, sat fat and sodium' },
  'breadcrumbs': { fdcId: '174928', description: 'Bread, crumbs, dry, grated, plain', note: 'plain dry breadcrumbs; matching sugar, sat fat and sodium' },
  'french-fries': { fdcId: '170698', description: 'Fast foods, potato, french fried in vegetable oil', note: 'fast-food french fries in vegetable oil; matching sugar, sat fat and sodium' },
  'instant-noodles': { fdcId: '171177', description: 'Soup, ramen noodle, any flavor, dry', note: 'dry ramen noodles, any flavor; matching sugar, sat fat and sodium' },
  'sushi-rice-cooked': { fdcId: '168882', description: 'Rice, white, short-grain, enriched, cooked', note: 'cooked short-grain rice, the base of sushi rice; close macros' },
  'cherry-tomatoes': { fdcId: '170457', description: 'Tomatoes, red, ripe, raw, year round average', note: 'raw tomato row; cherry tomatoes share the same macros and fingerprint' },
  'doughnut': { fdcId: '172758', description: 'Doughnuts, yeast-leavened, glazed, enriched (includes honey buns)', note: 'glazed yeast doughnut; matching sugar, saturated fat and sodium' },
  'sirloin-steak': { fdcId: '168729', description: 'Beef, top sirloin, steak, separable lean and fat, trimmed to 1/8" fat, choice, cooked, broiled', note: 'top sirloin steak, choice, broiled; matching sugar, close macros and sodium' },
  'ice-lolly': { fdcId: '168813', description: 'Frozen novelties, ice type, pop', note: 'frozen ice pop; matching sugar and sodium' },
  'oven-chips': { fdcId: '170118', description: 'Potatoes, french fried, all types, salt not added in processing, frozen, oven-heated', note: 'frozen oven-heated fries, no added salt; matching sugar, sat fat and sodium' },
  'chicken-goujons': { fdcId: '173346', description: 'Chicken tenders, breaded, frozen, prepared', note: 'frozen breaded chicken tenders (goujons); close macros' },
};

function main(): void {
  ensureSource();
  const wanted = new Map<string, string>([
    ...Object.entries(NUTRIENT_IDS),
    ...Object.entries(BASE_IDS),
  ]);
  const byFood = new Map<string, Record<string, number | undefined>>();
  for (const row of table('food_nutrient.csv')) {
    const key = wanted.get(row.nutrient_id);
    if (!key) continue;
    const amount = Number(row.amount);
    if (!Number.isFinite(amount)) continue;
    const values = byFood.get(row.fdc_id) ?? {};
    values[key] = amount;
    byFood.set(row.fdc_id, values);
  }
  const descriptions = new Map(table('food.csv').map((row) => [row.fdc_id, row.description]));

  // A few rows pass the score while describing a different food. Drop those
  // rather than publish a confidently wrong number.
  const blocked: Record<string, string> = {
    'apple-juice': 'USDA row is babyfood apple and peach juice, not plain apple juice',
    'bran-flakes': 'only branded bran flakes fit; the generic food stays unknown',
    'kefir': 'only a branded Lifeway row fits; generic kefir stays unknown',
    'sausage-pork': 'USDA raw Italian sausage has different macros and form',
    'sparkling-water': 'USDA rows are branded mineral water, not plain sparkling water',
    'sweet-potato-mashed': 'only canned sweet potato fits; mashed sweet potato stays unknown',
    'tuna-canned-in-oil': 'USDA white or light tuna in oil disagrees with the starter macros',
  };
  // Where two rows are equally defensible, use the common product the starter
  // food describes. The substring must match the USDA description exactly.
  const preferred: Record<string, string> = {
    'bagel': 'Bagels, plain, enriched, with calcium propionate',
    'bagel-whole-wheat': 'Bagels, wheat',
    'collard-greens': 'Collards, raw',
    'flaxseed-ground': 'Seeds, flaxseed',
    'flour': 'enriched, bleached',
    'lemonade': 'prepared with water',
    'milk-whole': 'without added vitamin A and vitamin D',
    'oats-dry': 'Oats (Includes',
    'olive-oil': 'Oil, olive, salad or cooking',
    'pasta-dry': 'Pasta, dry, enriched',
    'pomegranate-seeds': 'Pomegranates, raw',
    'prunes': 'Plums, dried (prunes), uncooked',
    'tomato': 'Tomatoes, red, ripe, raw, year round average',
    'white-rice-dry': 'regular, raw, enriched',
  };
  // A stale block, preference or manual row would silently stop protecting a
  // renamed food or point at the wrong source row.
  for (const id of [
    ...Object.keys(blocked),
    ...Object.keys(preferred),
    ...Object.keys(MANUAL),
  ]) {
    if (!FOODS.some((food) => food.id === id)) {
      throw new Error(`Blocked, preferred or manual food id is missing from the starter table: ${id}`);
    }
  }
  for (const id of Object.keys(MANUAL)) {
    if (blocked[id]) throw new Error(`Food cannot be both blocked and manual: ${id}`);
  }
  for (const [id, wanted] of Object.entries(preferred)) {
    if (![...descriptions.values()].some((description) => description.includes(wanted))) {
      throw new Error(`Preferred USDA description not found for ${id}: ${wanted}`);
    }
  }
  for (const [id, match] of Object.entries(MANUAL)) {
    if (descriptions.get(match.fdcId) !== match.description) {
      throw new Error(`Manual USDA row not found for ${id}: ${match.fdcId} ${match.description}`);
    }
  }
  const generated: Record<string, ExtraMicros> = {};
  const review: string[] = [];
  let matched = 0;
  const publish = (id: string, extra: ExtraMicros): void => {
    generated[id] = extra;
    matched++;
  };
  for (const food of FOODS) {
    if (blocked[food.id]) continue;
    const manualMatch = MANUAL[food.id];
    if (manualMatch) {
      const values = byFood.get(manualMatch.fdcId);
      if (!values) throw new Error(`Manual USDA row has no nutrients: ${manualMatch.fdcId}`);
      const macro = macroScore(food, values);
      if (macro > MANUAL_MACRO_LIMIT) {
        throw new Error(
          `Manual USDA row differs too much from ${food.id}: macro=${macro.toFixed(2)}`
        );
      }
      const extra = extraValues(values);
      if (!Object.keys(extra).length) {
        throw new Error(`Manual USDA row has no extra micronutrients: ${manualMatch.fdcId}`);
      }
      publish(food.id, extra);
      review.push(
        `${food.name}\t${manualMatch.description}\tmanual\tmacro=${macro.toFixed(2)}\t${manualMatch.note}`
      );
      continue;
    }
    const wantedDescription = preferred[food.id];
    const fuelTokens = tokens(food.name);
    const candidates: Array<
      Row & {
        name: number;
        recall: number;
        macro: number;
        position: number;
        diffs: ClassicDiffs | null;
      }
    > = [];
    for (const [fdcId, values] of byFood) {
      const description = descriptions.get(fdcId);
      if (!description) continue;
      const score = nameScore(food.name, description);
      const isPreferred = wantedDescription && description.includes(wantedDescription);
      // Every Fuel word must appear in the USDA name. USDA can add qualifiers.
      // A hand-picked preferred row may deliberately omit a form word such as
      // "ground" or "seeds" that is not part of USDA's name.
      if (!isPreferred && fuelTokens.size > 1 && score.recall < 0.9999) continue;
      if (!isPreferred && score.f1 < 0.4 && score.recall < 0.9999) continue;
      if (/(babyfood|infant|toddler|formula|restaurant|mcdonald|burger king|pizza hut|kfc|taco bell|wendy'?s|subway|domino|papa john|denny|applebee|school lunch|digiorno|gerolsteiner|lifeway|ocean spray|minute maid|coca-cola)/i.test(description)) continue;
      // Do not replace a whole food with a juice, puree, sauce or similar form.
      // Lemonade is normally made from concentrate, so that label is allowed.
      const descriptionTokens = tokens(description);
      if (
        ['juice', 'puree', 'powder', 'concentrate', 'sauce', 'soup', 'dressing', 'salad', 'syrup'].some(
          (word) =>
            descriptionTokens.has(word) &&
            !fuelTokens.has(word) &&
            !(food.id === 'lemonade' && word === 'concentrate') &&
            !(food.id === 'olive-oil' && word === 'salad')
        )
      ) {
        continue;
      }
      candidates.push({
        fdcId,
        description,
        values,
        name: score.f1,
        recall: score.recall,
        position: score.position,
        macro: macroScore(food, values),
        diffs: classicDiffs(food, values),
      });
    }
    const cost = (candidate: (typeof candidates)[number]): number => {
      const print = candidate.diffs
        ? Math.min(
            2,
            candidate.diffs.sugar / 1 +
              candidate.diffs.satFat / 1.5 +
              candidate.diffs.sodium / 60
          )
        : 1;
      const preference = wantedDescription && candidate.description.includes(wantedDescription) ? -10 : 0;
      return (
        (1 - candidate.name) * 2 +
        candidate.macro +
        candidate.position * 0.15 +
        print * 0.25 +
        preference
      );
    };
    const isStrict = (candidate: (typeof candidates)[number]): boolean => {
      if (!plausible(food, candidate.values)) return false;
      if (candidate.name >= 0.8) return candidate.macro <= 0.35;
      if (candidate.name >= 0.6) return candidate.macro <= 0.2;
      return candidate.name >= 0.5 && candidate.macro <= 0.1;
    };
    const isRelaxed = (candidate: (typeof candidates)[number]): boolean => {
      const d = candidate.diffs;
      const n = candidate.name;
      const r = candidate.recall;
      const m = candidate.macro;
      // An explicitly preferred row can lack one of the three fingerprint
      // values. Its exact name and macros still make it the same food.
      if (
        wantedDescription &&
        candidate.description.includes(wantedDescription) &&
        ((n >= 0.9 && m <= 0.1) ||
          (d && m <= 0.2 && d.sugar <= 3 && d.satFat <= 0.5 && d.sodium <= 50))
      ) {
        return true;
      }
      if (!d) return false;
      // Strong name and macros: accept a looser classic-value fingerprint.
      if (n >= 0.95 && m <= 0.6 && d.sugar <= 1 && d.satFat <= 2 && d.sodium <= 80) return true;
      if (n >= 0.8 && m <= 0.6 && d.sugar <= 2.5 && d.satFat <= 2 && d.sodium <= 60) return true;
      if (n >= 0.6 && m <= 0.6 && d.sugar <= 0.6 && d.satFat <= 2 && d.sodium <= 60) return true;
      if (n >= 0.6 && m <= 0.25 && d.sugar <= 2.5 && d.satFat <= 1 && d.sodium <= 30) return true;
      // Every Fuel word appears in the USDA name; macros and existing values
      // still agree closely.
      if (r >= 0.9999 && m <= 0.25 && d.sugar <= 1 && d.satFat <= 1 && d.sodium <= 50) return true;
      // Salt changes sodium but none of the extra micronutrients.
      if (r >= 0.9999 && m <= 0.2 && d.sugar <= 0.5 && d.satFat <= 0.5 && d.sodium > 50) return true;
      return false;
    };
    // Keep the old strict path first, then fall back to reviewed relaxations.
    // Sorting only the accepted rows stops a rejected row from shadowing a
    // better one further down the list.
    const accepted = candidates.filter((candidate) => isStrict(candidate) || isRelaxed(candidate));
    const preferredAccepted = wantedDescription
      ? accepted.filter((candidate) => candidate.description.includes(wantedDescription))
      : [];
    const strict = accepted.filter(isStrict).sort((a, b) => cost(a) - cost(b));
    const relaxed = accepted.filter((candidate) => !isStrict(candidate)).sort((a, b) => cost(a) - cost(b));
    const best = preferredAccepted.sort((a, b) => cost(a) - cost(b))[0] ?? strict[0] ?? relaxed[0];
    if (!best) continue;
    const extra = extraValues(best.values);
    if (!Object.keys(extra).length) continue;
    publish(food.id, extra);
    if (!isStrict(best) || best.name < 0.8 || best.macro > 0.2) {
      const d = best.diffs;
      const deltas = d
        ? `${d.sugar.toFixed(2)}/${d.satFat.toFixed(2)}/${d.sodium.toFixed(0)}`
        : 'none';
      review.push(
        `${food.name}\t${best.description}\tname=${best.name.toFixed(2)}\tmacro=${best.macro.toFixed(2)}\t${isStrict(best) ? 'strict' : 'relaxed'}\tdeltas=${deltas}\tpos=${best.position.toFixed(2)}`
      );
    }
  }

  const lines: string[] = [];
  lines.push('/**');
  lines.push(' * Extra micronutrients per 100 g, generated by scripts/build-micronutrients.ts');
  lines.push(' * from USDA FoodData Central SR Legacy (2018-04). A food is present only');
  lines.push(' * when one SR Legacy row matches its name and macros, or when a reviewed');
  lines.push(' * manual row is listed in the generator. Automatic matches use the existing');
  lines.push(' * sugar, saturated fat and sodium values as a fingerprint; manual rows are');
  lines.push(' * checked by exact description and a macro limit. Values are rounded to two');
  lines.push(' * decimals. Missing rows and missing nutrients stay unknown.');
  lines.push(' */');
  lines.push("import type { ExtraMicros } from '../lib/nutrition';");
  lines.push('');
  lines.push('export const EXTRA_MICROS: Record<string, ExtraMicros> = {');
  for (const [id, extra] of Object.entries(generated)) {
    const parts = EXTRA_MICRO_KEYS.filter((key) => extra[key] !== undefined).map(
      (key) => `${key}: ${extra[key]}`
    );
    lines.push(`  '${id}': { ${parts.join(', ')} },`);
  }
  lines.push('};');
  lines.push('');
  lines.push('export const EXTRA_MICRO_IDS = Object.keys(EXTRA_MICROS);');
  lines.push('');
  writeFileSync('src/data/micronutrients.ts', lines.join('\n'));

  console.log(`Matched ${matched} of ${FOODS.length} foods.`);
  console.log(`Nutrition IDs without a value are omitted per food.`);
  console.log(`Review ${review.length} lower-confidence matches:`);
  console.log(review.join('\n'));
}

main();
