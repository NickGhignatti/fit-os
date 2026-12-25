import { portionNutrients, sum, type Nutrients, type Portion } from './nutrition';
import type { LocalDate } from './plan';

/** Something eaten: a portion of food, logged under a meal of a day. */
export interface FoodLogEntry {
  readonly id: string;
  readonly meal: string;
  readonly portion: Portion;
}

/** Everything eaten on one day, in the order it was logged. A day is stored as one document. */
export interface FoodLogDay {
  readonly date: LocalDate;
  readonly entries: readonly FoodLogEntry[];
  /** Millilitres of water drunk; absent on days saved before it was counted. */
  readonly waterMl?: number;
}

/** More than anyone drinks in a day; also the most the stored day accepts. */
export const MAX_WATER_ML = 20_000;

export const emptyDay = (date: LocalDate): FoodLogDay => ({ date, entries: [] });

export const eaten = (entries: readonly FoodLogEntry[]): Nutrients => sum(entries.map((e) => portionNutrients(e.portion)));

const USUAL_FROM_DAYS = 3;

/** The ids of the foods logged on at least three of the [days]. */
export const usualFoods = (days: readonly FoodLogDay[]): ReadonlySet<string> => {
  const daysWith = new Map<string, number>();
  for (const day of days) for (const id of new Set(day.entries.map((e) => e.portion.food.id))) daysWith.set(id, (daysWith.get(id) ?? 0) + 1);
  return new Set([...daysWith].filter(([, count]) => count >= USUAL_FROM_DAYS).map(([id]) => id));
};

/** What was eaten at one meal of a past day. */
export interface PastMeal {
  readonly date: LocalDate;
  readonly portions: readonly Portion[];
}

const MEALS_TO_REPEAT = 3;
const portionKey = (p: Portion) => `${p.food.id} ${p.grams}`;

/** The last different ways [meal] was eaten on [days] (oldest first), newest first, without what [now] already has. */
export const mealsToRepeat = (days: readonly FoodLogDay[], now: FoodLogDay, meal: string): PastMeal[] => {
  const portionsOf = (day: FoodLogDay) => day.entries.filter((e) => e.meal === meal).map((e) => e.portion);
  const logged = new Set(portionsOf(now).map(portionKey));
  const found = new Map<string, PastMeal>();
  for (const day of [...days].reverse()) {
    const portions = portionsOf(day);
    if (portions.every((p) => logged.has(portionKey(p)))) continue; // nothing eaten, or repeated already
    const key = portions.map(portionKey).sort().join('|');
    if (!found.has(key)) found.set(key, { date: day.date, portions });
    if (found.size === MEALS_TO_REPEAT) break;
  }
  return [...found.values()];
};

export const withEntry = (day: FoodLogDay, entry: FoodLogEntry): FoodLogDay => ({ ...day, entries: [...day.entries, entry] });

/** The day with [ml] more water, or less when negative. */
export const withWater = (day: FoodLogDay, ml: number): FoodLogDay => ({
  ...day,
  waterMl: Math.min(Math.max((day.waterMl ?? 0) + ml, 0), MAX_WATER_ML),
});

export const withoutEntry = (day: FoodLogDay, id: string): FoodLogDay => ({
  ...day,
  entries: day.entries.filter((e) => e.id !== id),
});

export const withoutMeal = (day: FoodLogDay, meal: string): FoodLogDay => ({ ...day, entries: day.entries.filter((e) => e.meal !== meal) });

export const withGrams = (day: FoodLogDay, id: string, grams: number): FoodLogDay => {
  if (!(grams > 0)) throw new Error(`grams must be positive, was ${grams}`);
  return {
    ...day,
    entries: day.entries.map((e) => (e.id === id ? { ...e, portion: { ...e.portion, grams } } : e)),
  };
};
