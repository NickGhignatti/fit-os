import { t } from '../i18n';
import { inClockOrder } from './mealTime';
import { EVERY_DAY, daysOf, planDayOn, type LocalDate, type PlanDay, type Recurrence } from './plan';
import { portionNutrients, sum, type Nutrients, type Portion } from './nutrition';

/** A food in a meal plan: either free text, or linked to a known food so its nutrition counts. */
export interface PlannedFood {
  readonly id: string;
  readonly name: string;
  /** Free text such as "1 cup"; empty when unset. Linked foods use [portion] instead. */
  readonly quantity: string;
  readonly portion: Portion | null;
}

export interface Meal {
  readonly id: string;
  readonly name: string;
  /** Free text such as "08:00"; empty when unset. */
  readonly time: string;
  readonly foods: readonly PlannedFood[];
}

/** A meal plan: the same meals every day, or different meals per weekday. */
export interface DietPlan {
  readonly id: string;
  readonly name: string;
  readonly recurrence: Recurrence;
  readonly isActive: boolean;
  /** Meals per plan day, in the user's order. Keys are PlanDay values. */
  readonly meals: Readonly<Record<number, readonly Meal[]>>;
}

/** Counting only foods with nutrition data; null when there are none. */
export const mealNutrients = (meal: Meal): Nutrients | null => {
  const known = meal.foods.flatMap((f) => (f.portion ? [portionNutrients(f.portion)] : []));
  return known.length > 0 ? sum(known) : null;
};

export const mealsOnDay = (plan: DietPlan, day: PlanDay): readonly Meal[] => plan.meals[day] ?? [];

export const mealsOn = (plan: DietPlan, date: LocalDate): readonly Meal[] =>
  mealsOnDay(plan, planDayOn(plan.recurrence, date));

/** The day's planned nutrition, counting only foods with nutrition data; null when there are none. */
export const nutrientsOnDay = (plan: DietPlan, day: PlanDay): Nutrients | null => {
  const known = mealsOnDay(plan, day).flatMap((m) => {
    const n = mealNutrients(m);
    return n ? [n] : [];
  });
  return known.length > 0 ? sum(known) : null;
};

/** What the meal is in a few words, from its foods: "Pasta, Tuna and 2 more"; empty without any. */
export const mealTitle = (meal: Meal): string => {
  // Food tables name things from general to precise ("Chicken, breast, raw"): the first part is enough here.
  const names = [...new Set(meal.foods.map((f) => f.name.split(/[,(]/)[0]!.trim() || f.name))];
  const shown = names.length > 3 ? [...names.slice(0, 2), t('dietPlan.titleMore', { count: names.length - 2 })] : names;
  return shown.length < 2 ? shown.join('') : t('dietPlan.titleList', { first: shown.slice(0, -1).join(', '), last: shown.at(-1) });
};

const contentOf = (meal: Meal): string =>
  JSON.stringify([meal.name, meal.time, meal.foods.map((f) => [f.name, f.quantity, f.portion?.food.id, f.portion?.grams])]);

/**
 * The plan day by day, where a meal eaten on several days has the same id on each, so that one edit
 * reaches them all. Weeks written before that, or just imported, have none in common: there, meals
 * with the same content count as one.
 * shortcut: a diet whose meals are all on a single day links identical ones again; store a flag if that ever matters.
 */
export const asWeek = (plan: DietPlan): DietPlan => {
  if (plan.recurrence === 'daily') {
    return { ...plan, recurrence: 'weekly', meals: Object.fromEntries(daysOf('weekly').map((d) => [d, mealsOnDay(plan, EVERY_DAY)])) };
  }
  const all = Object.values(plan.meals).flat();
  if (new Set(all.map((m) => m.id)).size < all.length) return plan;
  const first = new Map<string, Meal>();
  const link = (meals: readonly Meal[]) => {
    const seen = new Map<string, number>(); // two alike on one day stay two
    return meals.map((meal) => {
      const content = contentOf(meal);
      const nth = (seen.get(content) ?? 0) + 1;
      seen.set(content, nth);
      const key = `${nth} ${content}`;
      if (!first.has(key)) first.set(key, meal);
      return first.get(key)!;
    });
  };
  return { ...plan, meals: Object.fromEntries(daysOf('weekly').map((d) => [d, link(mealsOnDay(plan, d))])) };
};

/** The form to store a week in: when every day is the same, the meals are written once instead of seven times. */
export const packWeek = (week: DietPlan): DietPlan => {
  const ids = (d: PlanDay) => mealsOnDay(week, d).map((m) => m.id).join(' ');
  return daysOf('weekly').every((d) => ids(d) === ids(1))
    ? { ...week, recurrence: 'daily', meals: { [EVERY_DAY]: mealsOnDay(week, 1) } }
    : week;
};

/** The different meals of a week from [asWeek], in the order they are eaten. */
export const mealsOfWeek = (week: DietPlan): Meal[] =>
  inClockOrder([...new Map(Object.values(week.meals).flat().map((m) => [m.id, m])).values()]);

/** The days a meal of the week is eaten on. */
export const daysOfMeal = (week: DietPlan, mealId: string): PlanDay[] =>
  daysOf('weekly').filter((d) => mealsOnDay(week, d).some((m) => m.id === mealId));

/** Whether two different meals go by the same name, which a day has room for only once. */
export const sameNamed = (a: Pick<Meal, 'id' | 'name'>, b: Pick<Meal, 'id' | 'name'>): boolean =>
  a.id !== b.id && a.name.trim().toLowerCase() === b.name.trim().toLowerCase();
